// Smart QA - server/test/api.test.js. Safe to run more than once.
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const PASSWORD = process.env.TEST_USER_PASSWORD || 'Password123';

async function serverUp() {
    try {
        const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(3000) });
        return res.ok;
    } catch {
        return false;
    }
}

async function login(email) {
    const res = await fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: PASSWORD, remember: false }),
    });
    assert.equal(res.status, 200, `login failed for ${email} (is the database seeded?)`);

    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const sessionCookie = setCookies.find((c) => c.startsWith('qa_session=')) || setCookies[0];
    assert.ok(sessionCookie, `missing qa_session cookie for ${email}`);
    return sessionCookie.split(';')[0];
}

test('API smoke test', async (t) => {
    if (!(await serverUp())) return t.skip(`server is not running on ${BASE}`);

    const student = await login('student@smartqa.test');
    const prof = await login('prof@smartqa.test');
    const get = (route, cookie) => fetch(`${BASE}${route}`, { headers: cookie ? { Cookie: cookie } : {} });

    await t.test('no cookie -> 401', async () => {
        assert.equal((await get('/api/student/dashboard')).status, 401);
    });
    await t.test('student can open the student dashboard', async () => {
        assert.equal((await get('/api/student/dashboard', student)).status, 200);
    });
    await t.test('student cannot open professor routes -> 403', async () => {
        assert.equal((await get('/api/professor/dashboard', student)).status, 403);
    });
    await t.test('professor cannot open student routes -> 403', async () => {
        assert.equal((await get('/api/student/dashboard', prof)).status, 403);
    });
    await t.test('non-numeric id -> 400, not 500', async () => {
        assert.equal((await get('/api/professor/documents/abc/download', prof)).status, 400);
    });
    await t.test('cross-site POST is blocked -> 403', async () => {
        const res = await fetch(`${BASE}/api/auth/logout`, {
            method: 'POST',
            headers: { Origin: 'http://evil.com' },
        });
        assert.equal(res.status, 403);
    });
});
