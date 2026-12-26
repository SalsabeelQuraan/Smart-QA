// Smart QA - server/test/unit/project.test.js
// Checks the project files themselves: syntax, migrations, stray text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER = path.join(__dirname, '..', '..');
const PUBLIC = path.join(SERVER, '..', 'public');

function walk(dir, exts, out) {
    out = out || [];
    if (!fs.existsSync(dir)) return out;
    for (const name of fs.readdirSync(dir)) {
        if (name === 'node_modules' || name === 'uploads' || name === '.git') continue;
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) walk(full, exts, out);
        else if (exts.some((e) => full.endsWith(e))) out.push(full);
    }
    return out;
}
const rel = (f) => path.relative(path.join(SERVER, '..'), f);

test('every server JavaScript file has valid syntax', () => {
    const files = ['app.js', 'config.js', 'db.js']
        .map((f) => path.join(SERVER, f))
        .filter((f) => fs.existsSync(f))
        .concat(walk(path.join(SERVER, 'routes'), ['.js']))
        .concat(walk(path.join(SERVER, 'services'), ['.js']))
        .concat(walk(path.join(SERVER, 'middleware'), ['.js']))
        .concat(walk(path.join(SERVER, 'scripts'), ['.js']));
    for (const f of files) {
        assert.doesNotThrow(() => new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }), rel(f));
    }
});

test('migration files are numbered 001, 002, ... without gaps or duplicates', () => {
    const dir = path.join(SERVER, 'migrations');
    assert.ok(fs.existsSync(dir), 'server/migrations directory is missing');
    const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
    assert.ok(files.length > 0);
    for (const f of files) {
        assert.match(f, /^\d{3}_.+\.sql$/, f);
    }
    const nums = files.map((f) => parseInt(f.slice(0, 3), 10));
    nums.forEach((n, i) => assert.equal(n, i + 1, 'migration number ' + (i + 1) + ' is missing or duplicated (' + files[i] + ')'));
});

test('no stray citation markers inside source files (copy/paste leftovers)', () => {
    const testDir = path.join(SERVER, 'test') + path.sep;
    const files = walk(SERVER, ['.sql', '.js', '.json'])
        .concat(walk(PUBLIC, ['.html', '.js', '.css']))
        .filter((f) => !f.startsWith(testDir));
    const marker = '[' + 'cite';
    const bad = files.filter((f) => fs.readFileSync(f, 'utf8').includes(marker)).map(rel);
    assert.deepEqual(bad, [], 'remove leftover citation markers from: ' + bad.join(', '));
});

test('seed.sql exists and uses the same demo accounts the tests rely on', () => {
    const seedPath = path.join(SERVER, 'db', 'seed.sql');
    assert.ok(fs.existsSync(seedPath), 'server/db/seed.sql is missing');
    const sql = fs.readFileSync(seedPath, 'utf8');
    assert.ok(sql.includes('prof@smartqa.test'));
    assert.ok(sql.includes('student@smartqa.test'));
});
