/* Smart QA - server/routes/auth.js
   Authentication & account routes, mounted at /api/auth :
     GET    /policy                                                                      -> { policy }
     POST   /register            { name, email, password, role, department, universityId } -> { user }
     POST   /login               { email, password, remember }                              -> { user }
     POST   /logout              (revokes token + clears cookie)
     GET    /verify-email        ?token=... (renders verification confirmation page)
     POST   /verify-email        { token }
     POST   /resend-verification (requires auth)
     GET    /me                  -> { user }
     PUT    /profile             { name, email, department, universityId }                  -> { user }
     PUT    /password            { currentPassword, newPassword }
     PUT    /preferences         { language, theme, notifications, leaderboard? }
     DELETE /account             { password }
     POST   /forgot              { email }
     POST   /reset               { token, password }
     POST   /request-invite      { email }

   Requires: npm i express bcryptjs jsonwebtoken pg
   Env: JWT_SECRET (required in production)
*/
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const {
    requireAuth,
    requireRole,
    signToken,
    setAuthCookie,
    clearAuthCookie,
    readToken,
    revokeToken,
    invalidateUserCache,
    audit,
} = require('../middleware/auth');
const pool = require('../db');
const config = require('../config');
const { sendMail } = require('../services/mailer');
const { recomputeCourse } = require('../services/courseLoad');
const { sendProfessorInviteToEmail, useProfessorCode } = require('../services/professorInvite');
const { PASSWORD_POLICY, strongEnough, weakPasswordMsg, clientPasswordPolicy } = require('../services/passwordPolicy');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', PASSWORD_POLICY.bcryptRounds);
const domains = config.invite.emailDomains;
const allowedEmail = (email) => !domains.length || domains.some((d) => email.endsWith('@' + d));
const allowedDomainsText = () => domains.map((d) => '@' + d).join(', ');
const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['student', 'professor'];

function baseUrl(req) {
    return config.appUrl || (config.isProd ? null : req.protocol + '://' + req.get('host'));
}

