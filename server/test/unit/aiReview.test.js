// Smart QA - server/test/unit/aiReview.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../../config');
const { cleanTopics, reviewDocument, reviewTopics, extractTopics } = require('../../services/aiReview');

test('cleanTopics trims, removes duplicates (any letter case) and empty names', () => {
    const r = cleanTopics([{ name: ' SQL ', week: 3, keywords: ['a ', ' b', ''] }, { name: 'sql', week: 5 }, { name: '', week: 1 }, null]);
    assert.equal(r.length, 1);
    assert.equal(r[0].name, 'SQL');
    assert.equal(r[0].week, 3);
    assert.deepEqual(r[0].keywords, ['a', 'b']);
});

test('cleanTopics: a week outside 1-16 becomes null and missing keywords become []', () => {
    const r = cleanTopics([{ name: 'X', week: 99 }]);
    assert.equal(r[0].week, null);
    assert.deepEqual(r[0].keywords, []);
});

test('cleanTopics limits keywords to 10 and topics to 40', () => {
    const kw = Array.from({ length: 12 }, (_, i) => 'k' + i);
    assert.equal(cleanTopics([{ name: 'T', keywords: kw }])[0].keywords.length, 10);
    const many = Array.from({ length: 60 }, (_, i) => ({ name: 'Topic ' + i, week: 1 }));
    assert.equal(cleanTopics(many).length, 40);
});

test('cleanTopics: anything that is not an array gives []', () => {
    assert.deepEqual(cleanTopics(null), []);
    assert.deepEqual(cleanTopics('abc'), []);
});

// These must return null (and make no network call) when AI is not enabled.
const aiOn = !!(config.ai.key && config.ai.enabled);

test('AI helpers return null when AI is off', { skip: aiOn }, async () => {
    assert.equal(await reviewDocument('text', 'lecture', []), null);
    assert.equal(await reviewTopics([{ t: 'x' }], [{ name: 'A' }]), null);
    assert.equal(await extractTopics('Week 1: Intro'), null);
});
