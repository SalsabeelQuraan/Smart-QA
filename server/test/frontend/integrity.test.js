// Smart QA - server/test/frontend/integrity.test.js
// Static checks of every page in public/: files, ids, script order, translations.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLIC = path.join(__dirname, '..', '..', '..', 'public');
const read = (f) => fs.readFileSync(f, 'utf8');

function walk(dir, ext, out) {
    out = out || [];
    fs.readdirSync(dir).forEach((name) => {
        if (name === 'node_modules') return;
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) walk(full, ext, out);
        else if (full.endsWith(ext)) out.push(full);
    });
    return out;
}

const htmlFiles = walk(PUBLIC, '.html');
const jsFiles = walk(path.join(PUBLIC, 'js'), '.js');
const rel = (f) => path.relative(PUBLIC, f).replace(/\\/g, '/');

// ---------- JavaScript ----------
test('every public JS file has valid syntax', () => {
    jsFiles.forEach((f) => assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), rel(f)));
});

test('every page script (js/pages/*) is used by at least one HTML page', () => {
    const allHtml = htmlFiles.map(read).join('\n');
    jsFiles
        .filter((f) => rel(f).indexOf('js/pages/') === 0)
        .forEach((f) => assert.ok(allHtml.indexOf(rel(f)) >= 0, rel(f) + ' is not used by any page'));
});

// ---------- HTML ----------
function scriptsOf(html) {
    const out = [];
    const re = /<script\b[^>]*?\bsrc\s*=\s*"([^"]+)"/g;
    let m;
    while ((m = re.exec(html))) out.push(m[1]);
    return out;
}

test('every local <script src> and <link href> points to a real file', () => {
    htmlFiles.forEach((f) => {
        const html = read(f);
        const re = /<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*"([^"]+)"/g;
        let m;
        while ((m = re.exec(html))) {
            const ref = m[1].split('#')[0].split('?')[0];
            if (/^(https?:)?\/\//.test(ref) || ref.indexOf('data:') === 0) continue;
            if (/css\/tailwind\.css$/.test(ref)) continue; // built file (npm run build:css)
            const target = ref.charAt(0) === '/' ? path.join(PUBLIC, ref) : path.join(path.dirname(f), ref);
            assert.ok(fs.existsSync(target), rel(f) + ' -> missing file ' + ref);
        }
    });
});

test('no duplicate id inside one HTML page', () => {
    htmlFiles.forEach((f) => {
        const seen = new Set();
        const re = /\sid="([^"]+)"/g;
        const html = read(f);
        let m;
        while ((m = re.exec(html))) {
            assert.ok(!seen.has(m[1]), rel(f) + ' has the id "' + m[1] + '" twice');
            seen.add(m[1]);
        }
    });
});

