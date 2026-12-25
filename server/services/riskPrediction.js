/* Smart QA - server/services/riskPrediction.js
   Predicts the chance (%) that a student fails the course, from the course plan and
   (when available) real data. It is a hand-tuned logistic formula, NOT a trained model. */
const config = require('../config');

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
};

function predictFailRisk(i) {
    const input = i || {};
    const P = config.prediction;
    const terms = [];
    const add = (label, v) => terms.push({ label: label, v: Number.isFinite(v) ? v : 0 });

    const level = num(input.level, 2);
    const ali = num(input.ali, 50);
    const diff = input.avgDifficulty != null ? num(input.avgDifficulty, 3) : 3;

    add('Course level ' + level, P.level * (level - 2));
    add('Assessment difficulty ' + diff + '/5', P.difficulty * (diff - 3));
    add('Academic Load Index ' + ali, P.ali * (ali - 50));
    if (input.meanGrade != null && Number.isFinite(Number(input.meanGrade))) {
        const g = Number(input.meanGrade);
        add('Class average ' + Math.round(g) + '%', clamp(P.grade * (70 - g), -2, 2));
    }
    if (input.atRiskShare != null && Number.isFinite(Number(input.atRiskShare))) {
        const r = Number(input.atRiskShare);
        add('At-risk students ' + Math.round(r * 100) + '%', P.atRisk * (r - 0.15));
    }
    if (input.passRate != null && Number.isFinite(Number(input.passRate))) {
        const pr = Number(input.passRate);
        add('Past exam pass rate ' + Math.round(pr) + '%', P.history * (75 - pr));
    }

    const z = P.intercept + terms.reduce((s, t) => s + t.v, 0);
    const pct = clamp(Math.round(100 / (1 + Math.exp(-z))), 0, 100);
    return {
        pct: pct,
        band: pct < 15 ? 'low' : pct < 30 ? 'moderate' : pct < 50 ? 'high' : 'very high',
        factors: terms
            .filter((t) => t.v > 0.05)
            .sort((a, b) => b.v - a.v)
            .slice(0, 3)
            .map((t) => t.label),
        basis: input.meanGrade != null || input.passRate != null ? 'plan + student data' : 'plan only',
    };
}

module.exports = { predictFailRisk };
