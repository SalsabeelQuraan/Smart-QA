// Smart QA - server/test/unit/examImport.test.js
// Tests for analyzeExamCsv (CSV -> exam analysis) and the tokens() helper.
// These are pure functions: no database and no running server are needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeExamCsv } = require('../../services/examImport');
const { tokens } = require('../../services/lectureAnalyzer');

// ---------------------------------------------------------------
// Helper: builds a valid CSV text.
//   questions : number of questions (Q1, Q2, ...)
//   count     : number of students
//   max       : maximum score of every question
//   score     : function (studentIndex, questionIndex) -> score
//   extraRows : optional meta rows (clo, bloom, type, time, text...) placed after "max"
// ---------------------------------------------------------------
function buildCsv(opts) {
    opts = opts || {};
    const q = opts.questions || 2;
    const count = opts.count || 8;
    const max = opts.max || 1;
    const score = opts.score || ((i, j) => (i + j) % 2);

    const header = ['id'];
    const maxRow = ['max'];
    for (let j = 0; j < q; j++) {
        header.push('Q' + (j + 1));
        maxRow.push(max);
    }

    const rows = [header.join(','), maxRow.join(',')].concat(opts.extraRows || []);
    for (let i = 0; i < count; i++) {
        const row = ['s' + i];
        for (let j = 0; j < q; j++) row.push(score(i, j));
        rows.push(row.join(','));
    }
    return rows.join('\n');
}

// ================================================================
// 1) Invalid files must be rejected with a clear message
// ================================================================

test('rejects an empty file', () => {
    assert.throws(() => analyzeExamCsv('', []), /empty/);
    assert.throws(() => analyzeExamCsv(null, []), /empty/);
});

test('rejects a file larger than 900 KB', () => {
    assert.throws(() => analyzeExamCsv('x'.repeat(900001), []), /900 KB/);
});

test('rejects a file with only a header and a max row', () => {
    assert.throws(() => analyzeExamCsv('id,Q1\nmax,1', []), /header row/);
});

test('rejects an exam with fewer than 6 students', () => {
    const csv = 'id,Q1\nmax,1\ns1,1\ns2,0';
    assert.throws(() => analyzeExamCsv(csv, []), /6 students/);
});

test('rejects an exam with more than 300 students', () => {
    assert.throws(() => analyzeExamCsv(buildCsv({ questions: 1, count: 301 }), []), /300 students/);
});

test('rejects an exam with more than 100 questions', () => {
    const header = 'id' + Array.from({ length: 101 }, (_, i) => ',Q' + (i + 1)).join('');
    const maxRow = 'max' + ',1'.repeat(101);
    const student = 's1' + ',1'.repeat(101);
    assert.throws(() => analyzeExamCsv([header, maxRow, student].join('\n'), []), /between 1 and 100/);
});

test('rejects a file without a "max" row', () => {
    const csv = 'id,Q1\ns1,1\ns2,0';
    assert.throws(() => analyzeExamCsv(csv, []), /"max"/);
});

test('rejects a "max" row that is not a positive number', () => {
    const rows = (maxCell) => ['id,Q1', 'max,' + maxCell, 's1,1', 's2,0', 's3,1', 's4,0', 's5,1', 's6,0'].join('\n');
    assert.throws(() => analyzeExamCsv(rows('abc'), []), /greater than 0/);
    assert.throws(() => analyzeExamCsv(rows('0'), []), /greater than 0/);
});

test('rejects a score above the maximum and tells which cell is wrong', () => {
    const csv = buildCsv({ questions: 1, count: 6, score: (i) => (i === 0 ? 5 : 1) });
    assert.throws(() => analyzeExamCsv(csv, []), /Student row 1, question Q1/);
});

test('rejects a negative score', () => {
    const csv = buildCsv({ questions: 1, count: 6, score: (i) => (i === 2 ? -1 : 1) });
    assert.throws(() => analyzeExamCsv(csv, []), /Student row 3, question Q1/);
});

test('rejects a CLO that the course does not define', () => {
    const csv = buildCsv({ questions: 2, extraRows: ['clo,CLO1,CLO9'] });
    const courseClos = [{ code: 'CLO1' }, { code: 'CLO2' }];
    assert.throws(() => analyzeExamCsv(csv, courseClos), /Unknown CLO "CLO9"/);
});

