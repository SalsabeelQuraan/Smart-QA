// Smart QA - server/test/frontend/apiClient.test.js
// Runs public/js/api.js inside a fake browser and tests window.api.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'public', 'js', 'api.js'), 'utf8');

function makeStorage() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
    };
}

// opts: pathname, hostname, search, status, text, failFetch
function loadApi(opts) {
    opts = opts || {};
    const local = makeStorage();
    const session = makeStorage();
    const calls = [];
    const win = {
        location: { pathname: opts.pathname || '/', hostname: opts.hostname || 'localhost', search: opts.search || '', href: '' },
    };
    const status = opts.status || 200;
    const fetchStub = async (url, init) => {
        calls.push({ url: url, init: init });
        if (opts.failFetch) throw new Error('boom');
        return { status: status, ok: status >= 200 && status < 300, headers: { get: () => null }, text: async () => opts.text || '{}' };
    };
    const sandbox = {
        window: win,
        localStorage: local,
        sessionStorage: session,
        URLSearchParams: URLSearchParams,
        fetch: fetchStub,
        document: {},
        setTimeout: setTimeout,
        clearTimeout: clearTimeout,
        AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
    };
    vm.runInNewContext(SRC, sandbox, { filename: 'api.js' });
    return { api: win.api, win: win, local: local, session: session, calls: calls };
}

// ---------- csvCell ----------
test('csvCell quotes values and doubles inner quotes', () => {
    const { api } = loadApi();
    assert.equal(api.csvCell('hello'), '"hello"');
    assert.equal(api.csvCell('a"b'), '"a""b"');
    assert.equal(api.csvCell(null), '""');
    assert.equal(api.csvCell(5), '"5"');
});

test('csvCell blocks spreadsheet formula injection', () => {
    const { api } = loadApi();
    assert.equal(api.csvCell('=SUM(1)'), '"\'=SUM(1)"');
    assert.equal(api.csvCell('+cmd'), '"\'+cmd"');
    assert.equal(api.csvCell('@x'), '"\'@x"');
    assert.equal(api.csvCell(-5), '"-5"'); // a real number is fine
});

// ---------- session ----------
test('setSession / getUser / updateUser / clearSession', () => {
    const { api } = loadApi();
    api.setSession({ token: 'abc', user: { id: 1, role: 'student' } });
    assert.equal(api.getToken(), 'abc');
    assert.equal(api.getUser().role, 'student');
    assert.equal(api.isAuthed(), true);

    api.updateUser({ name: 'N' });
    assert.equal(api.getUser().name, 'N');
    assert.equal(api.getUser().role, 'student');

    api.clearSession();
    assert.equal(api.getUser(), null);
    assert.equal(api.isAuthed(), false);
});

test('setSession(remember=false) uses sessionStorage only', () => {
    const { api, local, session } = loadApi();
    api.setSession({ user: { id: 1 } }, false);
    assert.equal(local.getItem('qa-user'), null);
    assert.notEqual(session.getItem('qa-user'), null);
    assert.equal(api.getUser().id, 1);
});

// ---------- urls and guard ----------
test('loginUrl and dashboardUrl depend on the folder', () => {
    const root = loadApi({ pathname: '/index.html' }).api;
    assert.equal(root.loginUrl(), 'login.html');
    assert.equal(root.dashboardUrl('professor'), 'professor/dashboard.html');
    assert.equal(root.dashboardUrl('unknown'), 'student/dashboard.html');

    const inFolder = loadApi({ pathname: '/student/dashboard.html' }).api;
    assert.equal(inFolder.loginUrl(), '../login.html');
    assert.equal(inFolder.dashboardUrl('professor'), '../professor/dashboard.html');
});

test('guard sends visitors to login and wrong roles to their own dashboard', () => {
    const a = loadApi({ pathname: '/student/dashboard.html' });
    assert.equal(a.api.guard('student'), false);
    assert.equal(a.win.location.href, '../login.html');

    const b = loadApi({ pathname: '/student/dashboard.html' });
    b.api.setSession({ user: { id: 1, role: 'professor' } });
    assert.equal(b.api.guard('student'), false);
    assert.equal(b.win.location.href, '../professor/dashboard.html');

    const c = loadApi({ pathname: '/student/dashboard.html' });
    c.api.setSession({ user: { id: 1, role: 'student' } });
    assert.equal(c.api.guard('student'), true);
});

// ---------- demo mode ----------
test('demoEnabled works only on localhost', () => {
    const l = loadApi({ hostname: 'localhost', search: '?demo=1' });
    assert.equal(l.api.demoEnabled(), true);
    assert.equal(l.local.getItem('qa-demo'), '1');
    l.win.location.search = '?demo=0';
    assert.equal(l.api.demoEnabled(), false);

    const prod = loadApi({ hostname: 'smartqa.example.edu', search: '?demo=1' });
    assert.equal(prod.api.demoEnabled(), false);
});

// ---------- request ----------
test('get() builds the query string and skips empty / "all" values', async () => {
    const { api, calls } = loadApi({ text: '{"a":1}' });
    const data = await api.get('/api/x', { a: '1', b: '', c: null, d: 'all', e: 'two words' });
    assert.equal(calls[0].url, '/api/x?a=1&e=two%20words');
    assert.equal(data.a, 1);
});

test('post() sends JSON, and the Authorization header only when a token exists', async () => {
    const one = loadApi();
    await one.api.post('/api/x', { a: 1 });
    assert.equal(one.calls[0].init.method, 'POST');
    assert.equal(one.calls[0].init.body, '{"a":1}');
    assert.equal(one.calls[0].init.headers['Content-Type'], 'application/json');
    assert.equal(one.calls[0].init.headers.Authorization, undefined);

    const two = loadApi();
    two.api.setSession({ token: 'tok', user: { id: 1 } });
    await two.api.get('/api/x');
    assert.equal(two.calls[0].init.headers.Authorization, 'Bearer tok');
    await two.api.get('/api/x', null, { auth: false });
    assert.equal(two.calls[1].init.headers.Authorization, undefined);
});

test('a 401 clears the session and goes to the login page', async () => {
    const { api, win } = loadApi({ status: 401, text: '{"message":"no"}' });
    api.setSession({ user: { id: 1, role: 'student' } });
    const err = await api.get('/api/x').then(
        () => null,
        (e) => e,
    );
    assert.equal(err.message, 'unauthorized');
    assert.equal(err.status, 401);
    assert.equal(win.location.href, 'login.html');
    assert.equal(api.getUser(), null);
});

test('a server error keeps the server message and the status', async () => {
    const { api } = loadApi({ status: 400, text: '{"message":"Bad input"}' });
    const err = await api.post('/api/x', {}).then(
        () => null,
        (e) => e,
    );
    assert.equal(err.message, 'Bad input');
    assert.equal(err.status, 400);
});

test('a network failure becomes Error("network") with status 0', async () => {
    const { api } = loadApi({ failFetch: true });
    const err = await api.get('/api/x').then(
        () => null,
        (e) => e,
    );
    assert.equal(err.message, 'network');
    assert.equal(err.status, 0);
});
