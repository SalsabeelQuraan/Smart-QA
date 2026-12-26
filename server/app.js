process.env.TZ = process.env.TZ || 'Asia/Amman';

/* Smart QA - server/app.js
   Express application: static frontend (public/), JSON API (/api/*), error handling.

   Run:  node app.js        (or: npm start)
   Requires: npm i express dotenv pg bcryptjs jsonwebtoken multer helmet express-rate-limit
   Env (.env): PORT=3000  DATABASE_URL=postgres://user:pass@localhost:5432/smartqa  JWT_SECRET=<long random string>
*/
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pool = require('./db');
const config = require('./config');
const { requireAuth, requireRole, sameOriginOnly } = require('./middleware/auth');
const { sendMail } = require('./services/mailer');
const { sendDeadlineReminders } = require('./services/reminders');
const { sendEarlyWarningAlerts } = require('./services/alertsMail');
const { sendWeeklyDigests } = require('./services/weeklyDigest');
const professorRoutes = require('./routes/professor');

const app = express();
const PORT = config.port;
const IS_PROD = config.isProd;
const MAIL_CONCURRENCY = 3;

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) {
    const num = Number(process.env.TRUST_PROXY);
    app.set('trust proxy', Number.isFinite(num) && process.env.TRUST_PROXY.trim() !== '' ? num : process.env.TRUST_PROXY === 'true');
}

app.use(
    helmet({
        contentSecurityPolicy: {
            useDefaults: false,
            reportOnly: config.cspReportOnly,
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", 'https://fonts.googleapis.com'],
                styleSrcAttr: ["'unsafe-inline'"],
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

try {
    const compression = require('compression');
    app.use(compression());
} catch (_) {
    // compression is optional
}

app.post('/api/professor/courses/:id/exams', sameOriginOnly, requireAuth, requireRole('professor'), express.json({ limit: '10mb' }));
app.post(
    '/api/professor/courses/:id/exams/precheck',
    sameOriginOnly,
    requireAuth,
    requireRole('professor'),
    express.json({ limit: '10mb' }),
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.use((req, res, next) => {
    if (!req.path.startsWith('/api')) return next();
    const t = Date.now();
    res.on('finish', () => {
        if (res.statusCode >= 400 || !IS_PROD) console.log(req.method, req.path, res.statusCode, Date.now() - t + 'ms');
    });
    next();
});

const loginLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.env === 'test' ? 1000 : 20,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in a few minutes.' },
});

const loginEmailLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.env === 'test' ? 1000 : 8,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
        const rawEmail = (req.body && req.body.email) || '';
        const normalized = String(rawEmail).trim().toLowerCase();
        return normalized ? `login-email:${normalized}` : `login-ip-fallback:${req.ip}`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in a few minutes.' },
});

const forgotLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.forgotMax || (config.env === 'test' ? 1000 : 5),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in a few minutes.' },
});

const resetLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.resetMax || (config.env === 'test' ? 1000 : 10),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in a few minutes.' },
});

app.use('/api/auth/request-invite', forgotLimiter);

const limiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in a few minutes.' },
});

const apiLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs || 60 * 1000,
    max: config.env === 'test' ? 5000 : config.rateLimit.apiMax || 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please try again later.' },
});

app.use('/api/auth/login', loginLimiter, loginEmailLimiter);
app.use('/api/auth/forgot', forgotLimiter);
app.use('/api/auth/reset', resetLimiter);
app.use('/api/auth/register', limiter);
['password', 'account'].forEach((p) => app.use('/api/auth/' + p, limiter));

const enrollLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.enrollMax || (config.env === 'test' ? 1000 : 10),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many join attempts. Please try again later.' },
});
app.post('/api/student/enroll', enrollLimiter);

app.use('/api', sameOriginOnly);
app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ ok: true });
    } catch (err) {
        res.status(503).json({ ok: false, message: 'Database not reachable.' });
    }
});

app.use('/api', apiLimiter);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/professor', requireAuth, requireRole('professor'), professorRoutes);
app.use('/api/student', requireAuth, requireRole('student'), require('./routes/student'));
app.use('/api/i18n', requireAuth, require('./routes/i18n'));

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

async function runWithConcurrency(items, limit, fn) {
    let cursor = 0;
    const workerCount = Math.min(limit, items.length);
    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            await fn(items[idx]);
        }
    });
    await Promise.all(workers);
}

