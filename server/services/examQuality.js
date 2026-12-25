/* Smart QA - server/services/examQuality.js
   Extra checks for an imported exam: question type, ambiguity, slide scope, time vs questions.
   All rule-based, no API key needed. */
const { tokens } = require('./lectureAnalyzer');

const MIN_PER_TYPE = { MCQ: 1.5, 'True/False': 1, 'Short answer': 3, Problem: 8, Essay: 10 };
const SCOPE_MIN = 40;

function normalizeType(raw) {
    const s = String(raw || '')
        .trim()
        .toLowerCase();
    if (/^(mcq|multiple)/.test(s)) return 'MCQ';
    if (/^(tf|true|t\/f)/.test(s)) return 'True/False';
    if (/^(short|sa)/.test(s)) return 'Short answer';
    if (/^(essay|long)/.test(s)) return 'Essay';
    if (/^(problem|code|calc)/.test(s)) return 'Problem';
    return null;
}

function guessType(text) {
    if (/\btrue\b.*\bfalse\b|\btrue\/false\b/i.test(text)) return 'True/False';
    if (/\bwhich of the following\b|\bchoose\b|\bselect the (?:correct|best)\b/i.test(text)) return 'MCQ';
    if (/\b(?:write|design|decompose|trace|compute|calculate|implement|solve)\b/i.test(text)) return 'Problem';
    if (/\b(?:explain|compare|discuss|evaluate|justify|describe)\b/i.test(text)) return 'Essay';
    return 'Short answer';
}

function ambiguityOf(text) {
    const src = String(text || '');
    const out = [];
    const words = (src.match(/\S+/g) || []).length;
    if (/\bnot\b/i.test(src) && /\b(?:except|never|no)\b/i.test(src)) out.push('double negative wording');
    if (/\b(?:all|none) of the above\b/i.test(src)) out.push('"all/none of the above" option');
    if (/\b(?:some|several|many|usually|often|etc|appropriate)\b/i.test(src)) out.push('vague words (some, many, usually...)');
    if ((src.match(/\?/g) || []).length > 1) out.push('asks more than one question');
    if (words < 4) out.push('very short statement');
    if (words > 45) out.push('very long statement');
    return out;
}

function enrichExam(questions, meta, opts) {
    opts = opts || {};
    meta = meta || {};
    const list = Array.isArray(questions) ? questions : [];
    const hasText = !!meta.text;

    const slideWords = new Set();
    if (hasText && Array.isArray(opts.units)) {
        for (const u of opts.units) {
            for (const k of tokens(u)) slideWords.add(k);
        }
    }
    const scoped = hasText && slideWords.size > 0;

    list.forEach((q, j) => {
        const fromFile = meta.type ? normalizeType(meta.type[j]) : null;
        q.type = fromFile || (hasText ? guessType(q.text) : 'Unspecified');
        q.typeSource = fromFile ? 'file' : 'guessed';
        q.ambiguity = hasText ? ambiguityOf(q.text) : [];

        if (scoped) {
            const tk = Array.from(new Set(tokens(q.text)));
            if (tk.length >= 2) {
                const hits = tk.filter((k) => slideWords.has(k)).length;
                q.slideMatch = Math.round((hits / tk.length) * 100);
                q.inScope = q.slideMatch >= SCOPE_MIN;
            }
        }
    });

    return { scoped: scoped, timeCheck: timeCheck(list, opts.duration) };
}

function timeCheck(questions, durationMin) {
    const dur = Number(durationMin) || 0;
    if (dur <= 0) return null;
    const needed = questions.reduce((s, q) => s + (q.avgTime ? Number(q.avgTime) / 60 : MIN_PER_TYPE[q.type] || 2), 0);
    const ratio = needed / dur;
    return {
        durationMin: dur,
        neededMin: Math.round(needed * 10) / 10,
        status: ratio > 1.15 ? 'short' : ratio < 0.5 ? 'long' : 'ok',
    };
}

module.exports = { enrichExam, normalizeType, guessType, ambiguityOf };
