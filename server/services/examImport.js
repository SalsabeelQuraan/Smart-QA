/* Smart QA - server/services/examImport.js
   Turns a CSV of per-question scores into the analysis shown on the Exam Analysis page. */
const BLOOM = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];
const BLOOM_LOWER = BLOOM.map((b) => b.toLowerCase());
const { enrichExam } = require('./examQuality');
const META = ['max', 'clo', 'bloom', 'text', 'type', 'time', 'key'];
const { classify } = require('./lectureAnalyzer');

function parseCsv(text) {
    const src = String(text).replace(/^\ufeff/, '');
    const first = src.split(/\r?\n/)[0] || '';
    const d = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (quoted) {
            if (c === '"') {
                if (src[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else quoted = false;
            } else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === d) {
            row.push(cell);
            cell = '';
        } else if (c === '\n') {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else if (c !== '\r') cell += c;
    }
    row.push(cell);
    rows.push(row);
    return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const variance = (a) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1);
};
const round = (n, d) => {
    const p = Math.pow(10, d);
    return Math.round(n * p) / p;
};

function analyzeExamCsv(csv, courseClos, opts) {
    opts = opts || {};
    if (!csv || csv.length > 900000) throw new Error('The file is empty or larger than 900 KB.');
    const table = parseCsv(csv);
    if (table.length < 3) throw new Error('The file needs a header row, a "max" row and student rows.');

    const ids = table[0]
        .slice(1)
        .map((s) => String(s).trim())
        .filter(Boolean);
    const k = ids.length;
    if (k < 1 || k > 100) throw new Error('The exam must have between 1 and 100 questions.');

    const meta = {};
    const students = [];
    const studentRows = [];
    table.slice(1).forEach((r) => {
        const rawId = String(r[0] == null ? '' : r[0]).trim();
        const label = rawId.toLowerCase();
        const cells = [];
        for (let j = 0; j < k; j++) cells.push(String(r[j + 1] == null ? '' : r[j + 1]).trim());
        if (META.indexOf(label) >= 0) meta[label] = cells;
        else {
            const parsed = cells.map((s) => (s === '' ? 0 : Number(s.replace(',', '.'))));
            students.push(parsed);
            studentRows.push({ id: rawId, cells: parsed });
        }
    });

    if (!meta.max) throw new Error('Add a row that starts with "max" with the maximum score of each question.');
    const max = meta.max.map(Number);
    if (max.some((m) => isNaN(m) || m <= 0)) throw new Error('The "max" row must contain numbers greater than 0.');
    if (students.length < 6) throw new Error('At least 6 students are needed for a meaningful analysis.');
    if (students.length > 300) throw new Error('At most 300 students are supported.');

    students.forEach((row, i) =>
        row.forEach((v, j) => {
            if (isNaN(v) || v < 0 || v > max[j])
                throw new Error('Student row ' + (i + 1) + ', question ' + ids[j] + ': the score must be between 0 and ' + max[j] + '.');
        }),
    );

    const knownSet = new Set((courseClos || []).map((c) => String(c.code || '').toUpperCase()));
    if (meta.clo && knownSet.size) {
        meta.clo.forEach((c) => {
            if (c && !knownSet.has(String(c).toUpperCase())) {
                throw new Error('Unknown CLO "' + c + '". Set the course CLOs first.');
            }
        });
    }

    const n = students.length;
    const totals = students.map((r) => r.reduce((s, v) => s + v, 0));
    const maxTotal = max.reduce((s, v) => s + v, 0);
    if (maxTotal <= 0) throw new Error('Total maximum score must be greater than 0.');
    const scores = totals.map((t) => round((t / maxTotal) * 100, 1));

    const order = totals.map((_, i) => i).sort((a, b) => totals[b] - totals[a]);
    const g = Math.max(1, Math.round(n * 0.27));
    const upper = order.slice(0, g);
    const lower = order.slice(n - g);
    const prop = students.map((row) => row.map((v, j) => v / max[j]));

    const questions = ids.map((id, j) => {
        const col = prop.map((r) => r[j]);
        const d = mean(upper.map((i) => col[i])) - mean(lower.map((i) => col[i]));
        const rawBloom = meta.bloom
            ? String(meta.bloom[j] || '')
                  .trim()
                  .toLowerCase()
            : '';
        const bloomIdx = BLOOM_LOWER.indexOf(rawBloom);
        const qText = meta.text && meta.text[j] ? meta.text[j] : '';
        let bloom = bloomIdx >= 0 ? BLOOM[bloomIdx] : 'Unspecified';
        if (bloomIdx < 0 && qText) {
            bloom = classify({ t: qText, w: (qText.match(/\S+/g) || []).length });
        }
        return {
            id: id,
            text: qText || id,
            clo: meta.clo && meta.clo[j] ? String(meta.clo[j]).toUpperCase() : '—',
            bloom: bloom,
            difficulty: round(mean(col), 2),
            discrimination: round(d, 2),
            avgTime: meta.time && meta.time[j] ? Number(meta.time[j]) || 0 : 0,
        };
    });

    const itemVar = ids.reduce((s, _, j) => s + variance(students.map((r) => r[j])), 0);
    const totalVar = variance(totals);
    const alpha = k > 1 && totalVar > 0 ? round(Math.max(-1, Math.min(1, (k / (k - 1)) * (1 - itemVar / totalVar))), 2) : null;

    const enrichedMeta = Object.assign({}, meta, {
        key: meta.key || opts.key || null,
    });
    const extra = enrichExam(questions, enrichedMeta, opts);
    return {
        students: n,
        reliability: alpha,
        scores: scores,
        roster: studentRows.map((s, i) => ({ id: s.id, pct: scores[i] })),
        questions: questions,
        duration: opts.duration || 0,
        timeCheck: extra.timeCheck,
        scopeChecked: extra.scoped,
    };
}

module.exports = { analyzeExamCsv };
