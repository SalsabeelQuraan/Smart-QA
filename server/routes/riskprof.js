/* Smart QA - server/routes/riskprof.js
   Student risk API (mounted via professor.js at /api/professor):

     GET  /risk?course=<id>
     POST /risk/notify
     POST /risk/interventions
     PUT  /risk/interventions/:id
*/
const express = require('express');
const config = require('../config');
const pool = require('../db');
const { sendMail } = require('../services/mailer');
const { fail, wrap, rows, one, num, isId, applyParams, myCourses, avgCurve } = require('./professorShared');

const router = express.Router();
applyParams(router);

const WORKLOAD_HOURS_THRESHOLD = config.scoring.workloadHoursThreshold;
const HIGH_RISK = config.scoring.risk.highThreshold;
const OVERLOAD_THRESHOLD = config.ali.overloadThreshold;
const INTERVENTIONS = ['email', 'meeting', 'tutoring'];

function studentOut(r) {
    return {
        id: r.id,
        name: r.name,
        studentId: r.student_id,
        course: r.course_code || '',
        risk: num(r.risk),
        grade: num(r.grade),
        attendance: r.attendance == null ? null : num(r.attendance),
        workload: num(r.workload),
        trend: num(r.trend),
        notified: !!(r.last_notified_at && Date.now() - new Date(r.last_notified_at) < 14 * 86400000),
    };
}

async function runWithConcurrency(items, limit, fn) {
    const queue = items.slice();
    const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
        while (queue.length) {
            const item = queue.shift();
            await fn(item);
        }
    });
    await Promise.all(workers);
}

router.get(
    '/risk',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const courses = await myCourses(uid);
        const hasCourseFilter = !!(req.query.course && req.query.course !== 'all' && isId(req.query.course));
        const params = [uid];
        let where = 'r.professor_id = $1';
        if (hasCourseFilter) {
            params.push(req.query.course);
            where += ' AND r.course_id = $2';
        }

        const list = (
            await rows(
                `SELECT r.*, c.code AS course_code FROM risk_students r LEFT JOIN courses c ON c.id = r.course_id
         WHERE ${where} ORDER BY r.risk DESC LIMIT 500`,
                params,
            )
        ).map(studentOut);

        const pct = (fn) => (list.length ? Math.round((list.filter(fn).length / list.length) * 100) : 0);
        const factors = [
            { label: 'Heavy weekly workload', pct: pct((s) => s.workload >= WORKLOAD_HOURS_THRESHOLD) },
            { label: 'Low attendance', pct: pct((s) => s.attendance != null && s.attendance < config.scoring.risk.attendanceTarget) },
            { label: 'Declining grade trend', pct: pct((s) => s.trend < 0) },
            { label: 'Low grade average', pct: pct((s) => s.grade < config.grading.passMark) },
        ].sort((a, b) => b.pct - a.pct);

        const scoped = courses.filter((c) => !hasCourseFilter || String(c.id) === String(req.query.course));
        const weeklyWorkload = avgCurve(scoped);
        const alerts = [];
        const peak = Math.max.apply(null, weeklyWorkload.concat([0]));
        if (peak >= OVERLOAD_THRESHOLD)
            alerts.push({
                severity: 'high',
                title: 'Week ' + (weeklyWorkload.indexOf(peak) + 1) + ' workload spike',
                text: 'Average student workload reaches ' + peak + '/100.',
            });
        const lowAtt = list.filter((s) => s.attendance != null && s.attendance < 65).length;
        if (lowAtt)
            alerts.push({
                severity: 'medium',
                title: 'Attendance dropping',
                text: lowAtt + ' student' + (lowAtt > 1 ? 's have' : ' has') + ' attendance below 65%.',
            });

        const interventionParams = [uid];
        let interventionWhere = 'i.professor_id = $1';
        if (hasCourseFilter) {
            interventionParams.push(req.query.course);
            interventionWhere += ' AND s.course_id = $2';
        }

        const interventions = await rows(
            `SELECT i.id, s.name AS student, i.type, i.status, i.created_at AS date
         FROM interventions i JOIN risk_students s ON s.id = i.student_id
         WHERE ${interventionWhere} ORDER BY i.created_at DESC LIMIT 20`,
            interventionParams,
        );

        res.json({
            courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.name })),
            students: list,
            highRiskCount: list.filter((s) => s.risk >= HIGH_RISK).length,
            weeklyWorkload: weeklyWorkload,
            factors: factors,
            alerts: alerts,
            interventions: interventions,
        });
    }),
);

