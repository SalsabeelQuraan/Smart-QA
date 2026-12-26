// Smart QA - server/test/unit/examQuality.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeType, guessType, ambiguityOf, enrichExam } = require('../../services/examQuality');

test('normalizeType understands the common names', () => {
    const cases = {
        MCQ: 'MCQ',
        'Multiple choice': 'MCQ',
        TF: 'True/False',
        'true/false': 'True/False',
        'T/F': 'True/False',
        Short: 'Short answer',
        SA: 'Short answer',
        Essay: 'Essay',
        Long: 'Essay',
        Problem: 'Problem',
        code: 'Problem',
    };
    for (const [k, expected] of Object.entries(cases)) {
        assert.equal(normalizeType(k), expected, k);
    }
    assert.equal(normalizeType(''), null);
    assert.equal(normalizeType('xyz'), null);
    assert.equal(normalizeType(null), null);
});

test('guessType guesses from the wording', () => {
    assert.equal(guessType('State true or false: databases are fast'), 'True/False');
    assert.equal(guessType('Which of the following is a key?'), 'MCQ');
    assert.equal(guessType('Write a query that lists all users'), 'Problem');
    assert.equal(guessType('Explain normalization'), 'Essay');
    assert.equal(guessType('What is a key'), 'Short answer');
});

test('ambiguityOf: clean question has no flags', () => {
    assert.deepEqual(ambiguityOf('Explain how a B-tree index speeds up range queries'), []);
});

test('ambiguityOf: each rule', () => {
    assert.deepEqual(ambiguityOf('Name the key'), ['very short statement']);
    assert.ok(ambiguityOf('Which of these is not allowed except for keys').includes('double negative wording'));
    assert.ok(ambiguityOf('Which option is correct? A) x B) y C) all of the above').includes('"all/none of the above" option'));
    assert.ok(ambiguityOf('Many students usually forget the foreign key').some((s) => /vague words/.test(s)));
    assert.ok(ambiguityOf('What is a key? Why is it needed?').includes('asks more than one question'));
    assert.ok(ambiguityOf('word '.repeat(46)).includes('very long statement'));
});

test('enrichExam: type from the file wins, otherwise it is guessed', () => {
    const qs = [
        { id: 'Q1', text: 'anything', avgTime: 0 },
        { id: 'Q2', text: 'What is a key', avgTime: 0 },
    ];
    enrichExam(qs, { text: true, type: ['MCQ', 'xyz'] }, {});
    assert.equal(qs[0].type, 'MCQ');
    assert.equal(qs[0].typeSource, 'file');
    assert.equal(qs[1].type, 'Short answer');
    assert.equal(qs[1].typeSource, 'guessed');
});

test('enrichExam: without question text the type is Unspecified and there is no ambiguity check', () => {
    const qs = [{ id: 'Q1', text: 'Q1', avgTime: 0 }];
    enrichExam(qs, {}, {});
    assert.equal(qs[0].type, 'Unspecified');
    assert.deepEqual(qs[0].ambiguity, []);
});

test('enrichExam: slide scope check', () => {
    const qs = [
        { id: 'Q1', text: 'Explain normalization redundancy', avgTime: 0 },
        { id: 'Q2', text: 'Describe quantum entanglement physics', avgTime: 0 },
    ];
    const r = enrichExam(qs, { text: true }, { units: ['Normalization removes redundancy from relations'] });
    assert.equal(r.scoped, true);
    assert.equal(qs[0].inScope, true);
    assert.equal(qs[1].inScope, false);
    assert.equal(qs[1].slideMatch, 0);
});

test('enrichExam: no slides -> scope check is off', () => {
    const qs = [{ id: 'Q1', text: 'Explain normalization redundancy', avgTime: 0 }];
    const r = enrichExam(qs, { text: true }, { units: [] });
    assert.equal(r.scoped, false);
    assert.equal(qs[0].inScope, undefined);
});

test('enrichExam: timeCheck', () => {
    const mk = () => [1, 2, 3].map((n) => ({ id: 'Q' + n, text: 'Q' + n, avgTime: 60 }));
    assert.equal(enrichExam(mk(), {}, {}).timeCheck, null);
    assert.equal(enrichExam(mk(), {}, { duration: 10 }).timeCheck.status, 'long');
    assert.equal(enrichExam(mk(), {}, { duration: 3 }).timeCheck.status, 'ok');
    const short = enrichExam(mk(), {}, { duration: 2 }).timeCheck;
    assert.equal(short.status, 'short');
    assert.equal(short.neededMin, 3);
    assert.doesNotThrow(() => enrichExam(mk(), {}, { duration: 0 }));
});

test('enrichExam: uses a default time per question type when avgTime is missing', () => {
    const qs = [
        { id: 'Q1', text: 'x', avgTime: 0 },
        { id: 'Q2', text: 'y', avgTime: 0 },
    ];
    const r = enrichExam(qs, { type: ['MCQ', 'MCQ'] }, { duration: 3 });
    assert.equal(r.timeCheck.neededMin, 3);
    assert.equal(r.timeCheck.status, 'ok');
});