async function countRecentActions(userId, action, windowSql = '15 minutes') {
    const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS n
           FROM audit_log
          WHERE user_id = $1
            AND action = $2
            AND created_at > NOW() - ($3::interval)`,
        [userId, action, windowSql],
    );
    return Number((rows[0] && rows[0].n) || 0);
}

async function tooManyResends(userId) {
    return (await countRecentActions(userId, 'auth.resend_verification', '15 minutes')) >= 3;
}

async function tooManyResets(userId) {
    return (await countRecentActions(userId, 'auth.password_reset_request', '15 minutes')) >= 3;
}

async function verifyUserPassword(userId, password) {
    if (!password) return false;
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    const row = rows[0];
    if (!row || !row.password_hash) return false;
    return bcrypt.compare(password, row.password_hash);
}

async function sendVerificationMail(req, user) {
    const base = baseUrl(req);
    if (!base) {
        console.error('[auth] APP_URL is not set: cannot build the verification link');
        return;
    }
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query('DELETE FROM email_verifications WHERE user_id = $1', [user.id]);
    await pool.query(`INSERT INTO email_verifications (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '24 hours')`, [
        sha(token),
        user.id,
    ]);
    await sendMail({
        to: user.email,
        subject: 'Verify your Smart QA email address',
        text:
            'Hello ' +
            user.name +
            ',\n\nPlease verify your email address by opening this link (valid for 24 hours):\n' +
            base +
            '/api/auth/verify-email?token=' +
            token +
            '\n\nIf you did not create this account, ignore this email.',
    });
}

function publicUser(row) {
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        department: row.department || '',
        universityId: row.university_id || '',
        emailVerified: !!row.email_verified_at,
        createdAt: row.created_at,
        lastLogin: row.last_login,
        preferences: row.preferences || {},
    };
}

function fail(res, status, message, code = 'AUTH_ERROR') {
    return res.status(status).json({ message, code });
}

const wrap = (fn) => (req, res) =>
    fn(req, res).catch((err) => {
        if (err && (err.code === '22P02' || err.code === '22003')) {
            return fail(res, 400, 'Invalid input.', 'INVALID_INPUT');
        }
        if (err && err.code === '23505') {
            const msg =
                err.constraint === 'ux_users_student_uid' ? 'This university ID is already registered.' : 'This email is already used.';
            return fail(res, 409, msg, 'DUPLICATE_VALUE');
        }
        console.error('[auth]', err);
        fail(res, 500, 'Server error. Please try again.', 'SERVER_ERROR');
    });

async function runWithConcurrency(items, limit, fn) {
    const queue = items.slice();
    const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
        while (queue.length) {
            const item = queue.shift();
            await fn(item);
        }
    });
    await Promise.all(workers);
}

router.get('/policy', (req, res) => {
    res.json({ policy: clientPasswordPolicy() });
});

router.post(
    '/register',
    wrap(async (req, res) => {
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const email = String(b.email || '')
            .trim()
            .toLowerCase();
        const password = String(b.password || '');
        const role = String(b.role || 'student');
        const department = String(b.department || '').trim();
        const universityId = String(b.universityId || '').trim();

        if (!name || name.length > 100) {
            return fail(res, 400, 'Please enter your full name.', 'INVALID_NAME');
        }
        if (email.length > 254 || department.length > 100 || universityId.length > 30) {
            return fail(res, 400, 'One of the fields is too long.', 'FIELD_TOO_LONG');
        }
        if (!EMAIL_RE.test(email)) {
            return fail(res, 400, 'Please enter a valid email address.', 'INVALID_EMAIL');
        }
        if (role === 'student' && !allowedEmail(email)) {
            return fail(
                res,
                400,
                'Please register with your university email (' + allowedDomainsText() + ').',
                'UNIVERSITY_EMAIL_REQUIRED',
            );
        }
        if (ROLES.indexOf(role) < 0) {
            return fail(res, 400, 'Invalid role.', 'INVALID_ROLE');
        }
        if (!strongEnough(password)) {
            return fail(res, 400, weakPasswordMsg(), 'WEAK_PASSWORD');
        }
        if (role === 'student' && !universityId) {
            return fail(res, 400, 'Please enter your university ID.', 'MISSING_UNIVERSITY_ID');
        }

        const exists = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
        if (exists.rows.length) {
            return fail(res, 409, 'An account with this email already exists.', 'EMAIL_ALREADY_EXISTS');
        }

        if (role === 'professor' && !(await useProfessorCode(email, b.inviteCode))) {
            return fail(res, 403, 'Invalid or expired invite code.', 'INVALID_INVITE_CODE');
        }

        const hash = await bcrypt.hash(password, PASSWORD_POLICY.bcryptRounds);
        const initialPrefs = role === 'student' ? { leaderboard: false } : {};
        const { rows } = await pool.query(
            `INSERT INTO users (name, email, password_hash, role, department, university_id, preferences, last_login)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW()) RETURNING *`,
            [name, email, hash, role, department || null, universityId || null, JSON.stringify(initialPrefs)],
        );

        const user = rows[0];
        sendVerificationMail(req, user).catch((err) => console.error('[mail]', err.message));
        audit(req, 'auth.register', email, user.id);

        setAuthCookie(res, signToken(user, false), false);
        res.status(201).json({ user: publicUser(user) });
    }),
);

async function verifyEmailToken(token) {
    if (!token) return false;
    const { rows } = await pool.query('SELECT user_id FROM email_verifications WHERE token_hash = $1 AND expires_at > NOW()', [sha(token)]);
    if (!rows[0]) return false;

    const uid = rows[0].user_id;
    await pool.tx(async (client) => {
        await client.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1', [uid]);
        await client.query('DELETE FROM email_verifications WHERE user_id = $1', [uid]);
    });
    return true;
}

router.get('/verify-email', (req, res) => {
    const token = String((req.query || {}).token || '');
    const validFormat = /^[a-fA-F0-9]{64}$/.test(token);

    res.status(validFormat ? 200 : 400).type('html').send(`<!doctype html>
    <html lang="en">
    <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Verify Email — Smart QA</title>
    <link rel="stylesheet" href="/css/verify-email.css" />
    </head>
    <body>
    <div class="card">
        <h2>Verify your email</h2>
        <p class="msg">${validFormat ? 'Click the button below to confirm your email address.' : '<span class="err">Invalid verification link.</span>'}</p>
        <button id="confirmBtn" type="button" ${validFormat ? '' : 'disabled'}>Confirm Email</button>
        <div id="status" class="msg"></div>
        <a href="/login.html">Back to sign in</a>
    </div>
    <script src="/js/verify-email.js" defer></script>
    </body>
    </html>`);
});

router.post(
    '/verify-email',
    wrap(async (req, res) => {
        const token = String((req.body || {}).token || '');
        const ok = await verifyEmailToken(token);
        if (!ok) {
            return fail(res, 400, 'This verification link is invalid or has expired.', 'INVALID_VERIFICATION_TOKEN');
        }
        res.json({ ok: true, message: 'Email verified successfully.' });
    }),
);

router.post(
    '/resend-verification',
    requireAuth,
    wrap(async (req, res) => {
        if (req.user.email_verified_at) return res.json({ ok: true, alreadyVerified: true });
        if (await tooManyResends(req.user.id)) {
            return fail(res, 429, 'Too many verification requests. Please try again later.', 'RATE_LIMITED');
        }
        await audit(req, 'auth.resend_verification', req.user.email, req.user.id);
        await sendVerificationMail(req, req.user);
        res.json({ ok: true });
    }),
);

router.post(
    '/login',
    wrap(async (req, res) => {
        const email = String((req.body || {}).email || '')
            .trim()
            .toLowerCase();
        const password = String((req.body || {}).password || '');
        const remember = !!(req.body || {}).remember;

        if (!email || !password) {
            return fail(res, 400, 'Incorrect email or password.', 'INVALID_CREDENTIALS');
        }

        const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        const user = rows[0];
        const ok = (await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH)) && !!user;
        if (!ok) {
            return fail(res, 401, 'Incorrect email or password.', 'INVALID_CREDENTIALS');
        }

        const updated = await pool.query('UPDATE users SET last_login = NOW() WHERE id = $1 RETURNING *', [user.id]);
        audit(req, 'auth.login', email, user.id);

        setAuthCookie(res, signToken(user, remember), remember);
        res.json({ user: publicUser(updated.rows[0]) });
    }),
);

router.post(
    '/logout',
    wrap(async (req, res) => {
        await revokeToken(readToken(req));
        clearAuthCookie(res);
        res.json({ ok: true });
    }),
);

router.get(
    '/me',
    requireAuth,
    wrap(async (req, res) => {
        const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
        const user = rows[0] || req.user;
        res.json({ user: publicUser(user) });
    }),
);

router.put(
    '/profile',
    requireAuth,
    wrap(async (req, res) => {
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const email = String(b.email || '')
            .trim()
            .toLowerCase();
        const department = String(b.department || '').trim();
        const universityId = String(b.universityId || '').trim();
        const currentPassword = String(b.currentPassword || '');

        if (!name || name.length > 100) {
            return fail(res, 400, 'Please enter your full name.', 'INVALID_NAME');
        }
        if (email.length > 254 || department.length > 100 || universityId.length > 30) {
            return fail(res, 400, 'One of the fields is too long.', 'FIELD_TOO_LONG');
        }
        if (!EMAIL_RE.test(email)) {
            return fail(res, 400, 'Please enter a valid email address.', 'INVALID_EMAIL');
        }
        if (req.user.role === 'student' && !universityId) {
            return fail(res, 400, 'Please enter your university ID.', 'MISSING_UNIVERSITY_ID');
        }
        if (req.user.role === 'student' && email !== req.user.email && !allowedEmail(email)) {
            return fail(res, 400, 'Please use your university email (' + allowedDomainsText() + ').', 'UNIVERSITY_EMAIL_REQUIRED');
        }
        const taken = await pool.query('SELECT 1 FROM users WHERE email = $1 AND id <> $2', [email, req.user.id]);
        if (taken.rows.length) {
            return fail(res, 409, 'This email is already used by another account.', 'EMAIL_ALREADY_EXISTS');
        }

        const emailChanged = email !== req.user.email;
        if (emailChanged) {
            if (!currentPassword) {
                return fail(res, 400, 'Please enter your current password to change your email.', 'MISSING_CURRENT_PASSWORD');
            }
            const pwOk = await verifyUserPassword(req.user.id, currentPassword);
            if (!pwOk) {
                return fail(res, 400, 'Current password is incorrect.', 'INCORRECT_PASSWORD');
            }
        }

        const { rows } = await pool.query(
            `UPDATE users
                SET name = $1,
                    email = $2,
                    department = $3,
                    university_id = $4,
                    email_verified_at = CASE WHEN $6 THEN NULL ELSE email_verified_at END
              WHERE id = $5 RETURNING *`,
            [name, email, department || null, universityId || null, req.user.id, emailChanged],
        );
        const updatedUser = rows[0];
        if (typeof invalidateUserCache === 'function') invalidateUserCache(req.user.id);
        if (emailChanged) {
            audit(req, 'auth.email_change', email, req.user.id);
            sendVerificationMail(req, updatedUser).catch((err) => console.error('[mail]', err.message));
        }
        res.json({ user: publicUser(updatedUser) });
    }),
);

router.put(
    '/password',
    requireAuth,
    wrap(async (req, res) => {
        const current = String((req.body || {}).currentPassword || '');
        const next = String((req.body || {}).newPassword || '');

        if (!current) {
            return fail(res, 400, 'Please enter your current password.', 'MISSING_CURRENT_PASSWORD');
        }
        if (!strongEnough(next)) {
            return fail(res, 400, weakPasswordMsg(), 'WEAK_PASSWORD');
        }
        if (next === current) {
            return fail(res, 400, 'New password must be different from the current one.', 'PASSWORD_UNCHANGED');
        }

        const ok = await verifyUserPassword(req.user.id, current);
        if (!ok) {
            return fail(res, 400, 'Current password is incorrect.', 'INCORRECT_PASSWORD');
        }

        const hash = await bcrypt.hash(next, PASSWORD_POLICY.bcryptRounds);
        await pool.query('UPDATE users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2', [hash, req.user.id]);
        if (typeof invalidateUserCache === 'function') invalidateUserCache(req.user.id);
        await revokeToken(readToken(req));
        audit(req, 'auth.password_change', req.user.email, req.user.id);

        setAuthCookie(res, signToken(req.user, false), false);
        res.json({ ok: true });
    }),
);

router.put(
    '/preferences',
    requireAuth,
    wrap(async (req, res) => {
        const b = req.body || {};
        const { rows: existingRows } = await pool.query('SELECT preferences FROM users WHERE id = $1', [req.user.id]);
        const current = (existingRows[0] && existingRows[0].preferences) || req.user.preferences || {};
        const currentNotif = current.notifications || {};
        const incomingNotif = b.notifications || {};

        const prefs = {
            language: b.language ? (b.language === 'ar' ? 'ar' : 'en') : current.language || 'en',
            theme: b.theme ? (b.theme === 'dark' ? 'dark' : 'light') : current.theme || 'light',
            notifications: {
                email: typeof incomingNotif.email === 'boolean' ? incomingNotif.email : !!currentNotif.email,
                deadlines: typeof incomingNotif.deadlines === 'boolean' ? incomingNotif.deadlines : !!currentNotif.deadlines,
                alerts: typeof incomingNotif.alerts === 'boolean' ? incomingNotif.alerts : !!currentNotif.alerts,
                weekly: typeof incomingNotif.weekly === 'boolean' ? incomingNotif.weekly : !!currentNotif.weekly,
            },
        };
        if (typeof b.leaderboard === 'boolean') {
            prefs.leaderboard = b.leaderboard;
        } else if (typeof current.leaderboard === 'boolean') {
            prefs.leaderboard = current.leaderboard;
        }
        const { rows } = await pool.query(
            `UPDATE users
                SET preferences = COALESCE(preferences, '{}'::jsonb) || $1::jsonb
              WHERE id = $2
          RETURNING preferences`,
            [JSON.stringify(prefs), req.user.id],
        );
        if (typeof invalidateUserCache === 'function') invalidateUserCache(req.user.id);
        res.json({ preferences: (rows[0] && rows[0].preferences) || prefs });
    }),
);

router.delete(
    '/account',
    requireAuth,
    wrap(async (req, res) => {
        const password = String((req.body || {}).password || '');
        if (!password) {
            return fail(res, 400, 'Please enter your password.', 'MISSING_PASSWORD');
        }

        const ok = await verifyUserPassword(req.user.id, password);
        if (!ok) {
            return fail(res, 400, 'Current password is incorrect.', 'INCORRECT_PASSWORD');
        }

        const targetEmail = req.user.email;
        const targetId = req.user.id;
        const token = readToken(req);

        const enrolledCourses = await pool.query(
            'SELECT DISTINCT course_id FROM enrollments WHERE student_id = $1 AND course_id IS NOT NULL',
            [targetId],
        );
        const docs = await pool.query('SELECT file_path FROM documents WHERE professor_id = $1 AND file_path IS NOT NULL', [targetId]);
        const affectedCourseIds = enrolledCourses.rows.map((r) => r.course_id).filter(Boolean);

        let deletedResourceFiles = [];
        await pool.tx(async (client) => {
            const resRows = await client.query('DELETE FROM resources WHERE professor_id = $1 RETURNING file_path', [targetId]);
            deletedResourceFiles = resRows.rows;
            await client.query('DELETE FROM users WHERE id = $1', [targetId]);
            if (affectedCourseIds.length) {
                await client.query(
                    `UPDATE courses
                        SET students = (SELECT COUNT(*)::int FROM enrollments WHERE course_id = courses.id)
                      WHERE id = ANY($1::int[])`,
                    [affectedCourseIds],
                );
            }
        });

        await runWithConcurrency(affectedCourseIds, 4, (cid) => recomputeCourse(cid).catch((err) => console.error('[courseLoad]', err)));

        if (typeof invalidateUserCache === 'function') invalidateUserCache(targetId);
        await revokeToken(token);
        await audit(req, 'account.delete', targetEmail, null);

        const dir = path.join(__dirname, '..', 'uploads');
        docs.rows.concat(deletedResourceFiles).forEach((r) => {
            if (r.file_path) fs.unlink(path.join(dir, path.basename(r.file_path)), () => {});
        });

        clearAuthCookie(res);
        res.json({ ok: true });
    }),
);

router.post(
    '/forgot',
    wrap(async (req, res) => {
        const email = String((req.body || {}).email || '')
            .trim()
            .toLowerCase();
        if (EMAIL_RE.test(email)) {
            const { rows } = await pool.query('SELECT id, name FROM users WHERE email = $1', [email]);
            if (rows[0] && !(await tooManyResets(rows[0].id))) {
                const base = baseUrl(req);
                if (!base) {
                    console.error('[auth] APP_URL is not set: cannot build the reset link');
                } else {
                    const token = crypto.randomBytes(32).toString('hex');
                    await audit(req, 'auth.password_reset_request', email, rows[0].id);
                    await pool.query('DELETE FROM password_resets WHERE user_id = $1', [rows[0].id]);
                    await pool.query(
                        `INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
                        [sha(token), rows[0].id],
                    );
                    sendMail({
                        to: email,
                        subject: 'Reset your Smart QA password',
                        text:
                            'Hello ' +
                            rows[0].name +
                            ',\n\nOpen this link to choose a new password (valid for 1 hour):\n' +
                            base +
                            '/reset.html?token=' +
                            token +
                            '\n\nIf you did not ask for this, ignore this email.',
                    }).catch((err) => console.error('[mail]', err.message));
                }
            }
        }
        res.json({ ok: true });
    }),
);

