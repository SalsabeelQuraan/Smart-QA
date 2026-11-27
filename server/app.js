process.env.TZ = process.env.TZ || 'Asia/Amman';

/* Smart QA - server/app.js
   Express application: static frontend (public/), JSON API (/api/*), error handling.

   Run:  node app.js        (or: npm start)
   Requires: npm i express dotenv pg bcryptjs jsonwebtoken multer
   Env (.env): PORT=3000  DATABASE_URL=postgres://user:pass@localhost:5432/smartqa  JWT_SECRET=<long random string>
*/
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const path = require('path');
const express = require('express');
const pool = require('./db');
const config = require('./config');
const { requireAuth, optionalAuth, requireRole, sameOriginOnly } = require('./middleware/auth');
const { sendMail } = require('./services/mailer');
const { sendDeadlineReminders } = require('./services/reminders');

const professorRoutes = require('./routes/professor');

const app = express();
const PORT = config.port;
const IS_PROD = config.isProd;

function optional(name) {
    try {
        return require(name);
    } catch (e) {
        return null;
    }
}

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY === 'true');
}
const helmet = optional('helmet');
if (helmet) {
    app.use(
        helmet({
            contentSecurityPolicy: {
                useDefaults: false,
                reportOnly: config.cspReportOnly,
                directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'"],
                    // allow own CSS + Google Fonts CSS
                    styleSrc: ["'self'", 'https://fonts.googleapis.com'],
                    // allow style="..." attributes only (NOT <style> tags and NOT scripts)
                    styleSrcAttr: ["'unsafe-inline'"],
                    // allow font files
                    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
                    imgSrc: ["'self'", 'data:'],
                    connectSrc: ["'self'"],
                    objectSrc: ["'none'"],
                    baseUri: ["'self'"],
                    formAction: ["'self'"],
                    frameAncestors: ["'none'"],
                    ...(IS_PROD ? { upgradeInsecureRequests: [] } : {}),
                },
            },
        }),
    );
}

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
    if (!req.path.startsWith('/api')) return next();
    const t = Date.now();
    res.on('finish', () => {
        if (res.statusCode >= 400 || !IS_PROD) console.log(req.method, req.path, res.statusCode, Date.now() - t + 'ms');
    });
    next();
});

const rateLimit = optional('express-rate-limit');
if (rateLimit) {
    const loginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 20,
        skipSuccessfulRequests: true,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Too many attempts. Please try again in a few minutes.' },
    });

    const strictAuthLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Too many attempts. Please try again in a few minutes.' },
    });

    const limiter = rateLimit({
        windowMs: config.rateLimit.windowMs,
        max: config.rateLimit.max,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Too many attempts. Please try again in a few minutes.' },
    });

    app.use('/api/auth/login', loginLimiter);
    app.use('/api/auth/forgot', strictAuthLimiter);
    app.use('/api/auth/reset', strictAuthLimiter);
    app.use('/api/auth/register', limiter);
    ['password', 'account'].forEach((p) => app.use('/api/auth/' + p, limiter));

    const enrollLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 10,
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Too many join attempts. Please try again later.' },
    });
    app.post('/api/student/enroll', enrollLimiter);
}

app.use('/api', sameOriginOnly);
app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ ok: true });
    } catch (err) {
        res.status(503).json({ ok: false, message: 'Database not reachable.' });
    }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/professor', requireAuth, requireRole('professor'), require('./routes/professor'));
app.use('/api/student', requireAuth, requireRole('student'), require('./routes/student'));
app.use('/api/i18n', optionalAuth, require('./routes/i18n'));

app.use('/api', (req, res) => res.status(404).json({ message: 'Not found.' }));

const PUBLIC_DIR = config.publicDir;

app.use(express.static(PUBLIC_DIR, { extensions: ['html'], maxAge: IS_PROD ? '1h' : 0 }));

app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html')));

app.use((err, req, res, next) => {
    if (err && (err.code === '22P02' || err.code === '22003')) return res.status(400).json({ message: 'Invalid input.' });
    next(err);
});

app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
        return res.status(413).json({ message: 'The request is too large.' });
    }
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON body.' });
    if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'File is larger than 20 MB.' });
    console.error('[app]', err);
    if (res.headersSent) return next(err);
    res.status(500).json({ message: 'Server error. Please try again.' });
});

