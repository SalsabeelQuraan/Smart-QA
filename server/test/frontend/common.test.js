// Smart QA - server/test/frontend/common.test.js
// Runs public/js/common.js inside a fake browser (vm) and tests window.qa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file = path.join(__dirname, '..', '..', '..', 'public', 'js', 'common.js');
const SRC = fs.readFileSync(file, 'utf8');

function loadQa() {
    const win = { addEventListener() {} };
    vm.runInNewContext(SRC, { window: win }, { filename: 'common.js' });
    return win.qa;
}
const qa = loadQa();

test('clamp', () => {
    assert.equal(qa.clamp(15, 0, 10), 10);
    assert.equal(qa.clamp(-5, 0, 10), 0);
    assert.equal(qa.clamp(5, 0, 10), 5);
    assert.equal(qa.clamp('abc', 0, 10), 0);
});

test('sum and mean ignore bad values', () => {
    assert.equal(qa.sum([1, 2, '3']), 6);
    assert.equal(qa.sum(['x', 1]), 1);
    assert.equal(qa.sum([]), 0);
    assert.equal(qa.sum(null), 0);
    assert.equal(qa.mean([2, 4]), 3);
    assert.equal(qa.mean([]), 0);
});

test('round', () => {
    assert.equal(qa.round(3.14159, 2), 3.14);
    assert.equal(qa.round(1.239, 1), 1.2);
    assert.equal(qa.round(2.5), 3);
    assert.equal(qa.round('x'), 0);
    assert.equal(qa.round(Number.NaN), 0);
});

test('esc escapes every HTML special character', () => {
    assert.equal(qa.esc('<b>"x" & \'y\'</b>'), '&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
    assert.equal(qa.esc(null), '');
    assert.equal(qa.esc(undefined), '');
    assert.equal(qa.esc(0), '0');
});

test('rng is deterministic and stays in [0, 1)', () => {
    const a = qa.rng(5);
    const b = qa.rng(5);
    for (let i = 0; i < 20; i++) {
        const x = a();
        assert.equal(x, b());
        assert.ok(x >= 0 && x < 1);
    }
    assert.notEqual(qa.rng(1)(), qa.rng(2)());
});

test('kpi: tone colors and escaping', () => {
    assert.ok(qa.kpi('speed', 'Label', 5, 'sub', 'bad').indexOf('text-err') >= 0);
    assert.ok(qa.kpi('speed', 'Label', 5, 'sub', 'warn').indexOf('text-acc') >= 0);
    assert.ok(qa.kpi('speed', 'Label', 5, 'sub', 'good').indexOf('text-sec') >= 0);
    assert.ok(qa.kpi('speed', 'Label', 5, 'sub', '').indexOf('text-pri') >= 0);

    const html = qa.kpi('x', '<i>', 1);
    assert.ok(html.indexOf('&lt;i&gt;') >= 0);
    assert.equal(html.indexOf('<i>'), -1);
    assert.equal(html.indexOf('text-xs text-onv'), -1);
});

test('donut draws one slice per positive item', () => {
    const svg = { innerHTML: '' };
    qa.donut(svg, [
        { value: 1, color: 'sec' },
        { value: 3, color: 'violet-500', title: '<b> & "q"' },
        { value: -2, color: 'err' },
    ]);
    assert.ok(svg.innerHTML.indexOf('text-sec') >= 0);
    assert.ok(svg.innerHTML.indexOf('text-violet-500') >= 0);
    assert.equal(svg.innerHTML.indexOf('text-err'), -1);
    assert.ok(svg.innerHTML.indexOf('stroke-dasharray="25.00 75.00"') >= 0);
    assert.ok(svg.innerHTML.indexOf('stroke-dasharray="75.00 25.00"') >= 0);
    assert.ok(svg.innerHTML.indexOf('stroke-dashoffset="-25.00"') >= 0);
    assert.ok(svg.innerHTML.indexOf('&lt;b&gt; &amp; &quot;q&quot;') >= 0);
});

test('donut with no data draws only the grey ring, and a missing svg is ignored', () => {
    const svg = { innerHTML: '' };
    qa.donut(svg, []);
    assert.ok(svg.innerHTML.indexOf('text-high') >= 0);
    assert.equal(svg.innerHTML.indexOf('stroke-dasharray'), -1);
    assert.doesNotThrow(() => qa.donut(null, []));
});

test('size reads the element size, or falls back to the defaults', () => {
    const svg = {
        getBoundingClientRect: () => ({ width: 400.4, height: 200.2 }),
        setAttribute(k, v) {
            this[k] = v;
        },
    };
    const s = qa.size(svg, 800, 200);
    assert.equal(s.W, 400);
    assert.equal(s.H, 200);
    assert.equal(svg.viewBox, '0 0 400 200');

    const empty = { getBoundingClientRect: () => ({ width: 0, height: 0 }), setAttribute() {} };
    assert.equal(qa.size(empty, 800, 200).W, 800);
    assert.equal(qa.size(null, 10, 20).H, 20);
});
