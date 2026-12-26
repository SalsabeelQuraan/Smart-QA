// Smart QA - server/test/unit/badges.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { CATALOG } = require('../../services/badges');

const CATEGORIES = ['academic', 'planning', 'consistency', 'community'];

test('the catalog has 12 badges with unique names', () => {
    assert.equal(CATALOG.length, 12);
    assert.equal(new Set(CATALOG.map((b) => b.name)).size, CATALOG.length);
});

test('every badge is well formed', () => {
    const seenIds = new Set();
    for (const b of CATALOG) {
        assert.ok(b.name && b.description && b.icon, b.name);
        if (b.id !== undefined) {
            assert.ok(!seenIds.has(b.id), `duplicate badge id: ${b.id}`);
            seenIds.add(b.id);
        }
        assert.ok(CATEGORIES.includes(b.category), `${b.name} category`);
        assert.ok(Number.isFinite(b.points) && b.points > 0, `${b.name} points`);
        assert.ok(Number.isFinite(b.target) && b.target >= 1, `${b.name} target`);
    }
});

test('every category has at least one badge', () => {
    for (const c of CATEGORIES) {
        assert.ok(
            CATALOG.some((b) => b.category === c),
            c,
        );
    }
});