router.post(
    '/risk/notify',
    wrap(async (req, res) => {
        const rawIds = req.body && req.body.studentIds;
        const ids = Array.isArray(rawIds) ? Array.from(new Set(rawIds.map(Number).filter(Number.isInteger))) : [];
        if (!ids.length) return fail(res, 400, 'No students selected.', 'NO_STUDENTS_SELECTED');

        const list = await rows(
            `SELECT r.id, r.name, r.grade, c.name AS course_name, u.email
               FROM risk_students r
               JOIN users u ON u.id = r.user_id
               LEFT JOIN courses c ON c.id = r.course_id
              WHERE r.professor_id = $1
                AND r.id = ANY($2::int[])
                AND COALESCE(u.preferences->'notifications'->>'email', 'true') <> 'false'
                AND (r.last_notified_at IS NULL OR r.last_notified_at < NOW() - INTERVAL '14 days')`,
            [req.user.id, ids],
        );

        if (!list.length) {
            return res.json({
                notified: 0,
                skipped: ids.length,
                failed: [],
                message:
                    'No eligible students to notify right now (already notified within 14 days, no account, or email notifications disabled).',
            });
        }

        const notifiedIds = [];
        const failed = [];
        let mailOffError = null;

        await runWithConcurrency(list, 3, async (s) => {
            if (mailOffError) return;
            try {
                await sendMail({
                    to: s.email,
                    subject: 'Your progress in ' + (s.course_name || 'your course'),
                    text:
                        'Hello ' +
                        s.name +
                        ',\n\nYour current grade in ' +
                        (s.course_name || 'your course') +
                        ' is ' +
                        Math.round(num(s.grade)) +
                        '%. Your professor would like to help you stay on track.\nPlease get in touch with them or visit office hours.\n\nSmart QA',
                });
                notifiedIds.push(s.id);
            } catch (err) {
                if (err && err.code === 'MAIL_OFF') {
                    mailOffError = err;
                    return;
                }
                console.error('[mail]', err && err.message ? err.message : err);
                failed.push(s.name);
            }
        });

        if (mailOffError) return fail(res, 503, mailOffError.message, 'MAIL_OFF');

        if (notifiedIds.length) {
            await pool.query('UPDATE risk_students SET last_notified_at = NOW() WHERE id = ANY($1::int[])', [notifiedIds]);
        }

        const skipped = Math.max(0, ids.length - list.length);
        res.json({ notified: notifiedIds.length, skipped, failed });
    }),
);

router.post(
    '/risk/interventions',
    wrap(async (req, res) => {
        const body = req.body || {};
        const type = String(body.type || '');
        if (INTERVENTIONS.indexOf(type) < 0) return fail(res, 400, 'Invalid intervention type.', 'INVALID_INTERVENTION_TYPE');
        if (!isId(body.studentId)) return fail(res, 400, 'Invalid student ID.', 'INVALID_STUDENT_ID');
        const s = await one('SELECT id, name FROM risk_students WHERE id = $1 AND professor_id = $2', [body.studentId, req.user.id]);
        if (!s) return fail(res, 404, 'Student not found.', 'STUDENT_NOT_FOUND');
        const i = await one(
            `INSERT INTO interventions (professor_id, student_id, type, status) VALUES ($1, $2, $3, 'planned') RETURNING id, type, status, created_at`,
            [req.user.id, s.id, type],
        );
        res.status(201).json({ intervention: { id: i.id, student: s.name, type: i.type, status: i.status, date: i.created_at } });
    }),
);

router.put(
    '/risk/interventions/:id',
    wrap(async (req, res) => {
        const status = String((req.body && req.body.status) || '');
        if (['planned', 'done'].indexOf(status) < 0) {
            return fail(res, 400, 'Invalid intervention status.', 'INVALID_INTERVENTION_STATUS');
        }
        const updated = await one(
            `UPDATE interventions
                SET status = $1
              WHERE id = $2 AND professor_id = $3
          RETURNING id, type, status, created_at`,
            [status, req.params.id, req.user.id],
        );
        if (!updated) return fail(res, 404, 'Intervention not found.', 'INTERVENTION_NOT_FOUND');
        res.json({ intervention: updated });
    }),
);

module.exports = router;
