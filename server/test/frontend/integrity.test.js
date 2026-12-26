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

test('every public JS file has valid syntax', () => {
    jsFiles.forEach((f) => assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), rel(f)));
});

test('every page script (js/pages/*) is used by at least one HTML page', () => {
    const allHtml = htmlFiles.map(read).join('\n');
    jsFiles
        .filter((f) => rel(f).indexOf('js/pages/') === 0)
        .forEach((f) => assert.ok(allHtml.indexOf(rel(f)) >= 0, rel(f) + ' is not used by any page'));
});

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
        const cleanRef = list[pageIdx].split('#')[0].split('?')[0];
        const pagePath = cleanRef.startsWith('/') ? path.join(PUBLIC, cleanRef) : path.join(path.dirname(f), cleanRef);
        if (!fs.existsSync(pagePath)) return;
        const pageSrc = read(pagePath);
        needs.forEach((n) => {
            if (pageSrc.indexOf(n[0]) < 0) return;
            const depIdx = list.findIndex((s) => s.endsWith('/' + n[1]) || s === n[1]);
            assert.ok(depIdx >= 0, rel(f) + ' uses ' + n[0] + ' but does not load ' + n[1]);
            assert.ok(depIdx < pageIdx, rel(f) + ': ' + n[1] + ' must load before the page script');
        });
    });
});

const layout = read(path.join(PUBLIC, 'js', 'layout.js'));

function navItems(role) {
    const marker = role + ': [';
    const start = layout.indexOf(marker);
    if (start < 0) return [];
    const end = layout.indexOf('],', start + marker.length);
    const block = end >= 0 ? layout.slice(start, end) : layout.slice(start);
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

const enLocale = JSON.parse(read(path.join(PUBLIC, 'i18n', 'en.json')));
const arLocale = JSON.parse(read(path.join(PUBLIC, 'i18n', 'ar.json')));

function flattenKeys(obj, prefix = '', out = new Set()) {
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach((k) => {
        const next = prefix ? `${prefix}.${k}` : k;
        if (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k])) {
            flattenKeys(obj[k], next, out);
        } else {
            out.add(next);
        }
    });
    return out;
}

function resolvePageLocaleKey(section, rawKey) {
    if (rawKey.includes('.')) return rawKey;
    const candidate = `${section}.${rawKey}`;
    if (
        Object.prototype.hasOwnProperty.call(enLocale[section] || {}, rawKey) ||
        Object.prototype.hasOwnProperty.call(arLocale[section] || {}, rawKey)
    ) {
        return candidate;
    }
    return rawKey;
}

const enAllKeys = flattenKeys(enLocale);
const arAllKeys = flattenKeys(arLocale);

test('i18n JSON files: English and Arabic have the exact same keys', () => {
    assert.ok(enAllKeys.size > 0, 'en.json has no keys');
    assert.deepEqual(
        [...enAllKeys].filter((k) => !arAllKeys.has(k)),
        [],
        'keys in en.json missing from ar.json',
    );
    assert.deepEqual(
        [...arAllKeys].filter((k) => !enAllKeys.has(k)),
        [],
        'keys in ar.json missing from en.json',
    );
});

const I18N_PAGES = [
    { html: 'index.html', section: 'home' },
    { html: 'login.html', section: 'login' },
    { html: 'register.html', section: 'register' },
    { html: 'reset.html', section: 'reset' },
    { html: 'settings.html', section: 'settings' },
];

I18N_PAGES.forEach((p) => {
    test(p.html + ': every data-i18n key exists in en.json and ar.json', () => {
        const html = read(path.join(PUBLIC, p.html));
        const re = /data-i18n(?:-placeholder)?="([^"]+)"/g;
        let m;
        while ((m = re.exec(html))) {
            const fullKey = resolvePageLocaleKey(p.section, m[1]);
            assert.ok(
                enAllKeys.has(fullKey) && arAllKeys.has(fullKey),
                p.html + ' uses the key "' + m[1] + '" (' + fullKey + ') missing from locale JSON',
            );
        }
    });
});

test('layout.js: sidebar keys exist in en.json and ar.json under layout', () => {
    const enLayout = enLocale.layout || {};
    const arLayout = arLocale.layout || {};
    const re = /key:\s*"(\w+)"/g;
    let m;
    while ((m = re.exec(layout))) {
        assert.ok(
            Object.prototype.hasOwnProperty.call(enLayout, m[1]) && Object.prototype.hasOwnProperty.call(arLayout, m[1]),
            'layout.js menu key "' + m[1] + '" has no translation in layout locale',
        );
    }
});
