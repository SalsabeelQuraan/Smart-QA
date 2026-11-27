/* Smart QA - server/services/riskPrediction.js
   Predicts the chance (%) that a student fails the course, from the course plan and
   (when available) real data. It is a hand-tuned logistic formula, NOT a trained model. */
const config = require('../config');

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function predictFailRisk(i) {
    const P = config.prediction;
    const terms = [];
    const add = (label, v) => terms.push({ label: label, v: v });

    const diff = i.avgDifficulty != null ? i.avgDifficulty : 3;
    add('Course level ' + i.level, P.level * (i.level - 2));
    add('Assessment difficulty ' + diff + '/5', P.difficulty * (diff - 3));
    add('Academic Load Index ' + i.ali, P.ali * (i.ali - 50));
    if (i.meanGrade != null) add('Class average ' + Math.round(i.meanGrade) + '%', clamp(P.grade * (70 - i.meanGrade), -2, 2));
    if (i.atRiskShare != null) add('At-risk students ' + Math.round(i.atRiskShare * 100) + '%', P.atRisk * (i.atRiskShare - 0.15));
    if (i.passRate != null) add('Past exam pass rate ' + Math.round(i.passRate) + '%', P.history * (75 - i.passRate));

    const z = P.intercept + terms.reduce((s, t) => s + t.v, 0);
    const pct = Math.round(100 / (1 + Math.exp(-z)));
    return {
        pct: pct,
        band: pct < 15 ? 'low' : pct < 30 ? 'moderate' : pct < 50 ? 'high' : 'very high',
        factors: terms
            .filter((t) => t.v > 0.05)
            .sort((a, b) => b.v - a.v)
            .slice(0, 3)
            .map((t) => t.label),
        basis: i.meanGrade != null || i.passRate != null ? 'plan + student data' : 'plan only',
    };
}

module.exports = { predictFailRisk };
