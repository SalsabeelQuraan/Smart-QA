// Smart QA - server/test/helpers.js
// Shared helpers for the API tests (they talk to a running server).
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const OFFICIAL_EMAIL_DOMAIN = process.env.OFFICIAL_EMAIL_DOMAIN || 'gmail.com';
const TEST_EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN || 'smartqa.test';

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
        return (await fetch(BASE + '/api/health')).ok;
    } catch (e) {
        return false;
    }
}

// In CI (GitHub sets CI=true) a missing server is a FAILURE, locally it is a skip.
async function needServer(t) {
    if (await serverUp()) return true;
    if (process.env.CI) throw new Error('Server is not running on ' + BASE);
    t.skip('server is not running on ' + BASE + ' (start it with: npm start)');
    return false;
}

// Sends one request and returns { status, data, text, headers, cookie }.
// cookie = the new "qa_session=..." value if the server set one, otherwise null.
async function call(method, pathName, opts) {
    opts = opts || {};
    const headers = {};
    if (opts.cookie) headers.Cookie = opts.cookie;
    let body;
    if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }
    Object.assign(headers, opts.headers || {});

    const res = await fetch(BASE + pathName, { method: method, headers: headers, body: body });
    const text = await res.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch (e) {
        data = text;
    }
    if (res.status === 429) {
        throw new Error('Rate limited (429) on ' + method + ' ' + pathName + '. Wait 15 minutes or restart the server.');
    }

    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    const raw = setCookies.find((c) => c.indexOf('qa_session=') === 0);
    const value = raw ? raw.split(';')[0] : null;
    return {
        status: res.status,
        data: data,
        text: text,
        headers: res.headers,
        cookie: value && value !== 'qa_session=' ? value : null,
    };
}

async function login(email, password) {
    const r = await call('POST', '/api/auth/login', {
        body: { email: email, password: password || 'Password123', remember: false },
    });
    if (r.status !== 200 || !r.cookie) {
        throw new Error('Login failed for ' + email + ' (status ' + r.status + '). Did you run "npm run seed"?');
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
