/* Smart QA - server/middleware/auth.js
   Authentication middleware. The JWT now lives in an httpOnly cookie.

     requireAuth / requireRole / optionalAuth / requireVerifiedEmail
     signToken(user, remember)
     setAuthCookie(res, token, remember) / clearAuthCookie(res)
     sameOriginOnly                      blocks cross-site POST/PUT/PATCH/DELETE (CSRF)
     audit(req, action, target, userIdOverride)
                                         writes security events to audit_log
*/
const jwt = require('jsonwebtoken');
const pool = require('../db');
const config = require('../config');
const USER_COLUMNS =
    'id, name, email, role, department, university_id, preferences, created_at, last_login, password_changed_at, email_verified_at';
const crypto = require('crypto');

const JWT_SECRET = config.jwt.secret;
const JWT_ALG = 'HS256';
const COOKIE_NAME = 'qa_session';
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

function fail(res, status, message, code = 'AUTH_ERROR') {
    return res.status(status).json({ message, code });
}

function signToken(user, remember) {
    return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, {
        algorithm: JWT_ALG,
        expiresIn: remember ? config.jwt.rememberExpiresIn : config.jwt.expiresIn,
        jwtid: crypto.randomUUID(),
    });
}

function cookieOptions() {
    return { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/' };
}

function setAuthCookie(res, token, remember) {
    const opts = cookieOptions();
    if (remember) opts.maxAge = REMEMBER_MS;
    res.cookie(COOKIE_NAME, token, opts);
}

function clearAuthCookie(res) {
    res.clearCookie(COOKIE_NAME, cookieOptions());
}

function parseCookies(header) {
    const out = {};
    String(header || '')
        .split(';')
        .forEach((part) => {
            const i = part.indexOf('=');
            if (i < 0) return;
            const key = part.slice(0, i).trim();
            if (!key) return;
            try {
                out[key] = decodeURIComponent(part.slice(i + 1).trim());
            } catch (e) {
                /* ignore bad cookie */
            }
        });
    return out;
}

function readToken(req) {
    const fromCookie = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (fromCookie) return fromCookie;
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

async function loadUser(token) {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALG] });
    const { rows } = await pool.query(
        'SELECT ' + USER_COLUMNS + ', EXISTS (SELECT 1 FROM revoked_tokens WHERE jti = $2) AS revoked FROM users WHERE id = $1',
        [payload.id, payload.jti || ''],
    );
    const user = rows[0];
    if (!user) return null;
    if (user.revoked) {
        const err = new Error('revoked');
        err.name = 'JsonWebTokenError';
        throw err;
    }
    delete user.revoked; // do not leak it into req.user
    if (user.password_changed_at && payload.iat < Math.floor(new Date(user.password_changed_at).getTime() / 1000)) {
        const err = new Error('stale token');
        err.name = 'JsonWebTokenError';
        throw err;
    }
    return user;
}

async function requireAuth(req, res, next) {
    const token = readToken(req);
    if (!token) return fail(res, 401, 'Authentication required.', 'AUTH_REQUIRED');

    let user;
    try {
        user = await loadUser(token);
    } catch (err) {
        if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError' || err.name === 'NotBeforeError') {
            clearAuthCookie(res);
            return fail(res, 401, 'Session expired. Please log in again.', 'SESSION_EXPIRED');
        }
        console.error('[auth middleware]', err);
        return fail(res, 500, 'Server error. Please try again.', 'SERVER_ERROR');
    }

    if (!user) {
        clearAuthCookie(res);
        return fail(res, 401, 'Account no longer exists.', 'ACCOUNT_NOT_FOUND');
    }
    req.user = user;
    next();
}

function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) return fail(res, 401, 'Authentication required.', 'AUTH_REQUIRED');
        if (roles.indexOf(req.user.role) < 0) {
            return fail(res, 403, 'You do not have access to this resource.', 'FORBIDDEN_ROLE');
        }
        next();
    };
}

function requireVerifiedEmail(req, res, next) {
    if (!req.user) return fail(res, 401, 'Authentication required.', 'AUTH_REQUIRED');
    if (!req.user.email_verified_at) {
        return fail(res, 403, 'Please verify your email address before using this feature.', 'EMAIL_NOT_VERIFIED');
    }
    next();
}

async function optionalAuth(req, res, next) {
    const token = readToken(req);
    if (!token) return next();
    try {
        req.user = (await loadUser(token)) || undefined;
    } catch (err) {
        /* invalid token: continue as guest */
    }
    next();
}

function sameOriginOnly(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    let host;
    try {
        host = new URL(origin).host;
    } catch (e) {
        return fail(res, 403, 'Bad origin.', 'INVALID_ORIGIN');
    }
    const expectedHost = req.get('host');
    if (!expectedHost || host !== expectedHost) {
        return fail(res, 403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    next();
}

async function revokeToken(token) {
    if (!token) return;
    try {
        const p = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALG] });
        if (p.jti) {
            await pool.query('INSERT INTO revoked_tokens (jti, expires_at) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING', [
                p.jti,
                p.exp,
            ]);
        }
    } catch (e) {
        /* invalid or already expired: nothing to cancel */
    }
}

const audit = (req, action, target, userIdOverride) => {
    // undefined = use the logged-in user, null = explicitly no user
    const uid = userIdOverride !== undefined ? userIdOverride : req && req.user ? req.user.id : null;
    return pool
        .query('INSERT INTO audit_log (user_id, action, target, ip) VALUES ($1,$2,$3,$4)', [
            uid,
            action,
            target || null,
            req ? req.ip : null,
        ])
        .catch(() => {});
};

module.exports = {
    requireAuth,
    requireRole,
    requireVerifiedEmail,
    optionalAuth,
    signToken,
    readToken,
    revokeToken,
    setAuthCookie,
    clearAuthCookie,
    sameOriginOnly,
    audit,
    JWT_SECRET,
};