// ================================================================
// 2) A valid file gives the right numbers
// ================================================================

test('analyzes a valid CSV', () => {
    // Q1 is correct for odd students, Q2 is correct for the first 4 students
    const csv = buildCsv({ questions: 2, count: 8, score: (i, j) => (j === 0 ? i % 2 : i < 4 ? 1 : 0) });
    const r = analyzeExamCsv(csv, []);

    assert.equal(r.students, 8);
    assert.equal(r.questions.length, 2);
    assert.deepEqual(
        r.questions.map((q) => q.id),
        ['Q1', 'Q2'],
    );

    // totals are 1,2,1,2,0,1,0,1 out of 2  ->  percent scores
    assert.deepEqual(r.scores, [50, 100, 50, 100, 0, 50, 0, 50]);

    // half of the students got each question right
    assert.equal(r.questions[0].difficulty, 0.5);
    assert.equal(r.questions[1].difficulty, 0.5);

    // every discrimination value must stay inside -1..1
    r.questions.forEach((q) => {
        assert.ok(q.discrimination >= -1 && q.discrimination <= 1);
    });

    // reliability (Cronbach alpha) is a number between -1 and 1
    assert.equal(typeof r.reliability, 'number');
    assert.ok(r.reliability >= -1 && r.reliability <= 1);
});

test('uses the "max" row to turn scores into percentages', () => {
    // every student gets 2 out of 4 on the only question
    const csv = buildCsv({ questions: 1, count: 6, max: 4, score: () => 2 });
    const r = analyzeExamCsv(csv, []);
    assert.equal(r.questions[0].difficulty, 0.5);
    r.scores.forEach((s) => assert.equal(s, 50));
});

test('an empty score cell counts as 0', () => {
    const rows = ['id,Q1', 'max,1', 's0,', 's1,1', 's2,1', 's3,1', 's4,1', 's5,1'];
    const r = analyzeExamCsv(rows.join('\n'), []);
    assert.equal(r.scores[0], 0);
    assert.equal(r.scores[1], 100);
});

test('discrimination is +1 for a question only the top students get right', () => {
    // Q1 and Q2: correct for students 0-4.  Q3: correct for students 5-9.
    const csv = buildCsv({
        questions: 3,
        count: 10,
        score: (i, j) => (j < 2 ? (i < 5 ? 1 : 0) : i >= 5 ? 1 : 0),
    });
    const r = analyzeExamCsv(csv, []);

    assert.equal(r.questions[0].discrimination, 1); // strong students answer it, weak ones do not
    assert.equal(r.questions[2].discrimination, -1); // the opposite: a bad question (check the answer key)
});

test('reliability is null when the exam has only one question', () => {
    const r = analyzeExamCsv(buildCsv({ questions: 1, count: 6 }), []);
    assert.equal(r.reliability, null);
});

// ================================================================
// 3) Optional meta rows: clo, bloom, type, time, text
// ================================================================

test('reads the clo row and upper-cases the codes', () => {
    const csv = buildCsv({ questions: 2, extraRows: ['clo,clo1,CLO2'] });
    const r = analyzeExamCsv(csv, [{ code: 'CLO1' }, { code: 'CLO2' }]);
    assert.equal(r.questions[0].clo, 'CLO1');
    assert.equal(r.questions[1].clo, 'CLO2');
});

test('a question without a clo gets a dash', () => {
    const r = analyzeExamCsv(buildCsv({ questions: 2 }), []);
    assert.equal(r.questions[0].clo, '—');
});

test('reads the bloom row (any letter case) and marks missing ones as Unspecified', () => {
    const csv = buildCsv({ questions: 3, extraRows: ['bloom,Apply,remember,'] });
    const r = analyzeExamCsv(csv, []);
    assert.equal(r.questions[0].bloom, 'Apply');
    assert.equal(r.questions[1].bloom, 'Remember');
    assert.equal(r.questions[2].bloom, 'Unspecified');
});

test('guesses a Bloom level from the question text when there is no bloom row', () => {
    const csv = buildCsv({ questions: 2, extraRows: ['text,Explain normalization,Define a primary key'] });
    const r = analyzeExamCsv(csv, []);
    const levels = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];
    r.questions.forEach((q) => assert.ok(levels.indexOf(q.bloom) >= 0));
    assert.equal(r.questions[0].text, 'Explain normalization');
});