async function pruneAuditLogBatch(batchSize = 500, retentionDays = 90) {
    let totalDeleted = 0;
    while (true) {
        const { rowCount } = await pool.query(
            `WITH expired AS (
                 SELECT ctid
                   FROM audit_log
                  WHERE created_at < NOW() - ($1::int * INTERVAL '1 day')
                  LIMIT $2
             )
             DELETE FROM audit_log a
              USING expired e
              WHERE a.ctid = e.ctid`,
            [retentionDays, batchSize],
        );
        const deleted = rowCount || 0;
        totalDeleted += deleted;
        if (deleted < batchSize) break;
    }
    return totalDeleted;
}

async function pruneAiDailyQuotaBatch(batchSize = 500, retentionDays = 30) {
    let totalDeleted = 0;
    while (true) {
        const { rowCount } = await pool.query(
            `WITH expired AS (
                 SELECT ctid
                   FROM ai_daily_quota
                  WHERE quota_date < CURRENT_DATE - ($1::int * INTERVAL '1 day')
                  LIMIT $2
             )
             DELETE FROM ai_daily_quota q
              USING expired e
              WHERE q.ctid = e.ctid`,
            [retentionDays, batchSize],
        );
        const deleted = rowCount || 0;
        totalDeleted += deleted;
        if (deleted < batchSize) break;
    }
    return totalDeleted;
}

function computeNextScheduleRun(currentNextRun, frequency) {
    const now = new Date();
    const next = new Date(currentNextRun);
    if (!Number.isFinite(next.getTime())) {
        const fallback = new Date(now);
        fallback.setDate(fallback.getDate() + 7);
        return fallback;
    }
    let guard = 0;
    do {
        if (frequency === 'weekly') next.setDate(next.getDate() + 7);
        else if (frequency === 'monthly') next.setMonth(next.getMonth() + 1);
        else next.setMonth(next.getMonth() + 3);
        guard++;
    } while (next <= now && guard < 120);
    return next;
}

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

            const next = computeNextScheduleRun(s.next_run, s.frequency);
            await client.query('UPDATE report_schedules SET next_run = $1 WHERE id = $2', [next, s.id]);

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
    let mailOff = false;

    await runWithConcurrency(dueJobs, MAIL_CONCURRENCY, async (job) => {
        if (mailOff) return;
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
            if (err && err.code === 'MAIL_OFF') {
                mailOff = true;
                return;
            }
            console.error('[scheduler:mail]', err.message || err);
        }
    });
}

function startServer() {
    const server = app.listen(PORT, '0.0.0.0', () => console.log('Smart QA running on http://0.0.0.0:' + PORT));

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
    const remindTimer = setInterval(remindTick, 60 * 60 * 1000);

    let runningMore = false;
    const moreTick = () => {
        if (runningMore) return;
        runningMore = true;
        Promise.all([sendEarlyWarningAlerts(), sendWeeklyDigests()])
            .catch((err) => console.error('[mail jobs]', err))
            .finally(() => {
                runningMore = false;
            });
    };
    moreTick();
    const moreTimer = setInterval(moreTick, 60 * 60 * 1000);

    let runningCleanup = false;
    const cleanup = () => {
        if (runningCleanup) return;
        runningCleanup = true;
        Promise.all([
            pool.query('DELETE FROM revoked_tokens WHERE expires_at < NOW()'),
            pool.query('DELETE FROM password_resets WHERE expires_at < NOW()'),
            pool.query('DELETE FROM email_verifications WHERE expires_at < NOW()'),
            pruneAuditLogBatch(500, 90),
            pruneAiDailyQuotaBatch(500, 30),
        ])
            .catch((err) => console.error('[cleanup]', err))
            .finally(() => {
                runningCleanup = false;
            });
    };
    cleanup();
    const cleanupTimer = setInterval(cleanup, 60 * 60 * 1000);

    let shuttingDown = false;
    const shutdown = () => {
        if (shuttingDown) return;
        shuttingDown = true;
        clearInterval(timer);
        clearInterval(remindTimer);
        clearInterval(cleanupTimer);
        clearInterval(moreTimer);
        if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
        server.close(async () => {
            await professorRoutes.closeBrowser().catch(() => {});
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
