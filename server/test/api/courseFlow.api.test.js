// Smart QA - server/test/api/courseFlow.api.test.js
// One whole course life: professor creates -> student joins -> grades, attendance, exam -> clean up.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { call, needServer, login } = require('../helpers');

const iso = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const CODE = 'T' + crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
const TERM = 'Test Term';
const P = '/api/professor';
const S = '/api/student';

function examCsv() {
    const rows = ['id,Q1,Q2', 'max,1,1'];
    for (let i = 0; i < 8; i++) rows.push('s' + i + ',' + (i % 2) + ',' + (i < 4 ? 1 : 0));
    return rows.join('\n');
}

test('Course life cycle', async (t) => {
    if (!(await needServer(t))) return;
    const prof = await login('prof@smartqa.test');
    const student = await login('student@smartqa.test');

    let courseId = null;
    let joinCode = null;
    let assessmentId = null;
    let enrollmentId = null;
    let studentUserId = null;
    let examId = null;

    t.after(async () => {
        if (courseId) {
            await call('DELETE', P + '/courses/' + courseId, { cookie: prof }).catch(() => {});
        }
        if (process.env.DATABASE_URL) {
            try {
                const pool = require('../../db');
                await pool.query('DELETE FROM enrollments WHERE term = $1 AND code = $2', [TERM, CODE]);
                await pool.query('DELETE FROM courses WHERE term = $1 AND code = $2', [TERM, CODE]);
            } catch {
                // Ignore cleanup errors if DB pool is closed or unavailable
            }
        }
    });

    await t.test('create a course: validation and duplicates', async () => {
        const send = (patch) =>
            call('POST', P + '/courses', {
                cookie: prof,
                body: Object.assign({ code: CODE, name: 'Auto Test Course', term: TERM, termStart: iso(0) }, patch),
            });
        assert.equal((await send({ code: '' })).status, 400);
        assert.equal((await send({ name: '' })).status, 400);
        assert.equal((await send({ termStart: 'abc' })).status, 400);

        const ok = await send({});
        assert.equal(ok.status, 201);
        courseId = ok.data.course.id;
        joinCode = ok.data.course.joinCode;
        assert.match(joinCode, /^[0-9A-Z]{8}$/);

        const dup = await send({});
        assert.equal(dup.status, 409);
    });

    await t.test('set the CLOs', async () => {
        assert.equal((await call('PUT', P + '/courses/' + courseId + '/clos', { cookie: prof, body: { clos: [] } })).status, 400);
        const r = await call('PUT', P + '/courses/' + courseId + '/clos', {
            cookie: prof,
            body: {
                clos: [
                    { code: 'clo1', text: 'Explain core ideas' },
                    { code: 'CLO2', text: 'Apply them' },
                ],
            },
        });
        assert.equal(r.status, 200);
    });

    await t.test('add an assessment: validation', async () => {
        const send = (patch) =>
            call('POST', P + '/courses/' + courseId + '/assessments', {
                cookie: prof,
                body: Object.assign({ title: 'Quiz 1', type: 'quiz', dueAt: iso(14), weight: 20, clos: ['CLO1'] }, patch),
            });
        assert.equal((await send({ title: '' })).status, 400);
        assert.equal((await send({ type: 'party' })).status, 400);
        assert.equal((await send({ weight: 0 })).status, 400);
        assert.equal((await send({ clos: ['CLO9'] })).status, 400);
        assert.equal((await send({ dueAt: iso(200) })).status, 400);
        assert.equal((await send({ dueAt: iso(-7) })).status, 400);

        const ok = await send({});
        assert.equal(ok.status, 201);
        assessmentId = ok.data.assessment.id;

        const tooMuch = await send({ title: 'Big exam', weight: 90 });
        assert.equal(tooMuch.status, 400);
        assert.match(tooMuch.data.message, /exceed 100/);
    });

    await t.test('early-warning preview answers without saving', async () => {
        const r = await call('POST', P + '/courses/' + courseId + '/assessments/preview', {
            cookie: prof,
            body: { title: 'Quiz 2', type: 'quiz', dueAt: iso(15), weight: 10, clos: ['CLO2'] },
        });
        assert.equal(r.status, 200);
        ['warnings', 'before', 'after', 'risk', 'suggestion'].forEach((k) => assert.ok(k in r.data, k));
        const listRes = await call('GET', P + '/courses/' + courseId + '/assessments', { cookie: prof });
        assert.equal(listRes.status, 200);
        assert.equal(listRes.data.assessments.length, 1);
    });

    await t.test('student joins with the code (wrong code, empty code, double join)', async () => {
        assert.equal((await call('POST', S + '/enroll', { cookie: student, body: { joinCode: '' } })).status, 400);
        assert.equal((await call('POST', S + '/enroll', { cookie: student, body: { joinCode: 'ZZZZZZZZ' } })).status, 404);
        assert.equal((await call('POST', S + '/enroll', { cookie: student, body: { joinCode: joinCode.toLowerCase() } })).status, 201);
        assert.equal((await call('POST', S + '/enroll', { cookie: student, body: { joinCode: joinCode } })).status, 409);
    });

    await t.test('the student sees the course and the assessment as a deadline', async () => {
        const res = await call('GET', S + '/courses?term=' + encodeURIComponent(TERM), { cookie: student });
        assert.equal(res.status, 200);
        const d = res.data;
        const c = d.courses.find((x) => x.code === CODE);
        assert.ok(c, 'course not found for the student');
        enrollmentId = c.id;
        assert.ok(d.deadlines.some((x) => x.course === CODE && x.title === 'Quiz 1'));
        assert.equal(c.componentsEditable, false);

        const edit = await call('PUT', S + '/courses/' + enrollmentId + '/components', {
            cookie: student,
            body: { components: [{ name: 'Extra', weight: 10, score: null }] },
        });
        assert.equal(edit.status, 409);
    });

    await t.test('the professor enters a grade and the student sees it', async () => {
        const gRes = await call('GET', P + '/courses/' + courseId + '/grades', { cookie: prof });
        assert.equal(gRes.status, 200);
        const g = gRes.data;
        assert.equal(g.assessments.length, 1);
        const me = g.students.find((s) => s.universityId === '20231001') || g.students[0];
        assert.ok(me, 'the seed student is not enrolled');
        studentUserId = me.userId;

        const url = P + '/courses/' + courseId + '/assessments/' + assessmentId + '/grades';
        assert.equal((await call('PUT', url, { cookie: prof, body: { scores: [{ studentId: studentUserId, score: 150 }] } })).status, 400);
        assert.equal((await call('PUT', url, { cookie: prof, body: { scores: [] } })).status, 400);
        const ok = await call('PUT', url, { cookie: prof, body: { scores: [{ studentId: studentUserId, score: 85 }] } });
        assert.equal(ok.status, 200);
        assert.equal(ok.data.updated, 1);

        const backRes = await call('GET', P + '/courses/' + courseId + '/grades', { cookie: prof });
        assert.equal(backRes.status, 200);
        assert.ok(backRes.data.scores.some((s) => s.studentId === studentUserId && s.score === 85));

        const sgRes = await call('GET', S + '/grades?term=' + encodeURIComponent(TERM), { cookie: student });
        assert.equal(sgRes.status, 200);
        const course = sgRes.data.courses.find((x) => x.code === CODE);
        const comp = course.components.find((x) => x.name === 'Quiz 1');
        assert.equal(comp.score, 85);
        assert.equal(comp.weight, 20);
    });

    await t.test('attendance is saved and summarized', async () => {
        const url = P + '/courses/' + courseId + '/attendance';
        assert.equal((await call('PUT', url, { cookie: prof, body: { date: 'bad', records: [] } })).status, 400);
        const ok = await call('PUT', url, { cookie: prof, body: { date: iso(0), records: [{ studentId: studentUserId, present: true }] } });
        assert.equal(ok.status, 200);

        const dayRes = await call('GET', url + '?date=' + iso(0), { cookie: prof });
        assert.equal(dayRes.status, 200);
        assert.equal(dayRes.data.sessions, 1);
        assert.equal(dayRes.data.students[0].present, true);

        const sumRes = await call('GET', url + '/summary', { cookie: prof });
        assert.equal(sumRes.status, 200);
        assert.equal(sumRes.data.totalSessions, 1);
        assert.equal(sumRes.data.students[0].rate, 100);
    });

    await t.test('announcement reaches the student', async () => {
        const url = P + '/courses/' + courseId + '/announcements';
        assert.equal((await call('POST', url, { cookie: prof, body: { title: '', text: 'x' } })).status, 400);
        const ok = await call('POST', url, { cookie: prof, body: { title: 'Hello class', text: 'Auto test' } });
        assert.equal(ok.status, 201);
        assert.equal(ok.data.sent, 1);

        const dRes = await call('GET', S + '/courses?term=' + encodeURIComponent(TERM), { cookie: student });
        assert.equal(dRes.status, 200);
        assert.ok(dRes.data.announcements.some((a) => a.title === 'Hello class'));
    });

    await t.test('import an exam from CSV, analyze it again, delete it', async () => {
        const url = P + '/courses/' + courseId + '/exams';
        const bad = await call('POST', url, { cookie: prof, body: { title: 'Bad', kind: 'Midterm', date: iso(0), csv: 'id,Q1\nmax,1' } });
        assert.equal(bad.status, 400);
        const noDate = await call('POST', url, { cookie: prof, body: { title: 'x', kind: 'Quiz', date: '', csv: examCsv() } });
        assert.equal(noDate.status, 400);

        const ok = await call('POST', url, {
            cookie: prof,
            body: { title: 'Auto Midterm', kind: 'Midterm', date: iso(0), duration: 60, csv: examCsv() },
        });
        assert.equal(ok.status, 201);
        examId = ok.data.id;

        const listRes = await call('GET', P + '/exams?course=' + courseId, { cookie: prof });
        assert.equal(listRes.status, 200);
        const exam = listRes.data.exams.find((e) => String(e.id) === String(examId));
        assert.equal(exam.title, 'Auto Midterm');
        assert.equal(exam.students, 8);
        assert.equal(exam.questions.length, 2);

        const again = await call('POST', P + '/exams/' + examId + '/analyze', { cookie: prof, body: {} });
        assert.equal(again.status, 200);
        assert.equal(again.data.exam.questions.length, 2);

        assert.equal((await call('DELETE', P + '/exams/' + examId, { cookie: prof })).status, 200);
        assert.equal((await call('DELETE', P + '/exams/' + examId, { cookie: prof })).status, 404);
    });

    await t.test('edit the assessment, then delete it', async () => {
        const url = P + '/courses/' + courseId + '/assessments/' + assessmentId;
        const edit = await call('PUT', url, {
            cookie: prof,
            body: { title: 'Quiz 1 (edited)', type: 'quiz', dueAt: iso(14), weight: 25, clos: ['CLO1'] },
        });
        assert.equal(edit.status, 200);
        const listRes = await call('GET', P + '/courses/' + courseId + '/assessments', { cookie: prof });
        assert.equal(listRes.status, 200);
        assert.equal(listRes.data.assessments[0].title, 'Quiz 1 (edited)');
        assert.equal(Number(listRes.data.assessments[0].weight), 25);

        assert.equal((await call('DELETE', url, { cookie: prof })).status, 200);
        assert.equal((await call('DELETE', url, { cookie: prof })).status, 404);
    });

    await t.test('the student leaves, the professor deletes the course', async () => {
        assert.equal((await call('DELETE', S + '/enroll/' + enrollmentId, { cookie: student })).status, 200);
        const gRes = await call('GET', P + '/courses/' + courseId + '/grades', { cookie: prof });
        assert.equal(gRes.status, 200);
        assert.equal(gRes.data.students.length, 0);

        assert.equal((await call('DELETE', P + '/courses/' + courseId, { cookie: prof })).status, 200);
        assert.equal((await call('GET', P + '/courses/' + courseId + '/grades', { cookie: prof })).status, 404);
        courseId = null;
    });
});
