// Smart QA - server/test/api/access.api.test.js
// Who may open which route, and the basic shape of the answers (uses the seed accounts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { call, needServer, login } = require('../helpers');
const { CATALOG } = require('../../services/badges');

const STUDENT_GET = ['dashboard', 'courses', 'exams', 'grades', 'achievements', 'resources', 'planner'].map((p) => '/api/student/' + p);
const PROF_GET = ['dashboard', 'documents', 'exams', 'lectures', 'recommendations', 'reports', 'risk'].map((p) => '/api/professor/' + p);

test('Access control', async (t) => {
    if (!(await needServer(t))) return;
    const student = await login('student@smartqa.test');
    const prof = await login('prof@smartqa.test');

    for (const p of STUDENT_GET) {
        await t.test(p + ': guest 401, student 200, professor 403', async () => {
            assert.equal((await call('GET', p)).status, 401);
            assert.equal((await call('GET', p, { cookie: student })).status, 200);
            assert.equal((await call('GET', p, { cookie: prof })).status, 403);
        });
    }
    for (const p of PROF_GET) {
        await t.test(p + ': guest 401, professor 200, student 403', async () => {
            assert.equal((await call('GET', p)).status, 401);
            assert.equal((await call('GET', p, { cookie: prof })).status, 200);
            assert.equal((await call('GET', p, { cookie: student })).status, 403);
        });
    }

    await t.test('bad ids give 400, missing things give 404', async () => {
        assert.equal((await call('GET', '/api/professor/courses/abc/grades', { cookie: prof })).status, 400);
        assert.equal((await call('GET', '/api/professor/courses/999999999/grades', { cookie: prof })).status, 404);
        assert.equal((await call('POST', '/api/student/resources/abc/view', { cookie: student, body: {} })).status, 400);
        assert.equal((await call('POST', '/api/student/resources/999999999/view', { cookie: student, body: {} })).status, 404);
        assert.equal((await call('POST', '/api/professor/recommendations/1/explode', { cookie: prof, body: {} })).status, 404);
    });

    await t.test('student dashboard has the expected fields', async () => {
        const res = await call('GET', '/api/student/dashboard', { cookie: student });
        assert.equal(res.status, 200);
        const d = res.data || {};
        assert.ok(Array.isArray(d.courses));
        assert.ok(Array.isArray(d.deadlines));
        assert.ok(Array.isArray(d.trend));
        assert.equal(typeof d.week, 'number');
    });

    await t.test('achievements: every catalog badge exists and the leaderboard contains "You"', async () => {
        const res = await call('GET', '/api/student/achievements', { cookie: student });
        assert.equal(res.status, 200);
        const d = res.data || {};
        assert.equal(d.badges.length, CATALOG.length);
        assert.equal(d.streak.length, 16);
        d.streak.forEach((w) => assert.equal(w.length, 7));
        assert.ok(d.leaderboard.some((l) => l.you === true));
    });

    await t.test('student community: auth checks, enrolled course works, unknown course is 404', async () => {
        assert.equal((await call('GET', '/api/student/community?course=CS301')).status, 401);
        assert.equal((await call('GET', '/api/student/community?course=CS301', { cookie: prof })).status, 403);
        const ok = await call('GET', '/api/student/community?course=CS301', { cookie: student });
        assert.equal(ok.status, 200);
        assert.ok(Array.isArray(ok.data.posts));
        assert.equal((await call('GET', '/api/student/community?course=NOPE999', { cookie: student })).status, 404);
    });

    await t.test('professor lists have the expected fields', async () => {
        const docsRes = await call('GET', '/api/professor/documents?limit=1', { cookie: prof });
        assert.equal(docsRes.status, 200);
        const docs = docsRes.data || {};
        assert.ok(docs.documents.length <= 1);
        assert.equal(typeof docs.total, 'number');

        const repRes = await call('GET', '/api/professor/reports', { cookie: prof });
        assert.equal(repRes.status, 200);
        const rep = repRes.data || {};
        ['reports', 'scheduled', 'readiness', 'courses', 'terms'].forEach((k) => assert.ok(k in rep, k));

        const recRes = await call('GET', '/api/professor/recommendations', { cookie: prof });
        assert.equal(recRes.status, 200);
        const rec = recRes.data || {};
        assert.ok(Array.isArray(rec.recommendations));
        ['peakWorkload', 'overloadWeeks', 'cloCoverage', 'atRisk'].forEach((k) => assert.equal(typeof rec.baseline[k], 'number', k));

        const riskRes = await call('GET', '/api/professor/risk', { cookie: prof });
        assert.equal(riskRes.status, 200);
        const risk = riskRes.data || {};
        assert.ok(Array.isArray(risk.students));
        assert.equal(risk.weeklyWorkload.length, 16);
    });

    await t.test('a bad request body is a clean 400, not a 500', async () => {
        assert.equal((await call('POST', '/api/professor/reports', { cookie: prof, body: { type: 'nope', format: 'pdf' } })).status, 400);
        assert.equal((await call('POST', '/api/professor/risk/notify', { cookie: prof, body: { studentIds: [] } })).status, 400);
        assert.equal((await call('POST', '/api/student/enroll', { cookie: student, body: {} })).status, 400);
    });
});
