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
        const key = Number(row.course_id);
        const list = map.get(key);
        if (list) list.push(row);
        else map.set(key, [row]);
    }
    return map;
}

function examPassRate(exam) {
    const rawScores = exam && exam.data && Array.isArray(exam.data.scores) ? exam.data.scores : [];
    const scores = rawScores.map(Number).filter(Number.isFinite);
    if (!scores.length) return null;
    const passed = scores.filter((v) => v >= PASS_MARK).length;
    return (passed / scores.length) * 100;
}

async function insightsFor(courses) {
    const out = {};
    if (!Array.isArray(courses) || !courses.length) return out;

    const ids = Array.from(
        new Set(courses.map((c) => (c && c.id != null ? Number(c.id) : NaN)).filter((id) => Number.isInteger(id) && id > 0)),
    );
    if (!ids.length) return out;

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
    const riskByCourse = new Map(risk.map((x) => [Number(x.course_id), x]));

    for (const c of courses) {
        if (!c || c.id == null) continue;
        const cid = Number(c.id);
        const list = assessmentsByCourse.get(cid) || [];
        const r = riskByCourse.get(cid);
        const courseExams = examsByCourse.get(cid) || [];
        const rates = courseExams.map(examPassRate).filter((rate) => rate != null);

        const ali = computeAli(list, c.term_start);
        const inputs = {
            level: levelOf(c),
            meanGrade: r && r.n && Number.isFinite(Number(r.g)) ? Number(r.g) : null,
            atRiskShare: r && r.n ? Number(r.hi) / Number(r.n) : null,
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
    }
    return out;
}

module.exports = { insightsFor };
