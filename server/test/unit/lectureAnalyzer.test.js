// Smart QA - server/test/unit/lectureAnalyzer.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLectureSet, tokens, classify } = require('../../services/lectureAnalyzer');

// ---------- tokens() ----------
test('tokens: removes stop words and short words', () => {
    assert.deepEqual(tokens('the and for'), []);
    assert.deepEqual(tokens(''), []);
    const t = tokens('The Database Systems');
    assert.equal(t.length, 2);
    assert.equal(t.indexOf('the'), -1);
});

test('tokens: English plurals are reduced', () => {
    assert.deepEqual(tokens('Queries'), ['query']);
    assert.deepEqual(tokens('Indexes'), tokens('Indexing'));
});

test('tokens: Arabic words and the "al" prefix', () => {
    assert.equal(tokens('قواعد البيانات').length, 2);
    assert.equal(tokens('البيانات')[0], tokens('بيانات')[0]);
});

// ---------- classify() ----------
test('classify: picks the Bloom level from verbs', () => {
    assert.equal(classify({ t: 'Define the term normalization', w: 4 }), 'Remember');
    assert.equal(classify({ t: 'Design a database for a library', w: 6 }), 'Create');
    assert.equal(classify({ t: 'Analyze the trade-off between indexes', w: 6 }), 'Analyze');
});

test('classify: code counts as Apply', () => {
    assert.equal(classify({ t: 'SELECT name FROM students;', w: 4 }), 'Apply');
});

test('classify: fallback depends on the length', () => {
    assert.equal(classify({ t: 'Databases store data', w: 3 }), 'Remember');
    assert.equal(classify({ t: 'Databases store data', w: 50 }), 'Understand');
});

// ---------- buildLectureSet() ----------
function makeInput(extra) {
    const course = {
        code: 'CS301',
        level: null,
        sessions_per_week: 2,
        topics: [
            { name: 'Normalization', week: 2, keywords: [] },
            { name: 'Indexing', week: 4, keywords: [] },
            { name: 'NoSQL databases', week: 6, keywords: [] },
        ],
        clos: [
            { code: 'CLO1', text: 'Normalization redundancy' },
            { code: 'CLO2', text: 'Indexes speed' },
            { code: 'CLO3', text: 'Design clouds' },
        ],
    };
    const docs = [
        {
            id: 1,
            name: 'week2.pptx',
            week: 2,
            design: null,
            summary: null,
            issues: [],
            units: [
                { t: 'Normalization removes redundancy. Example: split the table.', w: 8, p: 0 },
                { t: 'Normalization forms 1NF 2NF 3NF', w: 5, p: 0 },
                { t: 'Indexing speeds queries with B-tree indexes', w: 6, p: 0 },
            ],
        },
    ];
    return Object.assign({ course: course, docs: docs, assessed: new Set(['CLO1']), aiTopics: null }, extra || {});
}

test('buildLectureSet: topic coverage and status', () => {
    const set = buildLectureSet(makeInput());
    assert.equal(set.slides, 3);
    const byName = {};
    set.topics.forEach((t) => (byName[t.name] = t));
    assert.equal(byName['Normalization'].status, 'covered');
    assert.equal(byName['Normalization'].coverage, 100);
    assert.equal(byName['Normalization'].taughtWeek, 2);
    assert.equal(byName['Indexing'].status, 'partial');
    assert.equal(byName['Indexing'].coverage, 50);
    assert.equal(byName['NoSQL databases'].status, 'missing');
    assert.equal(byName['NoSQL databases'].coverage, 0);
});

test('buildLectureSet: CLO taught / assessed flags', () => {
    const set = buildLectureSet(makeInput());
    const c = {};
    set.clos.forEach((x) => (c[x.code] = x));
    assert.equal(c.CLO1.slides, 2);
    assert.equal(c.CLO1.assessed, true);
    assert.equal(c.CLO2.slides, 1);
    assert.equal(c.CLO2.assessed, false);
    assert.equal(c.CLO3.slides, 0);
});

test('buildLectureSet: sections, weekly load, content mix', () => {
    const set = buildLectureSet(makeInput());
    assert.equal(set.sections.length, 1);
    const s = set.sections[0];
    assert.equal(s.title, 'week2');
    assert.equal(s.week, 2);
    assert.equal(s.slides, 3);
    assert.equal(s.density, 6); // 19 words / 3 slides
    assert.deepEqual(s.clos, ['CLO1', 'CLO2']);
    assert.ok(s.readability >= 0 && s.readability <= 100);

    assert.equal(set.weeklyLoad.length, 16);
    set.weeklyLoad.forEach((v) => assert.ok(v >= 0 && v <= 100));

    const ex = set.mix.find((m) => m.type === 'Examples');
    assert.equal(ex.count, 1);
});

test('buildLectureSet: suitability numbers', () => {
    const set = buildLectureSet(makeInput());
    assert.equal(set.suitability.level, 3); // taken from the "3" in CS301
    assert.equal(set.suitability.sessions, 32); // 16 weeks x 2
    assert.equal(set.suitability.weeksCovered, 1);
    assert.equal(set.suitability.examplesPct, 33);
    assert.equal(set.design, null); // no pptx design data
});

test('buildLectureSet: recommendations', () => {
    const titles = buildLectureSet(makeInput()).recommendations.map((r) => r.title);
    assert.ok(titles.indexOf('Content is recall-heavy') >= 0);
    assert.ok(titles.indexOf('No analysis-level content') >= 0);
    assert.ok(titles.indexOf('Material may be too little for the term') >= 0);
});

test('buildLectureSet: AI topic result overrides the rule-based one', () => {
    const set = buildLectureSet(makeInput({ aiTopics: [{ coverage: 90, slides: 5 }, null, null] }));
    assert.equal(set.topics[0].coverage, 90);
    assert.equal(set.topics[0].status, 'over'); // 5 slides is more than twice the fair share
    assert.equal(set.topics[1].coverage, 50); // the others still use rules
});

test('buildLectureSet: no lecture files -> everything is missing, no recommendations', () => {
    const set = buildLectureSet(makeInput({ docs: [] }));
    assert.equal(set.slides, 0);
    assert.equal(set.recommendations.length, 0);
    set.topics.forEach((t) => assert.equal(t.status, 'missing'));
});

test('buildLectureSet: explicit level and sessions per week are respected', () => {
    const course = { code: 'CS101', level: 4, sessions_per_week: 7, topics: [], clos: [] };
    const s = buildLectureSet({ course: course, docs: [], assessed: new Set() }).suitability;
    assert.equal(s.level, 4);
    assert.equal(s.sessionsPerWeek, 7);
    assert.equal(s.sessions, 112);
    assert.equal(s.maxWords, 110);
});

test('buildLectureSet: level comes from the course code when not set', () => {
    const lvl = (code) =>
        buildLectureSet({ course: { code: code, level: null, topics: [], clos: [] }, docs: [], assessed: new Set() }).suitability.level;
    assert.equal(lvl('CS450'), 4);
    assert.equal(lvl('ABC'), 2); // no digit -> default 2
});
