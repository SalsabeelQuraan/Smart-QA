/* Smart QA - server/services/lectureAnalyzer.js
   Turns slide text + course topics into a LectureSet (the shape read by the lecture-analysis page).
   Rule-based by default (keyword matching + verb dictionaries).
   Optional inputs make it smarter:
     input.aiTopics = [{ coverage, slides }]  (from Claude, aligned with course.topics)
     docs[i].summary.bloom                    (Bloom counts from Claude, per document) */
const config = require('../config');
const C = config.lecture || {};

const BLOOM = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];
const READABILITY = Object.freeze({
    maxAvgSentenceLen: 10,
    sentenceLenPenalty: 3,
    maxAvgWordLen: 5.5,
    wordLenPenalty: 10,
});
const TOPIC_MATCH = Object.freeze({
    tokenRatio: 0.6,
    expectedMin: 2,
    expectedRatio: 0.6,
});
const DESIGN = Object.freeze({
    maxFonts: 2,
    fontPenalty: 12,
    smallTextPenaltyFactor: 0.6,
    minVisualPct: 15,
    visualPenalty: 15,
    examplesPenalty: 10,
    maxSmallTextPct: 20,
});

const sum = (a) => a.reduce((s, v) => s + Number(v || 0), 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const pct = (n) => Math.round(n * 100);

const STOP = new Set(
    (
        'the and for with that this from are was were has have had not but you your can will its into than then them they their ' +
        'there what when which who how why also such may more most some any all each other our out per via about over under ' +
        'between within slide slides chapter lecture week example examples ' +
        'في من على الى عن هذا هذه ذلك التي الذي مع او ان كان كل ما هو هي ' +
        'ثم او بل لكن لم لن لا قد سوف حيث كيف لماذا متى اين ما الذي التي ' +
        'شريحة شرائح فصل محاضرة اسبوع مثال امثلة'
    ).split(' '),
);

function normalizeArabicText(s) {
    return String(s || '')
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه');
}

function stem(w) {
    if (/^[a-z]/.test(w)) {
        if (w.length > 4 && /ies$/.test(w)) return w.replace(/ies$/, 'y');
        if (w.length > 4) w = w.replace(/(ing|ed|es|s)$/, '');
        if (w.length > 4) w = w.replace(/e$/, '');
        return w;
    }
    const norm = normalizeArabicText(w);
    if (/^ال/.test(norm) && norm.length > 4) return norm.slice(2);
    return norm;
}

function tokens(s) {
    const m = normalizeArabicText(s).match(/[\p{L}][\p{L}\p{N}]{2,}/gu) || [];
    return m
        .filter((w) => !STOP.has(w))
        .map(stem)
        .filter((w) => w.length > 2);
}

const LEX = {
    Remember: 'define list name state recall identify definition terminology ' + 'عرف اذكر سم حدد تذكر مصطلح تعريف',
    Understand: 'explain describe summarize compare classify discuss interpret illustrate ' + 'اشرح صف لخص قارن صنف ناقش فسر وضح',
    Apply: 'apply implement compute calculate demonstrate execute query ' + 'طبق نفذ احسب طبق عمليا استعلم شغل',
    Analyze: 'analyze analysis differentiate examine tradeoff investigate ' + 'حلل تحليل ميز افحص قارن المفاضلة استقص',
    Evaluate: 'evaluate justify critique assess recommend judge ' + 'قيم برر انتقد قدر اوص احكم',
    Create: 'design create develop construct propose plan ' + 'صمم انشئ طور ابن اقترح خطط',
};
const VERB = {};
for (const lvl of Object.keys(LEX)) {
    for (const w of LEX[lvl].split(' ')) {
        const key = stem(w);
        if (key) VERB[key] = lvl;
    }
}

const CODE =
    /(?:^|[^\p{L}\p{N}_])(?:select\s.+\sfrom|insert\s+into|create\s+table|def\s+\w+\(|function\s+\w*\(|for\s*\(|while\s*\(|public\s+static)(?:[^\p{L}\p{N}_]|$)|;\s*$/imu;
const EXAMPLE =
    /(?:^|[^\p{L}\p{N}_])(?:example|for instance|case study|demo|scenario|مثال|امثلة|حالة دراسية|تطبيق عملي)(?:[^\p{L}\p{N}_]|$)|e\.g\./iu;
const QUIZ = /(?:^|[^\p{L}\p{N}_])(?:quiz|exercise|question|practice|اختبار|تمرين|سؤال|تدريب)(?:[^\p{L}\p{N}_]|$)|[?؟]\s*$/imu;

function levelOf(course) {
    const safeCourse = course || {};
    const explicit = parseInt(safeCourse.level, 10);
    if (explicit >= 1 && explicit <= 4) return explicit;
    const match = String(safeCourse.code || '').match(/\d/);
    return clamp(parseInt((match && match[0]) || '2', 10), 1, 4);
}

function classify(u) {
    const unit = u || {};
    const text = String(unit.t || '');
    const hits = {};
    for (const b of BLOOM) hits[b] = 0;
    for (const t of tokens(text)) {
        if (VERB[t]) hits[VERB[t]]++;
    }
    if (CODE.test(text)) hits.Apply += 2;
    let best = null;
    let max = 0;
    for (const b of BLOOM) {
        if (hits[b] > max) {
            max = hits[b];
            best = b;
        }
    }
    return best || (Number(unit.w || 0) < 40 ? 'Remember' : 'Understand');
}

function kindOf(u) {
    if (QUIZ.test(u.t)) return 'Quizzes';
    if (CODE.test(u.t)) return 'Code';
    if (EXAMPLE.test(u.t)) return 'Examples';
    if (u.p > 0) return 'Diagrams';
    return 'Text';
}

function readability(text, words) {
    if (!words) return 0;
    const sents = Math.max(
        1,
        String(text || '')
            .split(/[.!؟?\n]+/)
            .filter((s) => s.trim()).length,
    );
    const asl = words / sents;
    const awl = (String(text || '').replace(/\s+/g, '').length || 1) / words;
    const score =
        100 -
        Math.max(0, asl - READABILITY.maxAvgSentenceLen) * READABILITY.sentenceLenPenalty -
        Math.max(0, awl - READABILITY.maxAvgWordLen) * READABILITY.wordLenPenalty;
    return clamp(Math.round(score), 0, 100);
}

function evalTopics(topics, units, aiTopics) {
    const total = units.length || 1;
    const all = new Set();
    for (const u of units) {
        for (const x of u.tok) all.add(x);
    }

    const T = topics.map((t) => ({
        t,
        tk: Array.from(new Set(tokens(t.name + ' ' + (t.keywords || []).join(' ')))),
    }));
    const mentions = T.map(() => 0);
    const primary = T.map(() => 0);
    const unitTopic = units.map(() => -1);

    units.forEach((u, ui) => {
        let best = -1;
        let bestScore = 0;
        T.forEach((x, i) => {
            if (!x.tk.length) return;
            const hit = x.tk.filter((k) => u.tok.has(k)).length;
            if (hit >= Math.max(1, Math.ceil(x.tk.length * TOPIC_MATCH.tokenRatio))) {
                mentions[i]++;
                if (hit / x.tk.length > bestScore) {
                    bestScore = hit / x.tk.length;
                    best = i;
                }
            }
        });
        if (best >= 0) {
            primary[best]++;
            unitTopic[ui] = best;
        }
    });

    const median = (a) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
    const taught = T.map(() => []);
    units.forEach((u, ui) => {
        if (unitTopic[ui] >= 0 && u.doc.week) taught[unitTopic[ui]].push(u.doc.week);
    });

    const fair = total / (T.length || 1);
    const list = T.map((x, i) => {
        const ai = aiTopics && aiTopics[i];
        let coverage;
        let slideCount;
        if (ai) {
            coverage = ai.coverage;
            slideCount = ai.slides;
        } else {
            const seen = x.tk.length ? x.tk.filter((k) => all.has(k)).length / x.tk.length : 0;
            const expected = Math.max(TOPIC_MATCH.expectedMin, fair * TOPIC_MATCH.expectedRatio);
            coverage = Math.round(100 * seen * Math.min(1, mentions[i] / expected));
            slideCount = primary[i];
        }
        let status = coverage < C.missingBelow ? 'missing' : coverage < C.partialBelow ? 'partial' : 'covered';
        if (status === 'covered' && slideCount > C.overShare * fair) status = 'over';
        return {
            name: x.t.name,
            week: x.t.week || null,
            taughtWeek: median(taught[i]),
            coverage,
            slides: slideCount,
            status,
            share: Math.round((100 * slideCount) / total),
        };
    });
    return { list, unitTopic };
}

function designOf(docs, examplesPct) {
    const f = {};
    let runs = 0;
    let small = 0;
    let picSlides = 0;
    let slides = 0;
    let files = 0;
    for (const d of docs) {
        const g = d && d.design;
        if (!g) continue;
        files++;
        for (const k of Object.keys(g.fonts || {})) f[k] = (f[k] || 0) + g.fonts[k];
        runs += g.runs || 0;
        small += g.small || 0;
        picSlides += g.picSlides || 0;
        slides += g.slides || 0;
    }
    if (!files) return null;

    const fonts = Object.keys(f)
        .filter((k) => k[0] !== '+')
        .sort((a, b) => f[b] - f[a]);
    const smallPct = runs ? Math.round((small / runs) * 100) : 0;
    const visualPct = slides ? Math.round((picSlides / slides) * 100) : 0;
    let score =
        100 - Math.max(0, fonts.length - DESIGN.maxFonts) * DESIGN.fontPenalty - Math.round(smallPct * DESIGN.smallTextPenaltyFactor);
    if (visualPct < DESIGN.minVisualPct) score -= DESIGN.visualPenalty;
    if (examplesPct < C.examplesMin) score -= DESIGN.examplesPenalty;
    return {
        score: clamp(score, 0, 100),
        files,
        fonts: fonts.slice(0, 5),
        fontCount: fonts.length,
        smallTextPct: smallPct,
        visualPct,
    };
}

function buildLectureSet(input) {
    const safeInput = input && typeof input === 'object' ? input : {};
    const course = safeInput.course || {};
    const docs = Array.isArray(safeInput.docs) ? safeInput.docs : [];
    const assessed =
        safeInput.assessed instanceof Set ? safeInput.assessed : new Set(Array.isArray(safeInput.assessed) ? safeInput.assessed : []);
    const aiTopics = safeInput.aiTopics || null;

    const units = [];
    const unitsByDoc = new Map();
    for (const d of docs) {
        const list = [];
        for (const u of d.units || []) {
            const entry = { doc: d, t: u.t || '', w: u.w || 0, p: u.p || 0 };
            units.push(entry);
            list.push(entry);
        }
        unitsByDoc.set(d, list);
    }
    const total = units.length;
    for (const u of units) u.tok = new Set(tokens(u.t));

    const tr = evalTopics(
        (course.topics || []).filter((t) => t && t.name),
        units,
        aiTopics,
    );
    const extra = [];
    if (tr.list.length) {
        let offset = 0;
        for (const d of docs) {
            const us = unitsByDoc.get(d) || [];
            const n = us.length;
            if (!n) continue;
            let unmappedCount = 0;
            for (let k = 0; k < n; k++) {
                if (tr.unitTopic[offset + k] < 0) unmappedCount++;
            }
            offset += n;
            const unmapped = unmappedCount / n;
            if (unmapped >= C.extraShare) extra.push({ title: String(d.name || '').replace(/\.[^.]+$/, ''), share: pct(unmapped) });
        }
    }
    units.forEach((u, i) => {
        const ti = tr.unitTopic[i];
        u.week = u.doc.week || (ti >= 0 ? tr.list[ti].week : null);
        u.bloom = classify(u);
        u.kind = kindOf(u);
    });

    const lvl = levelOf(course);
    const levelsMap = C.levels || {};
    const prof = levelsMap[lvl] || levelsMap[2] || { maxWords: 120, minRead: 50 };
    const weeks = C.weeks || 16;
    const sessionsPerWeek = clamp(parseInt(course.sessions_per_week, 10) || C.sessionsPerWeek || 2, 1, 7);
    const sessions = weeks * sessionsPerWeek;

    const words = new Array(weeks).fill(0);
    for (const u of units) {
        if (u.week >= 1 && u.week <= weeks) words[u.week - 1] += u.w;
    }
    const capacity = sessionsPerWeek * (C.wordsPerSession || 3000);
    const weeklyLoad = words.map((w) => clamp(Math.round((w / capacity) * 100), 0, 100));

    const bloom = {};
    for (const b of BLOOM) bloom[b] = 0;
    const aiDocs = new Set();
    for (const d of docs) {
        const b = d.summary && d.summary.bloom;
        if (b && sum(BLOOM.map((k) => b[k] || 0)) > 0) {
            aiDocs.add(d);
            for (const k of BLOOM) bloom[k] += Number(b[k]) || 0;
        }
    }
    for (const u of units) {
        if (!aiDocs.has(u.doc)) bloom[u.bloom]++;
    }
    const bloomTotal = sum(BLOOM.map((b) => bloom[b]));
    const bloomSource = !aiDocs.size ? 'rules' : aiDocs.size === docs.length ? 'ai' : 'mixed';

    const mix = ['Text', 'Diagrams', 'Code', 'Examples', 'Quizzes'].map((k) => ({
        type: k,
        count: units.filter((u) => u.kind === k).length,
    }));

    const matchers = (course.clos || []).map((c) => {
        const n = (String(c.code || '').match(/\d+/) || [''])[0];
        const re = n ? new RegExp('CLO\\s*-?\\s*0*' + n + '(?!\\d)', 'i') : null;
        const tk = Array.from(new Set(tokens(c.text || '')));
        const need = Math.max(1, Math.ceil(tk.length * 0.5));
        return {
            c,
            test: (u) => (re && re.test(u.t)) || (tk.length > 0 && tk.filter((k) => u.tok.has(k)).length >= need),
            testSet: (set) => tk.length > 0 && tk.filter((k) => set.has(k)).length >= need,
        };
    });

    const docSets = docs.map((d) => {
        const s = new Set();
        for (const u of unitsByDoc.get(d) || []) {
            for (const k of u.tok) s.add(k);
        }
        return s;
    });

    const clos = matchers.map((m) => {
        let slideCount = 0;
        docs.forEach((d, di) => {
            const us = unitsByDoc.get(d) || [];
            const direct = us.filter(m.test).length;
            if (direct > 0) {
                slideCount += direct;
            } else if (m.testSet(docSets[di])) {
                slideCount += us.length;
            }
        });
        return {
            code: m.c.code,
            text: m.c.text || '',
            slides: slideCount,
            assessed: assessed.has(m.c.code),
        };
    });

    const sections = docs.map((d) => {
        const us = unitsByDoc.get(d) || [];
        const w = sum(us.map((u) => u.w));
        const wk = d.week || us.map((u) => u.week).filter(Boolean)[0] || null;
        const secTok = new Set();
        for (const u of us) {
            for (const t of u.tok) secTok.add(t);
        }
        return {
            id: 's' + d.id,
            title: String(d.name || '').replace(/\.[^.]+$/, ''),
            week: wk,
            clos: matchers.filter((m) => us.some(m.test) || m.testSet(secTok)).map((m) => m.c.code),
            slides: us.length,
            density: us.length ? Math.round(w / us.length) : 0,
            readability: readability(us.map((u) => u.t).join('\n'), w),
        };
    });

    const examplesPct = total ? pct(units.filter((u) => EXAMPLE.test(u.t) || CODE.test(u.t)).length / total) : 0;
    const slidesRange = C.slidesPerSession || { min: 1, max: 30 };
    const suitability = {
        level: lvl,
        weeks,
        sessions,
        sessionsPerWeek,
        slidesPerSession: Math.round((total / sessions) * 10) / 10,
        range: [slidesRange.min, slidesRange.max],
        avgWords: total ? Math.round(sum(units.map((u) => u.w)) / total) : 0,
        maxWords: prof.maxWords,
        avgReadability: Math.round(mean(sections.map((s) => s.readability))),
        minRead: prof.minRead,
        weeksCovered: words.filter((w) => w > 0).length,
        examplesPct,
    };
    const design = designOf(docs, examplesPct);

    const rec = [];
    const bt = bloomTotal || 1;
    const low = (bloom.Remember + bloom.Understand) / bt;
    const apply = bloom.Apply / bt;
    if (low > C.bloomLowMax) {
        rec.push({
            sev: 'medium',
            title: 'Content is recall-heavy',
            text: pct(low) + '% of the content is at Remember/Understand level. Add worked examples and practice problems at Apply level.',
        });
    } else if (bloomTotal && apply < C.bloomApplyMin) {
        rec.push({
            sev: 'medium',
            title: 'Few application-level slides',
            text: 'Only ' + pct(apply) + '% of the content is at Apply level. Add hands-on examples.',
        });
    }
    if (bloomTotal && bloom.Analyze + bloom.Evaluate + bloom.Create === 0) {
        rec.push({
            sev: 'medium',
            title: 'No analysis-level content',
            text: 'Add case studies or compare/trade-off discussions so students practise analysis.',
        });
    }
    if (total && examplesPct < C.examplesMin) {
        rec.push({
            sev: 'medium',
            title: 'Too few examples',
            text: 'Only ' + examplesPct + '% of slides contain an example or code. Aim for at least ' + C.examplesMin + '%.',
        });
    }
    for (const t of tr.list.filter((t) => t.status === 'over')) {
        rec.push({
            sev: 'medium',
            title: 'Over-emphasised: ' + t.name,
            text: t.slides + ' slides (' + t.share + '% of the material). Consider trimming or merging to free time for weaker topics.',
        });
    }
    if (suitability.slidesPerSession > slidesRange.max) {
        rec.push({
            sev: 'high',
            title: 'Too much material per session',
            text: suitability.slidesPerSession + ' slides per session on average (max ' + slidesRange.max + '). Split or cut content.',
        });
    } else if (total && suitability.slidesPerSession < slidesRange.min) {
        rec.push({
            sev: 'medium',
            title: 'Material may be too little for the term',
            text: suitability.slidesPerSession + ' slides per session (min ' + slidesRange.min + '). Check that all weeks are covered.',
        });
    }
    if (suitability.avgWords > prof.maxWords) {
        rec.push({
            sev: 'medium',
            title: 'Slides are dense for a level-' + lvl + ' course',
            text: suitability.avgWords + ' words per slide (max ' + prof.maxWords + ').',
        });
    }
    if (total && suitability.avgReadability < prof.minRead) {
        rec.push({
            sev: 'medium',
            title: 'Hard to read for this level',
            text: 'Readability ' + suitability.avgReadability + ' (min ' + prof.minRead + '). Shorter sentences and simpler wording.',
        });
    }
    if (design && design.fontCount > DESIGN.maxFonts) {
        rec.push({
            sev: 'medium',
            title: 'Inconsistent design',
            text: design.fontCount + ' different fonts are used (' + design.fonts.join(', ') + '). Use one template.',
        });
    }
    if (design && design.smallTextPct > DESIGN.maxSmallTextPct) {
        rec.push({ sev: 'medium', title: 'Small text', text: design.smallTextPct + '% of text is smaller than 14pt.' });
    }

    return {
        slides: total,
        topics: tr.list,
        sections,
        weeklyLoad,
        weeklyTime: [],
        mix,
        bloom,
        bloomSource,
        clos,
        suitability,
        design,
        recommendations: rec,
        extra,
    };
}

module.exports = { buildLectureSet, tokens, classify };
