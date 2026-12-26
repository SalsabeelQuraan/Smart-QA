// Smart QA - server/test/api/planner.api.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { call, needServer, login } = require('../helpers');

const iso = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const BASE = '/api/student/planner';

test('Study planner API', async (t) => {
    if (!(await needServer(t))) return;
    const student = await login('student@smartqa.test');
    let id = null;

    t.after(async () => {
        if (id) {
            try {
                await call('DELETE', BASE + '/tasks/' + id, { cookie: student });
            } catch (_) {
                // ignore cleanup errors
            }
        }
    });

    await t.test('creating a task: validation', async () => {
        const good = { title: 'Auto test task', course: 'CS301', date: iso(1), hours: 2, type: 'study' };
        const send = (patch) => call('POST', BASE + '/tasks', { cookie: student, body: Object.assign({}, good, patch) });
        assert.equal((await send({ title: '  ' })).status, 400);
        assert.equal((await send({ hours: 0 })).status, 400);
        assert.equal((await send({ hours: 13 })).status, 400);
        assert.equal((await send({ date: 'not-a-date' })).status, 400);
    });

    await t.test('create -> appears in GET /planner', async () => {
        const expectedDate = iso(1);
        const r = await call('POST', BASE + '/tasks', {
            cookie: student,
            body: { title: 'Auto test task', course: 'CS301', date: expectedDate, hours: 2, type: 'weird-type' },
        });
        assert.equal(r.status, 201);
        assert.equal(r.data.task.type, 'study');
        assert.equal(r.data.task.hours, 2);
        assert.equal(r.data.task.done, false);
        assert.equal(r.data.task.date, expectedDate);
        id = r.data.task.id;

        const res = await call('GET', BASE, { cookie: student });
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.data?.tasks));
        assert.ok(res.data.tasks.some((x) => x.id === id));
    });

    await t.test('mark as done, then update all fields', async () => {
        const done = await call('PUT', BASE + '/tasks/' + id, { cookie: student, body: { done: true } });
        assert.equal(done.status, 200);
        assert.equal(done.data.task.done, true);

        const full = await call('PUT', BASE + '/tasks/' + id, {
            cookie: student,
            body: { title: 'Renamed task', course: 'CS350', date: iso(2), hours: 3, type: 'exam' },
        });
        assert.equal(full.status, 200);
        assert.equal(full.data.task.title, 'Renamed task');
        assert.equal(full.data.task.type, 'exam');
        assert.equal(full.data.task.done, true);
    });

    await t.test('bad ids: 400 for text, 404 for unknown', async () => {
        assert.equal((await call('PUT', BASE + '/tasks/abc', { cookie: student, body: { done: true } })).status, 400);
        assert.equal((await call('DELETE', BASE + '/tasks/abc', { cookie: student })).status, 400);
        assert.equal((await call('PUT', BASE + '/tasks/999999999', { cookie: student, body: { done: true } })).status, 404);
        assert.equal((await call('DELETE', BASE + '/tasks/999999999', { cookie: student })).status, 404);
    });

    await t.test('saving a finished focus session works', async () => {
        assert.equal((await call('POST', BASE + '/focus', { cookie: student, body: { minutes: 0 } })).status, 400);
        const r = await call('POST', BASE + '/focus', { cookie: student, body: { minutes: 25 } });
        assert.equal(r.status, 201, 'status ' + r.status + ' - is the focus_sessions.task_id column created?');
    });

    await t.test('delete', async () => {
        assert.equal((await call('DELETE', BASE + '/tasks/' + id, { cookie: student })).status, 200);
        assert.equal((await call('DELETE', BASE + '/tasks/' + id, { cookie: student })).status, 404);
        id = null;
    });
});
