/* Smart QA - server/services/courseInsights.js
   For a list of courses: Academic Load Index + predicted fail risk (used by the dashboard,
   the early-warning preview and the recommendations engine). */
const pool = require('../db');
const config = require('../config');
const { computeAli, levelOf } = require('./academicLoad');
const { predictFailRisk } = require('./riskPrediction');

const PASS_MARK = config.grading.passMark;
const HIGH_RISK = config.scoring.risk.highThreshold;
const mean = (a) => (a.length ? a.reduce((s, v) => s + Number(v), 0) / a.length : null);

async function insightsFor(courses) {
    const out = {};
    if (!courses.length) return out;
    const ids = courses.map((c) => c.id);
    const q = (text, params = [ids]) => pool.query(text, params).then((r) => r.rows);

    const [assessments, risk, exams] = await Promise.all([
        q('SELECT * FROM course_assessments WHERE course_id = ANY($1::int[])'),
        q(
            `SELECT course_id, COUNT(*)::int AS n, AVG(grade)::float AS g, COUNT(*) FILTER (WHERE risk >= $2)::int AS hi
             FROM risk_students WHERE course_id = ANY($1::int[]) GROUP BY course_id`,
            [ids, HIGH_RISK],
        ),
        q('SELECT course_id, data FROM exams WHERE course_id = ANY($1::int[])'),
    ]);

    courses.forEach((c) => {
        const list = assessments.filter((a) => a.course_id === c.id);
        const r = risk.find((x) => x.course_id === c.id);
        const rates = exams
            .filter((e) => e.course_id === c.id)
            .map((e) => (e.data && e.data.scores) || [])
            .filter((s) => s.length)
            .map((s) => (s.filter((v) => Number(v) >= PASS_MARK).length / s.length) * 100);

        const ali = computeAli(list, c.term_start);
        const inputs = {
            level: levelOf(c),
            meanGrade: r && r.n ? r.g : null,
            atRiskShare: r && r.n ? r.hi / r.n : null,
            passRate: mean(rates),
        };
        out[c.id] = {
            ali: {
                value: ali.value,
                band: ali.band,
                peak: ali.peak,
                overloadWeeks: ali.overloadWeeks,
                closePairs: ali.closePairs,
                avgDifficulty: ali.avgDifficulty,
            },
            prediction: list.length ? predictFailRisk(Object.assign({ ali: ali.value, avgDifficulty: ali.avgDifficulty }, inputs)) : null,
            inputs: inputs,
        };
    });
    return out;
}

module.exports = { insightsFor };