test('reads the type row and normalizes the names', () => {
    const csv = buildCsv({ questions: 2, extraRows: ['type,MCQ,tf'] });
    const r = analyzeExamCsv(csv, []);
    assert.equal(r.questions[0].type, 'MCQ');
    assert.equal(r.questions[1].type, 'True/False');
    assert.equal(r.questions[0].typeSource, 'file');
});

test('reads the time row (seconds per question)', () => {
    const csv = buildCsv({ questions: 2, extraRows: ['time,30,90'] });
    const r = analyzeExamCsv(csv, []);
    assert.equal(r.questions[0].avgTime, 30);
    assert.equal(r.questions[1].avgTime, 90);
});

// ================================================================
// 4) File format details (Excel exports)
// ================================================================

test('accepts a file that starts with a BOM (Excel "UTF-8 CSV")', () => {
    const r = analyzeExamCsv('\ufeff' + buildCsv({ questions: 2, count: 8 }), []);
    assert.equal(r.students, 8);
    assert.equal(r.questions[0].id, 'Q1');
});

test('accepts Windows line endings (CRLF)', () => {
    const r = analyzeExamCsv(buildCsv({ questions: 2, count: 8 }).replace(/\n/g, '\r\n'), []);
    assert.equal(r.students, 8);
});

test('accepts semicolons and decimal commas (common in Arabic Excel)', () => {
    const rows = ['id;Q1;Q2', 'max;2;2', 's0;1,5;0', 's1;2;1', 's2;0;1', 's3;1;1', 's4;2;2', 's5;0,5;0'];
    const r = analyzeExamCsv(rows.join('\n'), []);
    assert.equal(r.students, 6);
    assert.equal(r.questions.length, 2);
    // student s0 has 1.5 + 0 = 1.5 out of 4  ->  37.5 %
    assert.equal(r.scores[0], 37.5);
});

// ================================================================
// 5) Exam duration check (timeCheck)
// ================================================================

test('timeCheck is null when no duration is given', () => {
    const r = analyzeExamCsv(buildCsv({ questions: 1, count: 6 }), []);
    assert.equal(r.timeCheck, null);
});

test('timeCheck says "short" when the questions need more time than the exam gives', () => {
    // one question that takes 3600 s = 60 min, but the exam lasts 10 min
    const csv = buildCsv({ questions: 1, count: 6, extraRows: ['time,3600'] });
    const r = analyzeExamCsv(csv, [], { duration: 10 });
    assert.equal(r.duration, 10);
    assert.equal(r.timeCheck.status, 'short');
    assert.equal(r.timeCheck.neededMin, 60);
});

test('timeCheck says "ok" when the time matches', () => {
    const csv = buildCsv({ questions: 1, count: 6, extraRows: ['time,3600'] });
    const r = analyzeExamCsv(csv, [], { duration: 60 });
    assert.equal(r.timeCheck.status, 'ok');
});

// ================================================================
// 6) Check against the lecture slides (scope)
// ================================================================

test('scopeChecked is false when there are no lecture slides', () => {
    const csv = buildCsv({ questions: 1, extraRows: ['text,Explain normalization'] });
    const r = analyzeExamCsv(csv, [], { units: [] });
    assert.equal(r.scopeChecked, false);
});

test('scopeChecked is true and a question found in the slides is in scope', () => {
    const csv = buildCsv({ questions: 1, extraRows: ['text,Explain normalization'] });
    const r = analyzeExamCsv(csv, [], { units: ['Normalization of relations'] });
    assert.equal(r.scopeChecked, true);
    assert.equal(r.questions[0].inScope, true);
});

// ================================================================
// 7) tokens() from lectureAnalyzer (used by the scope check)
// ================================================================

test('tokens() removes stop words and very short words', () => {
    assert.deepEqual(tokens('the and for'), []);
});

test('tokens() reduces plural English words to a simple form', () => {
    assert.deepEqual(tokens('Queries'), ['query']);
});

test('tokens() understands Arabic', () => {
    assert.equal(tokens('قواعد البيانات').length, 2);
});
