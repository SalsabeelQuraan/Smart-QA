// Smart QA - server/test/helpers.js
// Shared helpers for the API tests (they talk to a running server).
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const OFFICIAL_EMAIL_DOMAIN = process.env.OFFICIAL_EMAIL_DOMAIN || 'gmail.com';
const TEST_EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN || 'smartqa.test';
const DEFAULT_PASSWORD = process.env.TEST_USER_PASSWORD || 'Password123';

function testEmail(prefix = 'user') {
    const clean = String(prefix || 'user')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._+-]/g, '');
    const localPart = clean || 'user';
    const address = localPart.includes('@') ? localPart.split('@')[0] : localPart;
    return `${address}@${TEST_EMAIL_DOMAIN}`;
}

async function serverUp() {
    try {
        const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(3000) });
        return res.ok;
    } catch {
        return false;
    }
}

async function needServer(t) {
    if (await serverUp()) return true;
    if (process.env.CI) throw new Error(`Server is not running on ${BASE}`);
    t.skip(`server is not running on ${BASE} (start it with: npm start)`);
    return false;
}

async function call(method, pathName, opts = {}) {
    const headers = {};
    if (opts.cookie) headers.Cookie = opts.cookie;

    let body;
    if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    Object.assign(headers, opts.headers || {});

    const res = await fetch(`${BASE}${pathName}`, { method, headers, body });
    const text = await res.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = text;
    }

    if (res.status === 429 && !opts.allowRateLimit) {
        throw new Error(`Rate limited (429) on ${method} ${pathName}. Wait 15 minutes or restart the server.`);
    }

    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const raw = setCookies.find((c) => c.startsWith('qa_session='));
    const value = raw ? raw.split(';')[0] : null;

    return {
        status: res.status,
        data,
        text,
        headers: res.headers,
        cookie: value && value !== 'qa_session=' ? value : null,
    };
}

async function login(email, password) {
    const r = await call('POST', '/api/auth/login', {
        body: { email, password: password || DEFAULT_PASSWORD, remember: false },
    });
    if (r.status !== 200 || !r.cookie) {
        throw new Error(`Login failed for ${email} (status ${r.status}). Did you run "npm run seed"?`);
    }
    return r.cookie;
}

module.exports = {
    BASE,
    OFFICIAL_EMAIL_DOMAIN,
    TEST_EMAIL_DOMAIN,
    testEmail,
    serverUp,
    needServer,
    call,
    login,
};
