// Smart QA - server/test/api/app.api.test.js
// General behaviour of the server (needs a running server).
const test = require('node:test');
const assert = require('node:assert/strict');
const { call, needServer } = require('../helpers');

test('Server basics', async (t) => {
    if (!(await needServer(t))) return;

    await t.test('GET /api/health -> { ok: true }', async () => {
        const r = await call('GET', '/api/health');
        assert.equal(r.status, 200);
        assert.ok(r.data && typeof r.data === 'object');
        assert.equal(r.data.ok, true);
    });

    await t.test('unknown /api route -> JSON 404', async () => {
        const r = await call('GET', '/api/does-not-exist');
        assert.equal(r.status, 404);
        assert.ok(r.data && typeof r.data === 'object');
        assert.equal(r.data.message, 'Not found.');
    });

    await t.test('broken JSON body -> 400 with a clear message', async () => {
        const r = await call('POST', '/api/auth/login', { body: '{bad json' });
        assert.equal(r.status, 400);
        assert.ok(r.data && typeof r.data === 'object');
        assert.equal(r.data.message, 'Invalid JSON body.');
    });

    await t.test('a body larger than 10 MB -> 413', async () => {
        const big = '{"a":"' + 'x'.repeat(10 * 1024 * 1024 + 10) + '"}';
        const r = await call('POST', '/api/auth/login', { body: big });
        assert.equal(r.status, 413);
    });

    await t.test('static pages are served and unknown pages fall back to the home page with 404', async () => {
        const page = await call('GET', '/login.html');
        assert.equal(page.status, 200);
        assert.match(page.headers.get('content-type') || '', /text\/html/);
        assert.ok((page.text || '').includes('Smart QA'));

        const missing = await call('GET', '/no-such-page');
        assert.equal(missing.status, 404);
        assert.match(missing.headers.get('content-type') || '', /text\/html/);
    });

    await t.test('the server does not announce that it is Express', async () => {
        const r = await call('GET', '/api/health');
        assert.equal(r.headers.get('x-powered-by'), null);
        assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    });

    await t.test('a Content-Security-Policy header is sent', async () => {
        const r = await call('GET', '/login.html');
        const csp = r.headers.get('content-security-policy') || r.headers.get('content-security-policy-report-only');
        assert.ok(csp, 'no CSP header');
        assert.match(csp, /default-src 'self'/);
        assert.match(csp, /object-src 'none'/);
        assert.match(csp, /frame-ancestors 'none'/);
    });

    await t.test('CSP allows style="..." attributes (needed for the progress bars)', async () => {
        const r = await call('GET', '/login.html');
        const csp = r.headers.get('content-security-policy') || r.headers.get('content-security-policy-report-only') || '';
        assert.match(csp, /style-src-attr[^;]*'unsafe-inline'/, 'add styleSrcAttr: ["\'unsafe-inline\'"] to helmet in app.js');
    });
});
