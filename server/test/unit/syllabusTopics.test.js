// Smart QA - server/test/unit/syllabusTopics.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../../config');
const { ruleBasedTopics, extractSyllabusTopics } = require('../../services/syllabusTopics');

test('ruleBasedTopics reads "Week N: topic" lines in several styles', () => {
    const text = [
        'Week 1: Introduction to databases',
        'Week 2 - Relational model',
        'Wk 3) SQL basics',
        'Weeks 4-5: Normalization',
        'Random line that is not a topic',
    ].join('\n');
    const r = ruleBasedTopics(text);
    assert.deepEqual(
        r.map((t) => t.name),
        ['Introduction to databases', 'Relational model', 'SQL basics', 'Normalization'],
    );
    assert.deepEqual(
        r.map((t) => t.week),
        [1, 2, 3, 4],
    );
    assert.ok(r.every((t) => Array.isArray(t.keywords) && t.keywords.length === 0));
});

test('ruleBasedTopics ignores bad weeks, duplicates and very short names', () => {
    const text = ['Week 17: Out of range topic', 'Week 1: Same topic', 'Week 2: same TOPIC', 'Week 3: ab'].join('\n');
    const r = ruleBasedTopics(text);
    assert.equal(r.length, 1);
    assert.equal(r[0].name, 'Same topic');
    assert.equal(r[0].week, 1);
});

test('ruleBasedTopics handles empty or non-string input safely', () => {
    assert.deepEqual(ruleBasedTopics(''), []);
    assert.deepEqual(ruleBasedTopics(null), []);
});

test('ruleBasedTopics works with Windows line endings', () => {
    assert.equal(ruleBasedTopics('Week 1: First topic\r\nWeek 2: Second topic').length, 2);
});

test('ruleBasedTopics understands an Arabic week label', () => {
    const r = ruleBasedTopics('الأسبوع 1: مقدمة في قواعد البيانات');
    assert.equal(r.length, 1);
    assert.equal(r[0].week, 1);
});

test('ruleBasedTopics returns at most 40 topics', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `Week ${(i % 16) + 1}: Topic number ${i}`);
    assert.equal(ruleBasedTopics(lines.join('\n')).length, 40);
});

test(
    'extractSyllabusTopics falls back to the rules when AI is off',
    { skip: !!(config.ai && config.ai.key && config.ai.enabled) },
    async () => {
        const r = await extractSyllabusTopics('Week 1: Intro to SQL');
        assert.equal(r.length, 1);
        assert.equal(r[0].name, 'Intro to SQL');
    },
);
