/* Smart QA - server/services/courseLoad.js
   Recomputes a course from its assessments, grades and attendance:
   workload, CLO coverage, student grades, class averages, readiness and risk. */
const pool = require('../db');
const config = require('../config');

const WEEKS = 16;
const S = config.scoring;
const PASS_MARK = config.grading.passMark;
const MIN_GROUP = config.grading.minGroup;

const sum = (a) => a.reduce((s, v) => s + Number(v || 0), 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function assessmentHours(a) {
    if (!a) return 0;
    if (a.est_hours != null && a.est_hours !== '' && !isNaN(Number(a.est_hours))) {
        return Math.max(0, Number(a.est_hours));
    }
    return S.hours[a.type] || 2;
}

function addHoursByWeek(hours, dueAt, termStart, baseHours, multiplier = 1) {
    if (!dueAt) return;
    const start = new Date(termStart);
    const w = Math.floor((new Date(dueAt) - start) / (7 * 86400000));
    if (w < 0 || w >= WEEKS) return;
    const h = baseHours * multiplier;
    if (h <= 0) return;
    hours[w] += h;
}

function buildWeeks(list, termStart, weightFn) {
    const start = new Date(termStart);
    const hours = new Array(WEEKS).fill(0);
    (list || []).forEach((a) => {
        if (!a || !a.due_at) return;
        const w = Math.floor((new Date(a.due_at) - start) / (7 * 86400000));
        if (w < 0 || w >= WEEKS) return;
        const k = weightFn ? weightFn(a) : 1;
        const h = assessmentHours(a) * k;
        if (a.type === 'exam' && w > 0) {
            hours[w] += h * (1 - S.examRevisionShare);
            hours[w - 1] += h * S.examRevisionShare;
        } else {
            hours[w] += h;
        }
    });
    const weekHours = hours.map((h) => Math.round(h * 10) / 10);
    const index = weekHours.map((h) => (h > 0 ? Math.min(100, Math.round(S.workloadBase + h * S.workloadPerHour)) : 0));
    return { weekHours: weekHours, index: index };
}

function buildStudentCourseWeeks(studentAssessments, termStart) {
    const hours = new Array(WEEKS).fill(0);
    (studentAssessments || []).forEach((a) => {
        if (!a || !a.due_at) return;
        const start = new Date(termStart);
        const w = Math.floor((new Date(a.due_at) - start) / (7 * 86400000));
        if (w < 0 || w >= WEEKS) return;
        const h = assessmentHours(a);
        if (a.type === 'exam' && w > 0) {
            hours[w] += h * (1 - S.examRevisionShare);
            hours[w - 1] += h * S.examRevisionShare;
        } else {
            hours[w] += h;
        }
    });
    const weekHours = hours.map((h) => Math.round(h * 10) / 10);
    const active = weekHours.filter((h) => h > 0);
    const perWeek = active.length ? Math.round(mean(active) * 10) / 10 : 0;
    return { weekHours, perWeek };
}

function computeLectureScore(docRows) {
    const scores = (docRows || [])
        .map((d) => {
            const s = d && d.summary ? d.summary.score : null;
            return s != null && !isNaN(Number(s)) ? clamp(Number(s), 0, 100) : null;
        })
        .filter((v) => v != null);
    return scores.length ? Math.round(mean(scores)) : null;
}

async function recomputeCourse(courseId) {
    const course = (await pool.query('SELECT * FROM courses WHERE id = $1', [courseId])).rows[0];
    if (!course) return;
    const list = (await pool.query('SELECT * FROM course_assessments WHERE course_id = $1', [courseId])).rows;

    if (list.length) {
        await pool.query(
            `UPDATE assessments a
                SET est_hours = ca.est_hours
               FROM course_assessments ca
              WHERE a.course_assessment_id = ca.id
                AND ca.course_id = $1
                AND a.est_hours IS DISTINCT FROM ca.est_hours`,
            [courseId],
        );
    }

    const { weekHours: courseWeekHours, index } = buildWeeks(list, course.term_start);
    const clos = (course.clos || []).map((c) => {
        const target = 100 / (course.clos.length || 1);
        const weight = list.reduce((s, a) => {
            const linked = a.clos || [];
            if (linked.indexOf(c.code) < 0) return s;
            return s + (Number(a.weight) || 0) / linked.length;
        }, 0);
        return Object.assign({}, c, { pct: list.length ? Math.min(100, Math.round((weight / target) * 100)) : 0 });
    });

    const docRows = (
        await pool.query(
            `SELECT summary FROM documents
              WHERE course_id = $1 AND type = 'lecture' AND status IN ('analyzed', 'flagged') AND summary IS NOT NULL`,
            [courseId],
        )
    ).rows;

    const lectureScore = computeLectureScore(docRows);

    const parts = [];
    if (clos.length) parts.push(mean(clos.map((c) => c.pct)));
    if (lectureScore != null) parts.push(lectureScore);
    const quality = parts.length ? Math.round(mean(parts)) : 0;

    const enrollments = (await pool.query('SELECT id, student_id FROM enrollments WHERE course_id = $1', [courseId])).rows;
    const studentAssessments = list.length
        ? (
              await pool.query(
                  `SELECT a.enrollment_id, a.type, a.due_at, a.est_hours
                     FROM assessments a
                     JOIN enrollments e ON e.id = a.enrollment_id
                    WHERE e.course_id = $1`,
                  [courseId],
              )
          ).rows
        : [];

    const byEnrollment = {};
    studentAssessments.forEach((a) => {
        if (!byEnrollment[a.enrollment_id]) byEnrollment[a.enrollment_id] = [];
        byEnrollment[a.enrollment_id].push(a);
    });

    const emptyWeeks = new Array(WEEKS).fill(0);
    const fallbackActive = courseWeekHours.filter((h) => h > 0);
    const fallbackPerWeek = fallbackActive.length ? Math.round(mean(fallbackActive) * 10) / 10 : 0;

    const enrIds = [];
    const enrWorkloads = [];
    const enrHoursPerWeek = [];

    enrollments.forEach((e) => {
        const items = byEnrollment[e.id] || [];
        enrIds.push(e.id);
        if (!list.length) {
            enrWorkloads.push(JSON.stringify(emptyWeeks));
            enrHoursPerWeek.push(0);
        } else if (items.length) {
            const { weekHours, perWeek } = buildStudentCourseWeeks(items, course.term_start);
            enrWorkloads.push(JSON.stringify(weekHours));
            enrHoursPerWeek.push(perWeek);
        } else {
            enrWorkloads.push(JSON.stringify(courseWeekHours));
            enrHoursPerWeek.push(fallbackPerWeek);
        }
    });

    await pool.tx(async (client) => {
        await client.query('UPDATE courses SET workload = $1, clos = $2, quality = $3 WHERE id = $4', [
            JSON.stringify(list.length ? index : emptyWeeks),
            JSON.stringify(clos),
            quality,
            courseId,
        ]);

        if (enrIds.length) {
            await client.query(
                `UPDATE enrollments e
                    SET workload = u.workload::jsonb,
                        hours_per_week = u.hours_per_week
                   FROM unnest($1::int[], $2::text[], $3::numeric[]) AS u(id, workload, hours_per_week)
                  WHERE e.id = u.id`,
                [enrIds, enrWorkloads, enrHoursPerWeek],
            );
        }
    });

    await recomputeGrades(courseId);

    if (course.term) {
        await pool.query(
            `UPDATE risk_students rs
                SET workload = sub.total_h
               FROM (
                   SELECT student_id, ROUND(SUM(hours_per_week)::numeric, 1) AS total_h
                     FROM enrollments
                    WHERE term = $1 AND status = 'active'
                      AND student_id IN (SELECT student_id FROM enrollments WHERE course_id = $2)
                    GROUP BY student_id
               ) sub
              WHERE rs.user_id = sub.student_id
                AND rs.course_id <> $2
                AND rs.course_id IN (SELECT id FROM courses WHERE term = $1)`,
            [course.term, courseId],
        );
    }
}

async function recomputeGrades(courseId) {
    const course = (await pool.query('SELECT * FROM courses WHERE id = $1', [courseId])).rows[0];
    if (!course) return;
    const cas = (await pool.query('SELECT * FROM course_assessments WHERE course_id = $1 ORDER BY due_at', [courseId])).rows;
    if (!cas.length) {
        await pool.query(
            `UPDATE enrollments SET components = '[]'::jsonb, clos = '[]'::jsonb, trend = 0, class_avg = NULL WHERE course_id = $1`,
            [courseId],
        );
        await pool.query('DELETE FROM risk_students WHERE course_id = $1 AND user_id IS NOT NULL', [courseId]);
        return;
    }

    const ens = (
        await pool.query(
            `SELECT e.*, u.name AS user_name, u.university_id FROM enrollments e
         JOIN users u ON u.id = e.student_id WHERE e.course_id = $1`,
            [courseId],
        )
    ).rows;
    const mine = (
        await pool.query(
            `SELECT a.* FROM assessments a JOIN enrollments e ON e.id = a.enrollment_id
         WHERE e.course_id = $1 AND a.course_assessment_id IS NOT NULL`,
            [courseId],
        )
    ).rows;

    const attRows = (
        await pool.query(
            `SELECT r.student_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE r.present)::int AS present
         FROM attendance_records r JOIN attendance_sessions s ON s.id = r.session_id
         WHERE s.course_id = $1 GROUP BY r.student_id`,
            [courseId],
        )
    ).rows;
    const attOf = {};
    attRows.forEach((r) => {
        attOf[r.student_id] = r.total ? Math.round((r.present / r.total) * 100) : null;
    });

    const perStudent = ens.length
        ? (
              await pool.query(
                  `SELECT student_id, SUM(hours_per_week) AS h FROM enrollments
                   WHERE term = $2 AND student_id = ANY($1::int[]) AND status = 'active'
                   GROUP BY student_id`,
                  [ens.map((e) => e.student_id), course.term],
              )
          ).rows
        : [];
    const hoursOf = {};
    perStudent.forEach((r) => {
        hoursOf[r.student_id] = Number(r.h);
    });

    const caById = {};
    cas.forEach((ca) => {
        caById[ca.id] = ca;
    });

    const mineByEnrollment = {};
    mine.forEach((a) => {
        if (!mineByEnrollment[a.enrollment_id]) mineByEnrollment[a.enrollment_id] = [];
        mineByEnrollment[a.enrollment_id].push(a);
    });

    const upcomingUpdates = [];
    const results = [];

    for (const e of ens) {
        const rowsFor = mineByEnrollment[e.id] || [];
        const byCa = {};
        rowsFor.forEach((a) => {
            byCa[a.course_assessment_id] = a;
        });

        const components = cas.map((ca) => {
            const a = byCa[ca.id];
            return { name: ca.title, weight: Number(ca.weight), score: a && a.score != null ? Number(a.score) : null };
        });
        const graded = components.filter((c) => c.score != null);
        const gw = sum(graded.map((c) => c.weight));
        const pct = gw ? sum(graded.map((c) => c.weight * c.score)) / gw : null;

        let trend = 0;
        if (graded.length >= 2) {
            trend = Math.round(graded[graded.length - 1].score - mean(graded.slice(0, -1).map((c) => c.score)));
        }

        const clos = (course.clos || [])
            .map((c) => {
                let w = 0,
                    s = 0;
                cas.forEach((ca) => {
                    const a = byCa[ca.id];
                    if ((ca.clos || []).indexOf(c.code) >= 0 && a && a.score != null) {
                        w += Number(ca.weight);
                        s += Number(ca.weight) * Number(a.score);
                    }
                });
                return w ? Object.assign({}, c, { pct: Math.round(s / w) }) : null;
            })
            .filter(Boolean);

        const cloByCode = {};
        clos.forEach((c) => {
            cloByCode[c.code] = c;
        });

        for (const a of rowsFor) {
            if (a.status === 'done') continue;
            const ca = caById[a.course_assessment_id];
            const topics = ((ca && ca.clos) || [])
                .map((code) => {
                    const m = cloByCode[code];
                    return m ? { name: code + (m.text ? ': ' + m.text : ''), mastery: m.pct } : null;
                })
                .filter(Boolean);
            const readiness = topics.length ? Math.round(mean(topics.map((t) => t.mastery))) : pct != null ? Math.round(pct) : null;
            upcomingUpdates.push({ id: a.id, topics: JSON.stringify(topics), readiness: readiness });
        }

        results.push({ e: e, components: components, clos: clos, trend: trend, pct: pct });
    }

    const pcts = results.filter((r) => r.pct != null).map((r) => r.pct);
    const classAvg = pcts.length >= MIN_GROUP ? Math.round(mean(pcts)) : null;
    const R = S.risk;

    const enrIds = [];
    const enrComponents = [];
    const enrClos = [];
    const enrTrends = [];
    const enrClassAvgs = [];

    const riskUserIds = [];
    const riskNames = [];
    const riskStudentIds = [];
    const riskScores = [];
    const riskGrades = [];
    const riskAttendances = [];
    const riskWorkloads = [];
    const riskTrends = [];

    for (const r of results) {
        enrIds.push(r.e.id);
        enrComponents.push(JSON.stringify(r.components));
        enrClos.push(JSON.stringify(r.clos));
        enrTrends.push(r.trend);
        enrClassAvgs.push(classAvg);

        if (r.pct == null) continue;
        const workload = Math.round((hoursOf[r.e.student_id] || 0) * 10) / 10;
        const attendance = attOf[r.e.student_id] != null ? attOf[r.e.student_id] : null;
        const base =
            (100 - r.pct) * R.grade +
            Math.max(0, -r.trend) * R.drop +
            (attendance != null ? Math.max(0, R.attendanceTarget - attendance) * R.attendance : 0);
        const risk = clamp(Math.round(base), 0, 100);
        const final = r.pct < PASS_MARK ? Math.max(risk, 70) : risk;

        riskUserIds.push(r.e.student_id);
        riskNames.push(r.e.user_name);
        riskStudentIds.push(r.e.university_id || '');
        riskScores.push(final);
        riskGrades.push(Math.round(r.pct));
        riskAttendances.push(attendance);
        riskWorkloads.push(workload);
        riskTrends.push(r.trend);
    }

    await pool.tx(async (client) => {
        await client.query(
            `UPDATE assessments a SET class_avg = s.avg
               FROM (SELECT course_assessment_id,
                            CASE WHEN COUNT(score) >= $2 THEN ROUND(AVG(score)) END AS avg
                       FROM assessments
                      WHERE course_assessment_id = ANY($1::int[])
                      GROUP BY course_assessment_id) s
              WHERE a.course_assessment_id = s.course_assessment_id`,
            [cas.map((c) => c.id), MIN_GROUP],
        );

        if (upcomingUpdates.length) {
            await client.query(
                `UPDATE assessments a
                    SET topics = u.topics::jsonb,
                        readiness = u.readiness
                   FROM unnest($1::int[], $2::text[], $3::int[]) AS u(id, topics, readiness)
                  WHERE a.id = u.id`,
                [upcomingUpdates.map((u) => u.id), upcomingUpdates.map((u) => u.topics), upcomingUpdates.map((u) => u.readiness)],
            );
        }

        if (enrIds.length) {
            await client.query(
                `UPDATE enrollments e
                    SET components = u.components::jsonb,
                        clos = u.clos::jsonb,
                        trend = u.trend,
                        class_avg = u.class_avg
                   FROM unnest($1::int[], $2::text[], $3::text[], $4::int[], $5::int[])
                        AS u(id, components, clos, trend, class_avg)
                  WHERE e.id = u.id`,
                [enrIds, enrComponents, enrClos, enrTrends, enrClassAvgs],
            );
        }

        if (riskUserIds.length) {
            await client.query(
                `DELETE FROM risk_students WHERE course_id = $1 AND user_id IS NOT NULL AND NOT (user_id = ANY($2::int[]))`,
                [courseId, riskUserIds],
            );
            await client.query(
                `INSERT INTO risk_students (
                    professor_id, course_id, user_id, name, student_id, risk, grade, attendance, workload, trend
                 )
                 SELECT $1, $2, u.user_id, u.name, u.student_id, u.risk, u.grade, u.attendance, u.workload, u.trend
                   FROM unnest(
                       $3::int[], $4::text[], $5::text[], $6::int[], $7::int[], $8::int[], $9::numeric[], $10::int[]
                   ) AS u(user_id, name, student_id, risk, grade, attendance, workload, trend)
                 ON CONFLICT (course_id, user_id) DO UPDATE SET
                   name = EXCLUDED.name,
                   student_id = EXCLUDED.student_id,
                   risk = EXCLUDED.risk,
                   grade = EXCLUDED.grade,
                   attendance = EXCLUDED.attendance,
                   workload = EXCLUDED.workload,
                   trend = EXCLUDED.trend`,
                [
                    course.professor_id,
                    courseId,
                    riskUserIds,
                    riskNames,
                    riskStudentIds,
                    riskScores,
                    riskGrades,
                    riskAttendances,
                    riskWorkloads,
                    riskTrends,
                ],
            );
        } else {
            await client.query('DELETE FROM risk_students WHERE course_id = $1 AND user_id IS NOT NULL', [courseId]);
        }
    });
}

module.exports = { recomputeCourse, recomputeGrades, buildWeeks, assessmentHours, addHoursByWeek };
