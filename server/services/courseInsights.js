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

function groupByCourseId(rows) {
    const map = new Map();
    for (const row of rows) {
        const list = map.get(row.course_id);
        if (list) list.push(row);
        else map.set(row.course_id, [row]);
    }
    return map;
}

async function insightsFor(courses) {
    const out = {};
    if (!Array.isArray(courses) || !courses.length) return out;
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

    const assessmentsByCourse = groupByCourseId(assessments);
    const examsByCourse = groupByCourseId(exams);
    const riskByCourse = new Map(risk.map((x) => [x.course_id, x]));

    courses.forEach((c) => {
        const list = assessmentsByCourse.get(c.id) || [];
        const r = riskByCourse.get(c.id);
        const courseExams = examsByCourse.get(c.id) || [];
        const rates = courseExams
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
