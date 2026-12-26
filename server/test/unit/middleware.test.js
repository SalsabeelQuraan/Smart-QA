// Smart QA - server/test/unit/middleware.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const config = require('../../config');
const {
    signToken,
    readToken,
    setAuthCookie,
    clearAuthCookie,
    requireRole,
    requireVerifiedEmail,
    JWT_SECRET,
} = require('../../middleware/auth');

function fakeRes() {
    return {
        code: null,
        body: null,
        cookies: [],
        cleared: [],
        status(c) {
            this.code = c;
            return this;
        },
        json(b) {
            this.body = b;
            return this;
        },
        cookie(name, value, opts) {
            this.cookies.push({ name, value, opts });
        },
        clearCookie(name, opts) {
            this.cleared.push({ name, opts });
        },
    };
}

test('signToken creates a verifiable HS256 token', () => {
    const token = signToken({ id: 7, role: 'student' }, false);
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    assert.equal(payload.id, 7);
    assert.equal(payload.role, 'student');
    assert.equal(typeof payload.jti, 'string');
    assert.equal(jwt.decode(token, { complete: true }).header.alg, 'HS256');
    assert.throws(() => jwt.verify(token, 'another-secret'));
});

test('"remember me" tokens live 30 days, normal ones 1 day', () => {
    const life = (remember) => {
        const p = jwt.decode(signToken({ id: 1, role: 'student' }, remember));
        return p.exp - p.iat;
    };
    assert.equal(life(false), 24 * 3600);
    assert.equal(life(true), 30 * 24 * 3600);
});

test('every token has its own jti (needed to revoke one token)', () => {
    const a = jwt.decode(signToken({ id: 1, role: 'student' }, false)).jti;
    const b = jwt.decode(signToken({ id: 1, role: 'student' }, false)).jti;
    assert.notEqual(a, b);
});

test('readToken reads the cookie, even with other cookies around it', () => {
    assert.equal(readToken({ headers: { cookie: 'theme=dark; qa_session=abc.def; x=1' } }), 'abc.def');
});

test('readToken falls back to the Bearer header, and the cookie wins when both exist', () => {
    assert.equal(readToken({ headers: { authorization: 'Bearer xyz ' } }), 'xyz');
    assert.equal(readToken({ headers: { cookie: 'qa_session=fromCookie', authorization: 'Bearer fromHeader' } }), 'fromCookie');
});

test('readToken returns null when there is nothing (or a broken cookie)', () => {
    assert.equal(readToken({ headers: {} }), null);
    assert.equal(readToken({ headers: { cookie: 'qa_session=%E0%A4%A' } }), null);
    assert.equal(readToken({ headers: { authorization: 'Basic abc' } }), null);
});

test('readToken decodes URL-encoded cookie values', () => {
    assert.equal(readToken({ headers: { cookie: 'qa_session=a%20b' } }), 'a b');
});

test('setAuthCookie: httpOnly + sameSite, and maxAge only for "remember me"', () => {
    const a = fakeRes();
    setAuthCookie(a, 'tok', false);
    assert.equal(a.cookies[0].name, 'qa_session');
    assert.equal(a.cookies[0].value, 'tok');
    assert.equal(a.cookies[0].opts.httpOnly, true);
    assert.equal(a.cookies[0].opts.sameSite, 'lax');
    assert.equal(a.cookies[0].opts.path, '/');
    assert.equal(a.cookies[0].opts.secure, config.isProd);
    assert.equal(a.cookies[0].opts.maxAge, undefined);

    const b = fakeRes();
    setAuthCookie(b, 'tok', true);
    assert.equal(b.cookies[0].opts.maxAge, 30 * 24 * 3600 * 1000);
});

test('clearAuthCookie clears the session cookie', () => {
    const res = fakeRes();
    clearAuthCookie(res);
    assert.equal(res.cleared[0].name, 'qa_session');
    assert.ok(res.cleared[0].opts);
});

test('requireRole: 401 without a user, 403 for the wrong role, next() for the right one', () => {
    const guard = requireRole('professor');
    let called = 0;

    const r1 = fakeRes();
    guard({}, r1, () => called++);
    assert.equal(r1.code, 401);
    assert.ok(r1.body && typeof r1.body.message === 'string');

    const r2 = fakeRes();
    guard({ user: { role: 'student' } }, r2, () => called++);
    assert.equal(r2.code, 403);
    assert.ok(r2.body && typeof r2.body.message === 'string');

    const r3 = fakeRes();
    guard({ user: { role: 'professor' } }, r3, () => called++);
    assert.equal(called, 1);
});

test('requireRole accepts several roles', () => {
    let called = 0;
    requireRole('student', 'professor')({ user: { role: 'student' } }, fakeRes(), () => called++);
    assert.equal(called, 1);
});

test('requireVerifiedEmail blocks unverified users', () => {
    let called = 0;
    const r1 = fakeRes();
    requireVerifiedEmail({ user: { email_verified_at: null } }, r1, () => called++);
    assert.equal(r1.code, 403);
    assert.ok(r1.body && typeof r1.body.message === 'string');

    requireVerifiedEmail({ user: { email_verified_at: new Date() } }, fakeRes(), () => called++);
    assert.equal(called, 1);

    const r2 = fakeRes();
    requireVerifiedEmail({}, r2, () => called++);
    assert.equal(r2.code, 401);
    assert.ok(r2.body && typeof r2.body.message === 'string');
});