router.post(
    '/reset',
    wrap(async (req, res) => {
        const token = String((req.body || {}).token || '');
        const password = String((req.body || {}).password || '');
        if (!strongEnough(password)) {
            return fail(res, 400, weakPasswordMsg(), 'WEAK_PASSWORD');
        }

        const { rows } = await pool.query('SELECT user_id FROM password_resets WHERE token_hash = $1 AND expires_at > NOW()', [sha(token)]);
        if (!rows[0]) {
            return fail(res, 400, 'This reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
        }

        const uid = rows[0].user_id;
        const hash = await bcrypt.hash(password, PASSWORD_POLICY.bcryptRounds);
        await pool.tx(async (client) => {
            await client.query('UPDATE users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2', [hash, uid]);
            await client.query('DELETE FROM password_resets WHERE user_id = $1', [uid]);
        });
        if (typeof invalidateUserCache === 'function') invalidateUserCache(uid);
        await audit(req, 'auth.password_reset', null, uid);
        res.json({ ok: true });
    }),
);

router.post(
    '/request-invite',
    wrap(async (req, res) => {
        const email = String((req.body || {}).email || '')
            .trim()
            .toLowerCase();

        const result = await sendProfessorInviteToEmail(email).catch((err) => {
            console.error('[mail]', err && err.message ? err.message : err);
            return { sent: false, reason: 'send_failed' };
        });
        console.log('[invite]', email, result.sent ? 'sent' : result.reason);

        if (result.sent) {
            await audit(req, 'auth.invite_request', result.email, null);
        }

        res.json({ ok: true, sent: !!result.sent, reason: result.sent ? undefined : result.reason });
    }),
);

module.exports = router;
module.exports.requireAuth = requireAuth;
module.exports.requireRole = requireRole;