test('dashboard pages have data-role, data-page, #sidebar and #topbar', () => {
    htmlFiles
        .filter((f) => /\/(professor|student)\//.test(f.replace(/\\/g, '/')))
        .forEach((f) => {
            const html = read(f);
            const folder = /\/professor\//.test(f.replace(/\\/g, '/')) ? 'professor' : 'student';
            assert.ok(html.indexOf('data-role="' + folder + '"') >= 0, rel(f) + ' data-role');
            assert.match(html, /data-page="[^"]+"/, rel(f) + ' data-page');
            assert.ok(html.indexOf('id="sidebar"') >= 0, rel(f) + ' #sidebar');
            assert.ok(html.indexOf('id="topbar"') >= 0, rel(f) + ' #topbar');
        });
});

test('scripts are loaded in an order that works (common.js / modal.js / api.js before the page script)', () => {
    const needs = [
        ['window.qa', 'common.js'],
        ['window.modal', 'modal.js'],
        ['window.api', 'api.js'],
    ];
    htmlFiles.forEach((f) => {
        const list = scriptsOf(read(f));
        const pageIdx = list.findIndex((s) => s.indexOf('js/pages/') >= 0);
        if (pageIdx < 0) return;
        const pageSrc = read(path.join(path.dirname(f), list[pageIdx]));
        needs.forEach((n) => {
            if (pageSrc.indexOf(n[0]) < 0) return;
            const depIdx = list.findIndex((s) => s.endsWith('/' + n[1]) || s === n[1]);
            assert.ok(depIdx >= 0, rel(f) + ' uses ' + n[0] + ' but does not load ' + n[1]);
            assert.ok(depIdx < pageIdx, rel(f) + ': ' + n[1] + ' must load before the page script');
        });
    });
});

// ---------- Navigation (layout.js) ----------
const layout = read(path.join(PUBLIC, 'js', 'layout.js'));

function navItems(role) {
    const start = layout.indexOf(role + ': [');
    const other = role === 'professor' ? 'student: [' : '\n  };';
    const end = layout.indexOf(other, start + 1);
    const block = layout.slice(start, end);
    const out = [];
    const re = /page:\s*"([^"]+)",\s*file:\s*"([^"]+)"/g;
    let m;
    while ((m = re.exec(block))) out.push({ page: m[1], file: m[2] });
    return out;
}

['professor', 'student'].forEach((role) => {
    test('sidebar of ' + role + ': every item has a real page with the same data-page', () => {
        const items = navItems(role);
        assert.ok(items.length > 0);
        items.forEach((it) => {
            const f = path.join(PUBLIC, role, it.file);
            assert.ok(fs.existsSync(f), role + '/' + it.file + ' is missing');
            assert.ok(read(f).indexOf('data-page="' + it.page + '"') >= 0, role + '/' + it.file + ' data-page should be "' + it.page + '"');
        });
    });

    test('every page in public/' + role + ' appears in the sidebar', () => {
        const inNav = navItems(role)
            .map((i) => i.file)
            .sort();
        const onDisk = fs
            .readdirSync(path.join(PUBLIC, role))
            .filter((n) => n.endsWith('.html'))
            .sort();
        assert.deepEqual(onDisk, inNav);
    });
});

// ---------- Translations ----------
function i18nBlocks(src) {
    const en = src.search(/\ben: \{/);
    const ar = src.search(/\bar: \{/);
    const end = src.indexOf('\n  };', ar);
    return { en: src.slice(en, ar), ar: src.slice(ar, end) };
}
function keysOf(block) {
    const set = new Set();
    const re = /([A-Za-z0-9_]+):\s*["'`]/g;
    let m;
    while ((m = re.exec(block))) set.add(m[1]);
    return set;
}

const I18N_PAGES = [
    { html: 'index.html', js: 'js/pages/home.js' },
    { html: 'login.html', js: 'js/pages/login.js' },
    { html: 'register.html', js: 'js/pages/register.js' },
    { html: 'reset.html', js: 'js/pages/reset.js' },
    { html: 'settings.html', js: 'js/pages/settings.js' },
];

I18N_PAGES.forEach((p) => {
    const src = read(path.join(PUBLIC, p.js));
    const blocks = i18nBlocks(src);
    const en = keysOf(blocks.en);
    const ar = keysOf(blocks.ar);

    test(p.js + ': English and Arabic have exactly the same keys', () => {
        assert.ok(en.size > 5, 'could not read the English block');
        assert.deepEqual(
            [...en].filter((k) => !ar.has(k)),
            [],
            'missing in Arabic',
        );
        assert.deepEqual(
            [...ar].filter((k) => !en.has(k)),
            [],
            'missing in English',
        );
    });

    test(p.html + ': every data-i18n key exists in ' + p.js, () => {
        const html = read(path.join(PUBLIC, p.html));
        const re = /data-i18n(?:-placeholder)?="([^"]+)"/g;
        let m;
        while ((m = re.exec(html))) {
            assert.ok(en.has(m[1]) && ar.has(m[1]), p.html + ' uses the key "' + m[1] + '" that is not translated in ' + p.js);
        }
    });
});

test('layout.js: sidebar keys exist in English and Arabic, and both languages match', () => {
    const blocks = i18nBlocks(layout);
    const en = keysOf(blocks.en);
    const ar = keysOf(blocks.ar);
    assert.deepEqual(
        [...en].filter((k) => !ar.has(k)),
        [],
    );
    assert.deepEqual(
        [...ar].filter((k) => !en.has(k)),
        [],
    );
    const re = /key:\s*"(\w+)"/g;
    let m;
    while ((m = re.exec(layout))) assert.ok(en.has(m[1]), 'layout.js menu key "' + m[1] + '" has no translation');
});