async function runDueSchedules() {
    const dueJobs = [];

    await pool.tx(async (client) => {
        const { rows } = await client.query(
            `SELECT rs.*, u.email, u.name AS professor_name, u.preferences
               FROM report_schedules rs
               JOIN users u ON u.id = rs.professor_id
              WHERE rs.next_run <= NOW()
              FOR UPDATE OF rs SKIP LOCKED`,
        );

        for (const s of rows) {
            const inserted = await client.query(
                `INSERT INTO reports (professor_id, title, type, course, course_id, term, format, status, sections)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, 'ready', $8)
                 RETURNING id`,
                [s.professor_id, s.title, s.type, s.course, s.course_id, s.term, s.format, JSON.stringify(s.sections || [])],
            );

            const next = new Date(s.next_run);
            do {
                if (s.frequency === 'weekly') next.setDate(next.getDate() + 7);
                else if (s.frequency === 'monthly') next.setMonth(next.getMonth() + 1);
                else next.setMonth(next.getMonth() + 3);
            } while (next <= new Date());

            await client.query('UPDATE report_schedules SET next_run = $1 WHERE id = $2', [next, s.id]);

            // Email is ON unless the user explicitly turned it off
            const emailEnabled = !(s.preferences && s.preferences.notifications && s.preferences.notifications.email === false);

            if (s.email && emailEnabled) {
                dueJobs.push({
                    reportId: inserted.rows[0].id,
                    to: s.email,
                    title: s.title,
                    format: s.format,
                });
            }
        }
    });

    const baseUrl = (config.appUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');

    for (const job of dueJobs) {
        const downloadUrl = `${baseUrl}/api/professor/reports/${job.reportId}/download`;
        try {
            await sendMail({
                to: job.to,
                subject: `Scheduled report ready: ${job.title}`,
                text:
                    `Hello,\n\nYour scheduled report "${job.title}" (${String(job.format).toUpperCase()}) is ready.\n` +
                    `Download link: ${downloadUrl}\n\nSmart QA`,
            });
        } catch (err) {
            if (err && err.code !== 'MAIL_OFF') {
                console.error('[scheduler:mail]', err.message || err);
            }
        }
    }
}

function startServer() {
    const server = app.listen(PORT, () => console.log('Smart QA running on http://localhost:' + PORT));

    let runningSchedules = false;
    const tick = () => {
        if (runningSchedules) return;
        runningSchedules = true;
        runDueSchedules()
            .catch((err) => console.error('[scheduler]', err))
            .finally(() => {
                runningSchedules = false;
            });
    };
    tick();
    const timer = setInterval(tick, 60000);

    let runningReminders = false;
    const remindTick = () => {
        if (runningReminders) return;
        runningReminders = true;
        sendDeadlineReminders()
            .catch((err) => console.error('[reminders]', err))
            .finally(() => {
                runningReminders = false;
            });
    };
    remindTick();
    const remindTimer = setInterval(remindTick, 60 * 60 * 1000); // every hour

    let runningCleanup = false;
    const cleanup = () => {
        if (runningCleanup) return;
        runningCleanup = true;
        Promise.all([
            pool.query('DELETE FROM revoked_tokens WHERE expires_at < NOW()'),
            pool.query('DELETE FROM password_resets WHERE expires_at < NOW()'),
            pool.query('DELETE FROM email_verifications WHERE expires_at < NOW()'),
        ])
            .catch((err) => console.error('[cleanup]', err))
            .finally(() => {
                runningCleanup = false;
            });
    };
    cleanup();
    const cleanupTimer = setInterval(cleanup, 60 * 60 * 1000);

    const shutdown = () => {
        clearInterval(timer);
        clearInterval(remindTimer);
        clearInterval(cleanupTimer);
        if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
        server.close(async () => {
            await professorRoutes.closeBrowser();
            pool.end().then(
                () => process.exit(0),
                () => process.exit(1),
            );
        });
        setTimeout(() => process.exit(1), 10000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    return server;
}

if (require.main === module) {
    startServer();
}

module.exports = app;
