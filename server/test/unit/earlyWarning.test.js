// Smart QA - server/test/unit/earlyWarning.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { previewAssessment } = require('../../services/earlyWarning');

const course = { term_start: '2026-09-01' };
const inputs = { level: 2, meanGrade: null, atRiskShare: null, passRate: null };

const exam = { id: 1, title: 'Midterm', type: 'exam', due_at: '2026-09-24', weight: 30 };
const assignment = { id: 2, title: 'Assignment 3', type: 'assignment', due_at: '2026-09-23', weight: 10 };
const quiz = { id: 0, title: 'Quiz 2', type: 'quiz', due_at: '2026-09-25', weight: 5 };

test('a small assessment in an empty course gives no warning', () => {
    const r = previewAssessment({ course, list: [], draft: quiz, cross: [], inputs });
    assert.deepEqual(r.warnings, []);
    assert.equal(r.suggestion, null);
    assert.equal(r.before.value, 0);
    assert.ok(r.after.value > r.before.value);
    assert.ok(Number.isFinite(r.risk.before));
    assert.ok(Number.isFinite(r.risk.after));
});

test('adding a quiz to an already heavy week warns and suggests a better date', () => {
    const r = previewAssessment({ course, list: [exam, assignment], draft: quiz, cross: [], inputs });
    const titles = r.warnings.map((w) => w.title).join(' | ');

    assert.match(titles, /Week 4 would be overloaded/);
    assert.match(titles, /Less than 48 hours/);
    assert.match(titles, /Academic Load Index becomes/);
    assert.ok(r.warnings.some((w) => w.severity === 'high'));

    assert.equal(r.before.band, 'high');
    assert.equal(r.after.band, 'critical');
    assert.ok(r.after.value > r.before.value);

    assert.ok(r.suggestion, 'a suggestion is expected');
    assert.ok(r.suggestion.ali < r.after.value);
    assert.match(r.suggestion.dueAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.suggestion.week >= 1 && r.suggestion.week <= 16);
});

test('assessments of other courses on the same days add a warning', () => {
    const one = previewAssessment({
        course,
        list: [],
        draft: quiz,
        cross: [{ code: 'CS350', type: 'exam' }],
        inputs,
    });
    assert.equal(one.warnings.length, 1);
    assert.equal(one.warnings[0].severity, 'medium');
    assert.match(one.warnings[0].title, /1 assessment/);
    assert.equal(one.suggestion, null);

    const two = previewAssessment({
        course,
        list: [],
        draft: quiz,
        cross: [
            { code: 'CS350', type: 'exam' },
            { code: 'CS320', type: 'quiz' },
        ],
        inputs,
    });
    assert.equal(two.warnings[0].severity, 'high');
});

test('the result always has the same shape', () => {
    const r = previewAssessment({ course, list: [], draft: quiz, cross: [], inputs });
    for (const k of ['warnings', 'before', 'after', 'risk', 'suggestion']) {
        assert.ok(k in r, k);
    }
    for (const k of ['value', 'band', 'peak']) {
        assert.ok(k in r.before, k);
        assert.ok(k in r.after, k);
    }
});

test('handles missing optional fields safely', () => {
    assert.doesNotThrow(() =>
        previewAssessment({
            course: {},
            list: [],
            draft: { title: 'Draft', type: 'quiz', weight: 5 },
            cross: [],
            inputs: {},
        }),
    );
});
