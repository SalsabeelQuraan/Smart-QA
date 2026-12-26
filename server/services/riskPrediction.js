/* Smart QA - server/services/riskPrediction.js
   Predicts the chance (%) that a student fails the course, from the course plan and
   (when available) real data. It is a hand-tuned logistic formula, NOT a trained model. */
const config = require('../config');

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const hasNum = (v) => v != null && v !== '' && Number.isFinite(Number(v));
const num = (v, fallback) => (hasNum(v) ? Number(v) : fallback);

function predictFailRisk(i) {
    const input = i && typeof i === 'object' ? i : {};
    const P = (config && config.prediction) || {};
    const terms = [];
    const add = (label, v) => terms.push({ label, v: Number.isFinite(v) ? v : 0 });

    const level = num(input.level, 2);
    const ali = num(input.ali, 50);
    const diff = num(input.avgDifficulty, 3);

    add('Course level ' + level, num(P.level, 0) * (level - 2));
    add('Assessment difficulty ' + diff + '/5', num(P.difficulty, 0) * (diff - 3));
    add('Academic Load Index ' + ali, num(P.ali, 0) * (ali - 50));

    let hasStudentData = false;

    if (hasNum(input.meanGrade)) {
        hasStudentData = true;
        const g = Number(input.meanGrade);
        add('Class average ' + Math.round(g) + '%', clamp(num(P.grade, 0) * (70 - g), -2, 2));
    }
    if (hasNum(input.atRiskShare)) {
        hasStudentData = true;
        const r = Number(input.atRiskShare);
        add('At-risk students ' + Math.round(r * 100) + '%', num(P.atRisk, 0) * (r - 0.15));
    }
    if (hasNum(input.passRate)) {
        hasStudentData = true;
        const pr = Number(input.passRate);
        add('Past exam pass rate ' + Math.round(pr) + '%', num(P.history, 0) * (75 - pr));
    }

    const intercept = num(P.intercept, 0);
    const z = intercept + terms.reduce((s, t) => s + t.v, 0);
    const rawPct = 100 / (1 + Math.exp(-z));
    const pct = clamp(Math.round(Number.isFinite(rawPct) ? rawPct : 0), 0, 100);

    return {
        pct,
        band: pct < 15 ? 'low' : pct < 30 ? 'moderate' : pct < 50 ? 'high' : 'very high',
        factors: terms
            .filter((t) => t.v > 0.05)
            .sort((a, b) => b.v - a.v)
            .slice(0, 3)
            .map((t) => t.label),
        basis: hasStudentData ? 'plan + student data' : 'plan only',
    };
}

module.exports = { predictFailRisk };
