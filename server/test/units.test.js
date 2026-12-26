// Smart QA - server/test/units.test.js. Safe to run more than once.
const test = require('node:test');
const assert = require('node:assert/strict');
const { longestRun, currentPct } = require('../services/badges');
const { sameOriginOnly } = require('../middleware/auth');

test('longestRun counts the longest run of consecutive days', () => {
    assert.equal(longestRun([]), 0);
    assert.equal(longestRun(['2026-01-01']), 1);
    assert.equal(longestRun(['2026-01-01', '2026-01-02', '2026-01-04', '2026-01-05', '2026-01-06']), 3);
    assert.equal(longestRun(['2026-01-02', '2026-01-01', '2026-01-02']), 2);
});

test('currentPct is a weighted average of graded components only', () => {
    assert.equal(currentPct([]), null);
    assert.equal(currentPct([{ weight: 50, score: null }]), null);
    assert.equal(currentPct([{ weight: 0, score: 80 }]), null);
    assert.equal(
        currentPct([
            { weight: 20, score: 100 },
            { weight: 30, score: 50 },
            { weight: 50, score: null },
        ]),
        70,
    );
});

function fakeRes() {
    return {
        code: null,
        body: null,
        status(c) {
            this.code = c;
            return this;
        },
        json(b) {
            this.body = b;
            return this;
        },
    };
}

test('sameOriginOnly blocks a POST that comes from another site', () => {
    let called = false;
    const res = fakeRes();
    const req = { method: 'POST', headers: { origin: 'http://evil.com' }, get: () => 'localhost:3000' };
    sameOriginOnly(req, res, () => {
        called = true;
    });
    assert.equal(res.code, 403);
    assert.equal(called, false);
});

test('sameOriginOnly lets same-site POST and GET through', () => {
    let calls = 0;
    sameOriginOnly({ method: 'POST', headers: { origin: 'http://localhost:3000' }, get: () => 'localhost:3000' }, fakeRes(), () => calls++);
    sameOriginOnly({ method: 'GET', headers: {}, get: () => 'localhost:3000' }, fakeRes(), () => calls++);
    assert.equal(calls, 2);
});
