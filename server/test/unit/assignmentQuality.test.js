// Smart QA - server/test/unit/assignmentQuality.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeAssignment } = require('../../services/assignmentQuality');

const hasIssue = (r, re) => r.issues.some((i) => re.test(i.text));

const makeTasks = (count) => Array.from({ length: count }, (_, i) => `${i + 1}. Explain concept number ${i + 1} clearly`).join('\n');

const GOOD = [
    'Assignment 3 - Databases',
    'Due: 2026-10-20',
    'Submit as a PDF file via Moodle.',
    'Grading rubric: each task has marks.',
    '1. Define a primary key and list its properties (10 marks)',
    '2. Write a SQL query that joins two tables (20 marks)',
    '3. Design an ER diagram for a library system (20 marks)',
].join('\n');

test('a complete assignment has no issues', () => {
    const r = analyzeAssignment(GOOD);
    assert.equal(r.issues.length, 0);
});

test('counts the numbered tasks and finds the highest Bloom level', () => {
    const r = analyzeAssignment(GOOD);
    assert.equal(r.skills.tasks, 3);
    assert.equal(r.skills.bloom.Remember, 1);
    assert.equal(r.skills.bloom.Apply, 1);
    assert.equal(r.skills.bloom.Create, 1);
    assert.equal(r.skills.top, 'Create');
});

test('detects skill tags from the task wording', () => {
    const r = analyzeAssignment(GOOD);
    assert.ok(r.skills.tags.includes('Coding / technical'));
    assert.ok(r.skills.tags.includes('Design'));
    const team = analyzeAssignment('1. Work in a team to build the prototype');
    assert.ok(team.skills.tags.includes('Teamwork'));
});

test('no rubric and no marks -> high severity issue (plus deadline and submission)', () => {
    const r = analyzeAssignment('1. Write a query for the table\n2. Explain the join result');
    const rubric = r.issues.find((i) => /grading criteria/.test(i.text));
    assert.ok(rubric);
    assert.equal(rubric.severity, 'high');
    assert.ok(hasIssue(r, /No deadline/));
    assert.ok(hasIssue(r, /submission instructions/));
    assert.equal(r.issues.length, 3);
});

test('marks without a rubric -> medium issue only', () => {
    const text = '1. Do a thing here (10 marks)\n2. Do another thing (20 marks)\nDue Sunday, upload a zip.';
    const r = analyzeAssignment(text);
    assert.equal(r.issues.length, 1);
    assert.equal(r.issues[0].severity, 'medium');
    assert.match(r.issues[0].text, /no rubric/);
});

test('too many tasks for the planned hours', () => {
    const r = analyzeAssignment('Rubric: 5 marks each.\nDue Friday. Upload a PDF.\n' + makeTasks(6), { expectedHours: 2 });
    assert.ok(hasIssue(r, /6 tasks need about 9 h, but the course plans about 2 h/));
});

test('too few tasks for the planned hours', () => {
    const r = analyzeAssignment('Rubric included. Due Monday. Upload PDF.\n1. Write the full report text now', { expectedHours: 8 });
    assert.ok(hasIssue(r, /too small/));
});

test('a task count that matches the planned hours gives no time issue', () => {
    const four = Array.from({ length: 4 }, (_, i) => `${i + 1}. Write the report section number ${i + 1}`).join('\n');
    const r = analyzeAssignment('Rubric: yes. Due Friday. Upload a PDF.\n' + four, { expectedHours: 6 });
    assert.equal(hasIssue(r, /need about|too small/), false);
});

test('3+ tasks that only test recall/understanding -> warning', () => {
    const r = analyzeAssignment('Rubric: 5 marks each.\nDue Friday. Upload a PDF.\n' + makeTasks(6));
    assert.ok(hasIssue(r, /only test recall or understanding/));
});

test('a text without numbered tasks is analyzed as one block', () => {
    const r = analyzeAssignment('Rubric: none. Due Monday. Upload PDF. Please read the chapter.');
    assert.equal(r.skills.tasks, 0);
    const total = Object.values(r.skills.bloom).reduce((s, v) => s + v, 0);
    assert.equal(total, 1);
});

test('handles empty or non-string input safely', () => {
    assert.doesNotThrow(() => analyzeAssignment(''));
    assert.doesNotThrow(() => analyzeAssignment(null));
    assert.doesNotThrow(() => analyzeAssignment('Rubric: yes. Due Friday. Upload PDF.\n' + makeTasks(2), { expectedHours: 0 }));
});
