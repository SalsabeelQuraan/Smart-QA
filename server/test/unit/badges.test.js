// Smart QA - server/test/unit/badges.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { CATALOG } = require('../../services/badges');

const CATEGORIES = ['academic', 'planning', 'consistency', 'community'];

test('the catalog has 12 badges with unique names', () => {
    assert.equal(CATALOG.length, 12);
    assert.equal(new Set(CATALOG.map((b) => b.name)).size, 12);
});

test('every badge is well formed', () => {
    CATALOG.forEach((b) => {
        assert.ok(b.name && b.description && b.icon, b.name);
        assert.ok(CATEGORIES.indexOf(b.category) >= 0, b.name + ' category');
        assert.ok(b.points > 0, b.name + ' points');
        assert.ok(b.target >= 1, b.name + ' target');
    });
});

test('every category has at least one badge', () => {
    CATEGORIES.forEach((c) =>
        assert.ok(
            CATALOG.some((b) => b.category === c),
            c,
        ),
    );
});
