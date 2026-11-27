// Smart QA - server/test/unit/courseLoad.test.js
// buildWeeks() is a pure function (no database call is made here).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWeeks } = require('../../services/courseLoad');

const START = '2026-09-01';

test('always returns 16 weeks', () => {
    const r = buildWeeks([], START);
    assert.equal(r.weekHours.length, 16);
    assert.equal(r.index.length, 16);
    r.index.forEach((v) => assert.equal(v, 0));
});

test('an assignment adds its default hours to its own week', () => {
    // 2026-09-08 is exactly 7 days after the start -> week index 1
    const r = buildWeeks([{ type: 'assignment', due_at: '2026-09-08' }], START);
    assert.equal(r.weekHours[1], 4);
    assert.equal(r.index[1], 38); // 10 + 4 * 7
    assert.equal(r.index[0], 0);
    assert.equal(r.index[2], 0);
});

test('an exam moves 40% of its hours to the revision week before it', () => {
    const r = buildWeeks([{ type: 'exam', due_at: '2026-09-15' }], START); // week index 2
    assert.equal(r.weekHours[2], 4.8);
    assert.equal(r.weekHours[1], 3.2);
    assert.equal(r.index[2], 44);
    assert.equal(r.index[1], 32);
});

test('an exam in the very first week has no revision week', () => {
    const r = buildWeeks([{ type: 'exam', due_at: '2026-09-02' }], START);
    assert.equal(r.weekHours[0], 8);
});

test('est_hours replaces the default and the weight function multiplies it', () => {
    const list = [{ type: 'quiz', due_at: '2026-09-08', est_hours: 3 }];
    assert.equal(buildWeeks(list, START).weekHours[1], 3);
    assert.equal(buildWeeks(list, START, () => 2).weekHours[1], 6);
});

test('the index never goes above 100', () => {
    const r = buildWeeks([{ type: 'assignment', due_at: '2026-09-08', est_hours: 20 }], START);
    assert.equal(r.index[1], 100);
});

test('dates outside the 16 weeks are ignored', () => {
    const list = [
        { type: 'assignment', due_at: '2026-08-01' }, // before the term
        { type: 'assignment', due_at: '2027-03-01' }, // after week 16
    ];
    const r = buildWeeks(list, START);
    r.weekHours.forEach((h) => assert.equal(h, 0));
});
