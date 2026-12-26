// Smart QA - server/test/api/auth.api.test.js
// Full account life: register -> login -> profile -> password -> logout -> delete.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { call, needServer } = require('../helpers');

const rawDomain = process.env.ALLOWED_EMAIL_DOMAIN || 'smartqa.test';
const DOMAIN =
    rawDomain
        .split(',')
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .find(Boolean) || 'smartqa.test';

const stamp = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
const EMAIL = ('Auto.Test' + stamp + '@' + DOMAIN).toLowerCase();
const PW1 = 'TestPass12345';
const PW2 = 'NewPass12345';

const valid = (extra) =>
    Object.assign(
        {
            name: 'Auto Test',
            email: 'Auto.Test' + stamp + '@' + DOMAIN.toUpperCase(),
            password: PW1,
            role: 'student',
            department: 'CS',
            universityId: 'T' + stamp,
        },
        extra || {},
    );

test('Auth API', async (t) => {
    if (!(await needServer(t))) return;

    let cookie = null;
    let password = PW1;

    t.after(async () => {
        for (const pw of [PW1, PW2]) {
            try {
                const l = await call('POST', '/api/auth/login', { body: { email: EMAIL, password: pw } });
                if (l.status === 200 && l.cookie) {
                    await call('DELETE', '/api/auth/account', { cookie: l.cookie, body: { password: pw } });
                }
            } catch (_) {
                // ignore cleanup errors
            }
        }
    });

    await t.test('register: rejects bad input', async () => {
        const weak = await call('POST', '/api/auth/register', { body: valid({ password: 'short1' }) });
        assert.equal(weak.status, 400);
        const noDigits = await call('POST', '/api/auth/register', { body: valid({ password: 'abcdefghijkl' }) });
        assert.equal(noDigits.status, 400);
        const badEmail = await call('POST', '/api/auth/register', { body: valid({ email: 'not-an-email' }) });
        assert.equal(badEmail.status, 400);
        const noId = await call('POST', '/api/auth/register', { body: valid({ universityId: '' }) });
        assert.equal(noId.status, 400);
        assert.match(noId.data.message, /university ID/);
        const prof = await call('POST', '/api/auth/register', { body: valid({ role: 'professor' }) });
        assert.equal(prof.status, 403);
    });

    await t.test('register: creates a student, lower-cases the email, sets the cookie', async () => {
        const r = await call('POST', '/api/auth/register', { body: valid() });
        assert.equal(r.status, 201);
        assert.ok(r.cookie, 'session cookie expected');
        assert.equal(r.data.user.role, 'student');
        assert.equal(r.data.user.email, EMAIL);
        assert.equal(r.data.user.emailVerified, false);
        assert.equal('passwordHash' in r.data.user || 'password_hash' in r.data.user, false);
        cookie = r.cookie;
    });

    await t.test('register: the same email again -> 409', async () => {
        const r = await call('POST', '/api/auth/register', { body: valid() });
        assert.equal(r.status, 409);
    });

    await t.test('/me needs a session', async () => {
        assert.equal((await call('GET', '/api/auth/me')).status, 401);
        const r = await call('GET', '/api/auth/me', { cookie });
        assert.equal(r.status, 200);
        assert.equal(r.data.user.email, EMAIL);
    });

    await t.test('login: wrong password and unknown email give the same message', async () => {
        const a = await call('POST', '/api/auth/login', { body: { email: EMAIL, password: 'WrongPass123' } });
        const b = await call('POST', '/api/auth/login', { body: { email: 'nobody' + stamp + '@' + DOMAIN, password: PW1 } });
        assert.equal(a.status, 401);
        assert.equal(b.status, 401);
        assert.equal(a.data.message, b.data.message);
    });

    await t.test('login: correct password works', async () => {
        const r = await call('POST', '/api/auth/login', { body: { email: EMAIL, password: PW1, remember: true } });
        assert.equal(r.status, 200);
        assert.ok(r.cookie);
        cookie = r.cookie;
    });

    await t.test('profile: update the name, validate the fields', async () => {
        const bad = await call('PUT', '/api/auth/profile', { cookie, body: { name: '', email: EMAIL, universityId: 'T1' } });
        assert.equal(bad.status, 400);
        const ok = await call('PUT', '/api/auth/profile', {
            cookie,
            body: { name: 'Renamed User', email: EMAIL, department: 'Math', universityId: 'T' + stamp },
        });
        assert.equal(ok.status, 200);
        assert.equal(ok.data.user.name, 'Renamed User');
        assert.equal(ok.data.user.department, 'Math');
    });

    await t.test('preferences: saved and returned by /me (unknown language becomes "en")', async () => {
        const payload = {
            language: 'ar',
            theme: 'dark',
            notifications: { email: false, deadlines: true, alerts: true, weekly: false },
        };
        const r = await call('PUT', '/api/auth/preferences', { cookie, body: payload });
        assert.equal(r.status, 200);
        assert.ok(r.data.preferences, 'preferences object expected in PUT response');
        assert.equal(r.data.preferences.language, 'ar');

        const me = await call('GET', '/api/auth/me', { cookie });
        assert.equal(me.status, 200);
        const prefs = me.data?.user?.preferences ?? me.data?.preferences;
        assert.ok(prefs, `preferences missing from /me response: ${JSON.stringify(me.data)}`);
        assert.equal(prefs.theme, 'dark');
        assert.equal(prefs.notifications?.email, false);

        const odd = await call('PUT', '/api/auth/preferences', { cookie, body: { language: 'fr' } });
        assert.equal(odd.status, 200);
        assert.equal(odd.data.preferences.language, 'en');
    });

    await t.test('password change: validation, then success, then old password stops working', async () => {
        const authPath = '/api/auth/password';
        const wrong = await call('PUT', authPath, { cookie, body: { currentPassword: 'Nope123456', newPassword: PW2 } });
        assert.equal(wrong.status, 400);
        const weak = await call('PUT', authPath, { cookie, body: { currentPassword: PW1, newPassword: 'weak' } });
        assert.equal(weak.status, 400);
        const same = await call('PUT', authPath, { cookie, body: { currentPassword: PW1, newPassword: PW1 } });
        assert.equal(same.status, 400);

        const ok = await call('PUT', authPath, { cookie, body: { currentPassword: PW1, newPassword: PW2 } });
        assert.equal(ok.status, 200);
        assert.ok(ok.cookie, 'a fresh session cookie is expected');
        cookie = ok.cookie;
        password = PW2;

        const old = await call('POST', '/api/auth/login', { body: { email: EMAIL, password: PW1 } });
        assert.equal(old.status, 401);
        const fresh = await call('POST', '/api/auth/login', { body: { email: EMAIL, password: PW2 } });
        assert.equal(fresh.status, 200);
    });

    await t.test('forgot / reset / verify-email', async () => {
        const f1 = await call('POST', '/api/auth/forgot', { body: { email: EMAIL } });
        const f2 = await call('POST', '/api/auth/forgot', { body: { email: 'nobody' + stamp + '@example.com' } });
        const f3 = await call('POST', '/api/auth/forgot', { body: { email: 'not-an-email' } });
        [f1, f2, f3].forEach((r) => {
            assert.equal(r.status, 200);
            assert.equal(r.data.ok, true);
        });

        assert.equal((await call('POST', '/api/auth/reset', { body: { token: 'bad', password: PW2 } })).status, 400);
        assert.equal((await call('POST', '/api/auth/reset', { body: { token: 'bad', password: 'weak' } })).status, 400);

        assert.equal((await call('GET', '/api/auth/verify-email?token=bad')).status, 400);
        assert.equal((await call('POST', '/api/auth/verify-email', { body: { token: 'bad' } })).status, 400);
        assert.equal((await call('POST', '/api/auth/resend-verification')).status, 401);
    });

    await t.test('logout cancels the token, even if someone kept the cookie', async () => {
        const l = await call('POST', '/api/auth/login', { body: { email: EMAIL, password } });
        const old = l.cookie;
        assert.equal((await call('GET', '/api/auth/me', { cookie: old })).status, 200);
        assert.equal((await call('POST', '/api/auth/logout', { cookie: old })).status, 200);
        assert.equal((await call('GET', '/api/auth/me', { cookie: old })).status, 401);
    });

    await t.test('delete account: needs the password, then the account is gone', async () => {
        const l = await call('POST', '/api/auth/login', { body: { email: EMAIL, password } });
        assert.equal((await call('DELETE', '/api/auth/account', { cookie: l.cookie, body: {} })).status, 400);
        assert.equal((await call('DELETE', '/api/auth/account', { cookie: l.cookie, body: { password: 'Wrong123456' } })).status, 400);
        assert.equal((await call('DELETE', '/api/auth/account', { cookie: l.cookie, body: { password } })).status, 200);
        assert.equal((await call('POST', '/api/auth/login', { body: { email: EMAIL, password } })).status, 401);
    });
});
