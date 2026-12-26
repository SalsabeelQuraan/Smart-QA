/* Smart QA - server/routes/coursesprof.js
   Courses, dashboard, recommendations, assessments, grades, attendance,
   announcements, resources and community API (mounted via professor.js at /api/professor):

     GET    /dashboard?course=<id>
     GET    /recommendations                 POST /recommendations/:id/(apply|dismiss|revert)
     POST   /courses                         PUT /courses/:id                 DELETE /courses/:id
     POST   /courses/:id/join-code
     GET    /courses/:id/students            DELETE /courses/:id/students/:uid
     PUT    /courses/:id/clos | /topics | /settings
     GET/POST /courses/:id/assessments       POST /courses/:id/assessments/preview
     PUT/DELETE /courses/:id/assessments/:aid
     GET    /courses/:id/grades              PUT /courses/:id/assessments/:aid/grades
     GET/PUT /courses/:id/attendance         GET /courses/:id/attendance/summary
     GET/POST /courses/:id/announcements
     GET/POST /courses/:id/resources         DELETE /courses/:id/resources/:rid
     GET    /courses/:id/community           POST /courses/:id/community/:pid/answers
     DELETE /courses/:id/community/:pid
*/
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const pool = require('../db');
const config = require('../config');
const { audit } = require('../middleware/auth');
const { recomputeCourse } = require('../services/courseLoad');
const { insightsFor } = require('../services/courseInsights');
const { previewAssessment } = require('../services/earlyWarning');
const {
    WEEKS,
    UPLOAD_DIR,
    looksRight,
    upload,
    fail,
    wrap,
    isId,
    applyParams,
    rows,
    one,
    mean,
    num,
    refreshRecs,
    myCourses,
    avgCurve,
    ownCourse,
    rebuildLectureSet,
} = require('./professorShared');

const router = express.Router();
applyParams(router);

const HIGH_RISK = config.scoring.risk.highThreshold;
const OVERLOAD_THRESHOLD = config.ali.overloadThreshold;
const REC_ACTIONS = { apply: 'applied', dismiss: 'dismissed', revert: 'open' };
const VALID_DAYS = [0, 1, 2, 3, 4, 5, 6];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const RES_TYPES = ['slides', 'video', 'document', 'link', 'exam'];
const sizeLabel = (b) => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB');

async function safeRefreshRecs(userId) {
    try {
        await refreshRecs(userId);
    } catch (err) {
        console.error('[recs]', err && err.message ? err.message : err);
    }
}

function isWithinTermWeeks(dateVal, termStartVal, weeks = 16) {
    const target = new Date(dateVal);
    if (Number.isNaN(target.getTime())) return false;
    if (!termStartVal) return true;
    const start = new Date(termStartVal);
    if (Number.isNaN(start.getTime())) return true;
    const termStartDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const termEndDay = new Date(termStartDay.getFullYear(), termStartDay.getMonth(), termStartDay.getDate() + weeks * 7, 23, 59, 59, 999);
    return target >= termStartDay && target <= termEndDay;
}

function cleanCredits(v, fallback = 3) {
    const n = parseInt(v, 10);
    if (!Number.isInteger(n) || n < 1 || n > 8) return fallback;
    return n;
}

function cleanRoom(v) {
    if (v == null) return null;
    const s = String(v).trim().slice(0, 40);
    return s || null;
}

function cleanSchedule(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw.slice(0, 14)) {
        if (!item || typeof item !== 'object') continue;
        const day = Number(item.day);
        const start = String(item.start || '').trim();
        const end = String(item.end || '').trim();
        const room = cleanRoom(item.room);
        if (VALID_DAYS.indexOf(day) < 0) continue;
        if (!TIME_RE.test(start) || !TIME_RE.test(end)) continue;
        out.push(room ? { day, start, end, room } : { day, start, end });
    }
    return out;
}

function courseOut(c, ins, atRisk) {
    const risk = ins && ins.prediction ? Object.assign({}, ins.prediction, { basis: 'rule-based' }) : null;
    return {
        id: c.id,
        code: c.code,
        name: c.name,
        term: c.term || '',
        termStart: c.term_start || null,
        credits: num(c.credits) || 3,
        room: c.room || '',
        schedule: Array.isArray(c.schedule) ? c.schedule : [],
        students: c.students,
        quality: c.quality,
        workload: c.workload || [],
        clos: c.clos || [],
        joinCode: c.join_code || '',
        topics: c.topics || [],
        level: c.level || null,
        sessionsPerWeek: c.sessions_per_week || 2,
        ali: ins ? ins.ali : null,
        risk: risk,
        atRisk: atRisk || 0,
    };
}

function generateJoinCode(length = 8) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(length);
    let code = '';
    for (let i = 0; i < length; i++) code += alphabet[bytes[i] % alphabet.length];
    return code;
}

router.get(
    '/dashboard',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const courses = await myCourses(uid, req.query.course);
        const curve = avgCurve(courses);
        const ins = await insightsFor(courses);
        const alerts = [];
        curve.forEach((v, i) => {
            if (v >= OVERLOAD_THRESHOLD)
                alerts.push({
                    severity: 'high',
                    title: 'Week ' + (i + 1) + ' congestion',
                    text: 'Average workload reaches ' + v + '/100 in week ' + (i + 1) + '.',
                });
        });
        courses.forEach((c) =>
            (c.clos || []).forEach((x) => {
                if (num(x.pct) < 50)
                    alerts.push({
                        severity: 'medium',
                        courseId: c.id,
                        title: x.code + ' under-assessed',
                        text: x.code + ' is only ' + Math.round(num(x.pct)) + '% covered in ' + c.code + '.',
                    });
            }),
        );

        const reco = await one(
            `SELECT title, description FROM recommendations WHERE professor_id = $1 AND status = 'open'
         ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, impact DESC LIMIT 1`,
            [uid],
        );

        const riskRows = await rows(
            `SELECT course_id, COUNT(*) FILTER (WHERE risk >= $2)::int AS n
               FROM risk_students WHERE professor_id = $1 GROUP BY course_id`,
            [uid, HIGH_RISK],
        );
        const riskOf = {};
        riskRows.forEach((r) => (riskOf[r.course_id] = r.n));
        const totalRisk = riskRows.reduce((s, r) => s + r.n, 0);

        res.json({
            term: courses[0] ? courses[0].term : '',
            courses: courses.map((c) => courseOut(c, ins[c.id], riskOf[c.id])),
            alerts: alerts.slice(0, 8),
            recommendation: reco ? { title: reco.title, text: reco.description, href: 'recommendations.html' } : null,
            atRisk: totalRisk,
        });
    }),
);

function recOut(r) {
    return {
        id: r.id,
        title: r.title,
        description: r.description,
        category: r.category,
        priority: r.priority,
        impact: r.impact,
        effort: r.effort,
        course: r.course,
        status: r.status,
        appliedAt: r.applied_at,
        effect: r.effect || {},
        actionType: r.action_type || null,
    };
}

async function baseline(uid) {
    const courses = await myCourses(uid);
    const curve = avgCurve(courses);
    const clos = [].concat.apply(
        [],
        courses.map((c) => (c.clos || []).map((x) => num(x.pct))),
    );
    const risk = await one('SELECT COUNT(*)::int AS n FROM risk_students WHERE professor_id = $1 AND risk >= $2', [uid, HIGH_RISK]);
    const b = {
        peakWorkload: Math.max.apply(null, curve.concat([0])),
        overloadWeeks: curve.filter((v) => v >= OVERLOAD_THRESHOLD).length,
        cloCoverage: Math.round(mean(clos)),
        atRisk: risk ? risk.n : 0,
    };
    Object.keys(b).forEach((k) => {
        b[k] = Math.max(0, Math.round(b[k]));
    });
    return b;
}

router.get(
    '/recommendations',
    wrap(async (req, res) => {
        const list = (await rows('SELECT * FROM recommendations WHERE professor_id = $1 ORDER BY id', [req.user.id])).map(recOut);
        const first = await one('SELECT term FROM courses WHERE professor_id = $1 ORDER BY id LIMIT 1', [req.user.id]);
        res.json({
            term: first ? first.term : '',
            recommendations: list,
            baseline: await baseline(req.user.id),
        });
    }),
);

router.post(
    '/recommendations/:id/:action',
    wrap(async (req, res) => {
        const action = req.params.action;
        if (!Object.prototype.hasOwnProperty.call(REC_ACTIONS, action)) {
            return fail(res, 404, 'Unknown action.', 'UNKNOWN_ACTION');
        }
        const status = REC_ACTIONS[action];
        let courseToRecompute = null;

        let r;
        try {
            r = await pool.tx(async (client) => {
                const rec = (
                    await client.query('SELECT * FROM recommendations WHERE id = $1 AND professor_id = $2 FOR UPDATE', [
                        req.params.id,
                        req.user.id,
                    ])
                ).rows[0];
                if (!rec) return null;

                if (rec.action_type === 'move_assessment' && rec.target_id) {
                    const ca = (
                        await client.query(
                            `SELECT ca.id, ca.course_id, ca.due_at, ca.original_due_at, c.term_start
                               FROM course_assessments ca
                               JOIN courses c ON c.id = ca.course_id
                              WHERE ca.id = $1 AND ca.professor_id = $2
                              FOR UPDATE OF ca`,
                            [rec.target_id, req.user.id],
                        )
                    ).rows[0];

                    if (ca) {
                        if (action === 'apply' && rec.status !== 'applied') {
                            const nextDue = new Date(new Date(ca.due_at).getTime() + 7 * 86400000);
                            if (!isWithinTermWeeks(nextDue, ca.term_start, WEEKS)) {
                                const err = new Error('Adjusted due date falls outside the 16-week term window.');
                                err.statusCode = 400;
                                err.errorCode = 'DUE_DATE_OUT_OF_TERM';
                                throw err;
                            }

                            await client.query(
                                `UPDATE course_assessments
                                    SET original_due_at = COALESCE(original_due_at, due_at),
                                        due_at = $1
                                  WHERE id = $2 AND professor_id = $3`,
                                [nextDue.toISOString(), ca.id, req.user.id],
                            );
                            await client.query(
                                `UPDATE assessments
                                    SET original_due_at = COALESCE(original_due_at, due_at),
                                        due_at = $1
                                  WHERE course_assessment_id = $2`,
                                [nextDue.toISOString(), ca.id],
                            );
                            courseToRecompute = ca.course_id;
                        } else if (action === 'revert' && rec.status === 'applied') {
                            if (!ca.original_due_at) {
                                const err = new Error('No original due date recorded to restore.');
                                err.statusCode = 400;
                                err.errorCode = 'MISSING_ORIGINAL_DUE_DATE';
                                throw err;
                            }

                            const restoredDue = new Date(ca.original_due_at);
                            if (!isWithinTermWeeks(restoredDue, ca.term_start, WEEKS)) {
                                const err = new Error('Original due date falls outside the 16-week term window.');
                                err.statusCode = 400;
                                err.errorCode = 'RESTORE_DATE_OUT_OF_TERM';
                                throw err;
                            }

                            await client.query(
                                `UPDATE course_assessments
                                    SET due_at = $1,
                                        original_due_at = NULL
                                  WHERE id = $2 AND professor_id = $3`,
                                [restoredDue.toISOString(), ca.id, req.user.id],
                            );
                            await client.query(
                                `UPDATE assessments
                                    SET due_at = $1,
                                        original_due_at = NULL
                                  WHERE course_assessment_id = $2`,
                                [restoredDue.toISOString(), ca.id],
                            );
                            courseToRecompute = ca.course_id;
                        }
                    }
                }

                return (
                    await client.query(
                        `UPDATE recommendations
                            SET status = $1, applied_at = CASE WHEN $1 = 'applied' THEN NOW() ELSE NULL END
                          WHERE id = $2 AND professor_id = $3 RETURNING *`,
                        [status, rec.id, req.user.id],
                    )
                ).rows[0];
            });
        } catch (err) {
            if (err && err.statusCode) {
                return fail(res, err.statusCode, err.message, err.errorCode || 'INVALID_DUE_DATE');
            }
            throw err;
        }

        if (!r) return fail(res, 404, 'Recommendation not found.', 'RECOMMENDATION_NOT_FOUND');
        if (courseToRecompute) await recomputeCourse(courseToRecompute);
        res.json({ recommendation: recOut(r) });
    }),
);

router.post(
    '/courses',
    wrap(async (req, res) => {
        const b = req.body || {};

        const code = String(b.code || '')
            .trim()
            .toUpperCase();
        const name = String(b.name || '').trim();
        const term = String(b.term || '').trim();
        const termStart = String(b.termStart || '');
        const credits = cleanCredits(b.credits, 3);
        const room = cleanRoom(b.room);
        const schedule = cleanSchedule(b.schedule);

        if (!code) return fail(res, 400, 'Please enter a course code.', 'MISSING_COURSE_CODE');
        if (!name) return fail(res, 400, 'Please enter a course name.', 'MISSING_COURSE_NAME');
        if (!term) return fail(res, 400, 'Please enter a term.', 'MISSING_TERM');

        const validStart = /^\d{4}-\d{2}-\d{2}$/.test(termStart) && !isNaN(new Date(termStart).getTime());

        if (termStart && !validStart) return fail(res, 400, 'Please choose a valid start date.', 'INVALID_START_DATE');
        if (code.length > 20 || name.length > 120 || term.length > 40) {
            return fail(res, 400, 'One of the fields is too long.', 'FIELD_TOO_LONG');
        }

        for (let i = 0; i < 5; i++) {
            const joinCode = generateJoinCode(8);
            try {
                const c = await one(
                    `INSERT INTO courses (professor_id, code, name, term, join_code, term_start, credits, room, schedule)
                     VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE), $7, $8, $9::jsonb) RETURNING *`,
                    [req.user.id, code, name, term, joinCode, validStart ? termStart : null, credits, room, JSON.stringify(schedule)],
                );
                return res.status(201).json({ course: courseOut(c, null) });
            } catch (err) {
                if (err.code !== '23505') throw err;
                if (err.constraint === 'ux_course_prof_code_term') {
                    return fail(res, 409, 'You already have this course in the same term.', 'DUPLICATE_COURSE_TERM');
                }
            }
        }
        fail(res, 500, 'Could not create the course. Please try again.', 'COURSE_CREATE_FAILED');
    }),
);

router.post(
    '/courses/:id/join-code',
    wrap(async (req, res) => {
        const courseId = Number(req.params.id);
        if (!Number.isInteger(courseId)) return fail(res, 400, 'Invalid course ID.', 'INVALID_COURSE_ID');

        const action = String((req.body && req.body.action) || 'rotate').toLowerCase();
        if (action !== 'rotate' && action !== 'disable') {
            return fail(res, 400, 'Action must be "rotate" or "disable".', 'INVALID_ACTION');
        }

        const owned = await one('SELECT id, code FROM courses WHERE id = $1 AND professor_id = $2', [courseId, req.user.id]);
        if (!owned) return fail(res, 404, 'Course not found.', 'COURSE_NOT_FOUND');

        if (action === 'disable') {
            await pool.query('UPDATE courses SET join_code = NULL WHERE id = $1 AND professor_id = $2', [courseId, req.user.id]);
            await audit(req, 'course.join_code_disable', owned.code);
            return res.json({ ok: true, joinCode: null, enabled: false });
        }

        for (let attempt = 0; attempt < 5; attempt++) {
            const nextCode = generateJoinCode(8);
            try {
                const { rows: upd } = await pool.query(
                    'UPDATE courses SET join_code = $1 WHERE id = $2 AND professor_id = $3 RETURNING join_code',
                    [nextCode, courseId, req.user.id],
                );
                await audit(req, 'course.join_code_rotate', owned.code);
                return res.json({ ok: true, joinCode: upd[0] ? upd[0].join_code : nextCode, enabled: true });
            } catch (err) {
                if (err && err.code === '23505') continue;
                throw err;
            }
        }

        return fail(res, 500, 'Could not generate a unique join code. Please try again.', 'JOIN_CODE_GENERATION_FAILED');
    }),
);

router.put(
    '/courses/:id',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const b = req.body || {};
        const name = String(b.name != null ? b.name : course.name)
            .trim()
            .slice(0, 120);
        const term = String(b.term != null ? b.term : course.term || '')
            .trim()
            .slice(0, 40);
        const rawStart = String(b.termStart != null ? b.termStart : b.term_start || '').trim();
        const validStart = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) && !isNaN(new Date(rawStart).getTime());
        if (rawStart && !validStart) return fail(res, 400, 'Please choose a valid start date.', 'INVALID_START_DATE');
        if (!name) return fail(res, 400, 'Please enter a course name.', 'MISSING_COURSE_NAME');

        const credits = b.credits != null ? cleanCredits(b.credits, num(course.credits) || 3) : num(course.credits) || 3;
        const room = b.room != null ? cleanRoom(b.room) : cleanRoom(course.room);
        const schedule = b.schedule != null ? cleanSchedule(b.schedule) : cleanSchedule(course.schedule);

        const start = validStart ? rawStart : null;
        await pool.query(
            `UPDATE courses
                SET name = $1,
                    term = $2,
                    term_start = COALESCE($3::date, term_start),
                    credits = $4,
                    room = $5,
                    schedule = $6::jsonb
              WHERE id = $7`,
            [name, term, start, credits, room, JSON.stringify(schedule), course.id],
        );
        await pool.query(
            `UPDATE enrollments
                SET name = $1,
                    term = $2,
                    term_start = COALESCE($3::date, term_start),
                    credits = $4,
                    room = $5,
                    schedule = $6::jsonb
              WHERE course_id = $7`,
            [name, term, start, credits, room, JSON.stringify(schedule), course.id],
        );
        await recomputeCourse(course.id);
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

async function removeStudentFromCourse(courseId, studentId) {
    await pool.tx(async (client) => {
        await client.query('DELETE FROM enrollments WHERE course_id = $1 AND student_id = $2', [courseId, studentId]);
        await client.query('DELETE FROM risk_students WHERE course_id = $1 AND user_id = $2', [courseId, studentId]);
        await client.query(
            `DELETE FROM attendance_records r USING attendance_sessions s
              WHERE r.session_id = s.id AND s.course_id = $1 AND r.student_id = $2`,
            [courseId, studentId],
        );
        await client.query('UPDATE courses SET students = (SELECT COUNT(*) FROM enrollments WHERE course_id = $1) WHERE id = $1', [
            courseId,
        ]);
    });
    await recomputeCourse(courseId);
}

router.get(
    '/courses/:id/students',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const students = await rows(
            `SELECT e.student_id AS "userId", u.name, u.university_id AS "universityId"
               FROM enrollments e JOIN users u ON u.id = e.student_id
              WHERE e.course_id = $1 ORDER BY u.name`,
            [course.id],
        );
        res.json({ students: students });
    }),
);

router.delete(
    '/courses/:id/students/:uid',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const uid = parseInt(req.params.uid, 10);
        if (!Number.isInteger(uid)) return fail(res, 400, 'Invalid student.', 'INVALID_STUDENT_ID');
        await removeStudentFromCourse(course.id, uid);
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.put(
    '/courses/:id/clos',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const raw = Array.isArray((req.body || {}).clos) ? req.body.clos : [];
        const clos = raw
            .map((c) => ({
                code: String(c.code || '')
                    .trim()
                    .toUpperCase()
                    .slice(0, 20),
                text: String(c.text || '')
                    .trim()
                    .slice(0, 400),
            }))
            .filter((c) => c.code && c.text)
            .slice(0, 20);
        if (!clos.length) return fail(res, 400, 'Add at least one CLO.', 'MISSING_CLOS');

        const validCodes = clos.map((c) => c.code);

        await pool.tx(async (client) => {
            await client.query('UPDATE courses SET clos = $1 WHERE id = $2', [JSON.stringify(clos), course.id]);
            await client.query(
                `UPDATE course_assessments
                    SET clos = COALESCE(
                        (SELECT jsonb_agg(elem) FROM jsonb_array_elements_text(clos) AS elem WHERE elem = ANY($2::text[])),
                        '[]'::jsonb
                    )
                  WHERE course_id = $1`,
                [course.id, validCodes],
            );
        });

        await recomputeCourse(course.id);
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.put(
    '/courses/:id/topics',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const raw = Array.isArray((req.body || {}).topics) ? req.body.topics : [];
        const topics = raw
            .map((t) => ({
                name: String(t.name || '')
                    .trim()
                    .slice(0, 120),
                week: Math.min(WEEKS, Math.max(1, parseInt(t.week, 10))) || null,
                keywords: (Array.isArray(t.keywords) ? t.keywords : [])
                    .map((k) => String(k).trim().slice(0, 40))
                    .filter(Boolean)
                    .slice(0, 10),
            }))
            .filter((t) => t.name)
            .slice(0, 40);
        if (!topics.length) {
            return fail(res, 400, 'Add at least one topic, for example: Normalization | 6', 'MISSING_TOPICS');
        }

        await pool.query(`UPDATE courses SET topics = $1, topics_source = 'manual' WHERE id = $2`, [JSON.stringify(topics), course.id]);
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.put(
    '/courses/:id/settings',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const b = req.body || {};

        const level = b.level === '' || b.level == null ? null : parseInt(b.level, 10);
        if (level !== null && !(level >= 1 && level <= 4)) {
            return fail(res, 400, 'Level must be between 1 and 4.', 'INVALID_COURSE_LEVEL');
        }
        const perWeek = parseInt(b.sessionsPerWeek, 10);
        if (!(perWeek >= 1 && perWeek <= 7)) {
            return fail(res, 400, 'Lectures per week must be between 1 and 7.', 'INVALID_SESSIONS_PER_WEEK');
        }

        await pool.query('UPDATE courses SET level = $1, sessions_per_week = $2 WHERE id = $3', [level, perWeek, course.id]);
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        res.json({ ok: true });
    }),
);

router.get(
    '/courses/:id/assessments',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        res.json({ assessments: await rows('SELECT * FROM course_assessments WHERE course_id = $1 ORDER BY due_at', [course.id]) });
    }),
);

async function cleanAssessment(course, b, excludeId) {
    const title = String(b.title || '')
        .trim()
        .slice(0, 120);
    const type = String(b.type || '');
    const due = new Date(b.dueAt);
    if (!title) return { error: 'Please enter a title.', code: 'MISSING_ASSESSMENT_TITLE' };
    if (['assignment', 'quiz', 'exam'].indexOf(type) < 0) {
        return { error: 'Type must be assignment, quiz or exam.', code: 'INVALID_ASSESSMENT_TYPE' };
    }
    if (isNaN(due.getTime())) return { error: 'Please enter a valid date (YYYY-MM-DD).', code: 'INVALID_DUE_DATE' };
    const weekIdx = Math.floor((due - new Date(course.term_start)) / (7 * 86400000));
    if (weekIdx < 0 || weekIdx >= WEEKS) {
        return { error: 'The date must fall within the 16 weeks of the term.', code: 'DUE_DATE_OUT_OF_TERM' };
    }

    const weight = Number(b.weight);
    if (isNaN(weight) || weight <= 0 || weight > 100) {
        return { error: 'Weight must be between 1 and 100.', code: 'INVALID_WEIGHT' };
    }
    const duration = Math.max(0, Math.min(300, parseInt(b.duration, 10) || 0));
    const est = b.estHours === '' || b.estHours == null ? null : Number(b.estHours);
    if (est !== null && (isNaN(est) || est <= 0 || est > 60)) {
        return { error: 'Estimated hours must be between 0 and 60.', code: 'INVALID_EST_HOURS' };
    }
    const diff = b.difficulty === '' || b.difficulty == null ? null : parseInt(b.difficulty, 10);
    if (diff !== null && !(diff >= 1 && diff <= 5)) {
        return { error: 'Difficulty must be between 1 and 5.', code: 'INVALID_DIFFICULTY' };
    }

    const known = (course.clos || []).map((c) => c.code);
    const clos = (Array.isArray(b.clos) ? b.clos : []).map((c) => String(c).trim().toUpperCase());
    if (clos.some((c) => known.indexOf(c) < 0)) {
        return { error: 'Unknown CLO. Set the course CLOs first.', code: 'UNKNOWN_CLO' };
    }

    const hasExclude = Number.isInteger(excludeId) && excludeId > 0;
    const used = hasExclude
        ? await one('SELECT COALESCE(SUM(weight), 0) AS w FROM course_assessments WHERE course_id = $1 AND id <> $2', [
              course.id,
              excludeId,
          ])
        : await one('SELECT COALESCE(SUM(weight), 0) AS w FROM course_assessments WHERE course_id = $1', [course.id]);
    if (num(used.w) + weight > 100) {
        return {
            error: 'Total weight would exceed 100% (already ' + num(used.w) + '%).',
            code: 'WEIGHT_EXCEEDS_100',
        };
    }

    return {
        value: {
            title: title,
            type: type,
            due: due,
            weight: weight,
            duration: duration,
            est: est,
            diff: diff,
            clos: clos,
            room: cleanRoom(b.room),
        },
    };
}

router.post(
    '/courses/:id/assessments/preview',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const body = req.body || {};

        const excludeId = parseInt(body.id, 10);
        const hasExclude = Number.isInteger(excludeId) && excludeId > 0;

        const c = await cleanAssessment(course, body, hasExclude ? excludeId : undefined);
        if (c.error) return fail(res, 400, c.error, c.code || 'INVALID_ASSESSMENT');
        const v = c.value;

        const list = hasExclude
            ? await rows('SELECT * FROM course_assessments WHERE course_id = $1 AND id <> $2', [course.id, excludeId])
            : await rows('SELECT * FROM course_assessments WHERE course_id = $1', [course.id]);

        const cross = await rows(
            `SELECT c.code, ca.type FROM course_assessments ca JOIN courses c ON c.id = ca.course_id
              WHERE ca.course_id <> $1
                AND ca.course_id IN (SELECT e2.course_id FROM enrollments e2 WHERE e2.course_id IS NOT NULL
                                      AND e2.student_id IN (SELECT student_id FROM enrollments WHERE course_id = $1))
                AND ca.due_at BETWEEN $2::timestamptz - INTERVAL '48 hours' AND $2::timestamptz + INTERVAL '48 hours'`,
            [course.id, v.due],
        );
        const ins = (await insightsFor([course]))[course.id];
        const draft = {
            id: hasExclude ? excludeId : 0,
            title: v.title,
            type: v.type,
            due_at: v.due,
            weight: v.weight,
            est_hours: v.est,
            difficulty: v.diff,
        };
        res.json(previewAssessment({ course: course, list: list, draft: draft, cross: cross, inputs: ins.inputs }));
    }),
);

router.post(
    '/courses/:id/assessments',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const c = await cleanAssessment(course, req.body || {});
        if (c.error) return fail(res, 400, c.error, c.code || 'INVALID_ASSESSMENT');
        const v = c.value;

        const a = await pool.tx(async (client) => {
            const row = (
                await client.query(
                    `INSERT INTO course_assessments (course_id, professor_id, title, type, due_at, weight, duration, clos, est_hours, difficulty, room)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
                    [course.id, req.user.id, v.title, v.type, v.due, v.weight, v.duration, JSON.stringify(v.clos), v.est, v.diff, v.room],
                )
            ).rows[0];
            await client.query(
                `INSERT INTO assessments (student_id, enrollment_id, title, type, due_at, status, weight, duration, est_hours, topics, course_assessment_id, room)
                 SELECT e.student_id, e.id, ca.title, ca.type, ca.due_at, 'upcoming', ca.weight, ca.duration, ca.est_hours, '[]', ca.id, ca.room
                 FROM enrollments e JOIN course_assessments ca ON ca.course_id = e.course_id WHERE ca.id = $1`,
                [row.id],
            );
            return row;
        });
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        await recomputeCourse(course.id);
        await safeRefreshRecs(req.user.id);
        res.status(201).json({ assessment: a });
    }),
);

router.put(
    '/courses/:id/assessments/:aid',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const aid = parseInt(req.params.aid, 10);
        const existing = await one('SELECT * FROM course_assessments WHERE id = $1 AND course_id = $2', [aid, course.id]);
        if (!existing) return fail(res, 404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');

        const rawBody = req.body || {};
        const mergedBody = Object.assign({}, rawBody, {
            estHours: rawBody.estHours !== undefined ? rawBody.estHours : existing.est_hours,
            difficulty: rawBody.difficulty !== undefined ? rawBody.difficulty : existing.difficulty,
            duration: rawBody.duration !== undefined ? rawBody.duration : existing.duration,
            room: rawBody.room !== undefined ? rawBody.room : existing.room,
            clos: rawBody.clos !== undefined ? rawBody.clos : existing.clos,
        });

        const c = await cleanAssessment(course, mergedBody, aid);
        if (c.error) return fail(res, 400, c.error, c.code || 'INVALID_ASSESSMENT');
        const v = c.value;

        await pool.tx(async (client) => {
            await client.query(
                `UPDATE course_assessments
                    SET title=$1, type=$2, due_at=$3, weight=$4, duration=$5, clos=$6, est_hours=$7, difficulty=$8, room=$9
                  WHERE id=$10 AND course_id=$11`,
                [v.title, v.type, v.due, v.weight, v.duration, JSON.stringify(v.clos), v.est, v.diff, v.room, aid, course.id],
            );
            await client.query(
                'UPDATE assessments SET title=$1, type=$2, due_at=$3, weight=$4, duration=$5, est_hours=$6, room=$7 WHERE course_assessment_id=$8',
                [v.title, v.type, v.due, v.weight, v.duration, v.est, v.room, aid],
            );
        });
        await recomputeCourse(course.id);
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.delete(
    '/courses/:id/assessments/:aid',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const r = await pool.query('DELETE FROM course_assessments WHERE id = $1 AND course_id = $2', [
            parseInt(req.params.aid, 10) || 0,
            course.id,
        ]);
        if (!r.rowCount) return fail(res, 404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
        await pool.query(
            `UPDATE enrollments SET components = '[]'::jsonb
            WHERE course_id = $1
                AND NOT EXISTS (SELECT 1 FROM course_assessments WHERE course_id = $1)`,
            [course.id],
        );
        await recomputeCourse(course.id);
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.get(
    '/courses/:id/grades',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const students = await rows(
            `SELECT e.student_id AS "userId", u.name, u.university_id AS "universityId"
         FROM enrollments e JOIN users u ON u.id = e.student_id
         WHERE e.course_id = $1 ORDER BY u.name`,
            [course.id],
        );
        const assessments = await rows(
            'SELECT id, title, type, weight, due_at AS "dueAt" FROM course_assessments WHERE course_id = $1 ORDER BY due_at',
            [course.id],
        );
        const scores = await rows(
            `SELECT a.student_id AS "studentId", a.course_assessment_id AS "assessmentId", a.score
         FROM assessments a JOIN enrollments e ON e.id = a.enrollment_id
         WHERE e.course_id = $1 AND a.course_assessment_id IS NOT NULL AND a.score IS NOT NULL`,
            [course.id],
        );
        res.json({
            students: students,
            assessments: assessments,
            scores: scores.map((s) => ({ studentId: s.studentId, assessmentId: s.assessmentId, score: num(s.score) })),
        });
    }),
);

router.put(
    '/courses/:id/assessments/:aid/grades',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const aid = parseInt(req.params.aid, 10);
        const ca = await one('SELECT id FROM course_assessments WHERE id = $1 AND course_id = $2', [aid, course.id]);
        if (!ca) return fail(res, 404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');

        const list = Array.isArray((req.body || {}).scores) ? req.body.scores : [];
        if (!list.length) return fail(res, 400, 'No scores were sent.', 'NO_SCORES_SENT');

        const clean = [];
        for (const s of list) {
            const sid = parseInt(s.studentId, 10);
            const empty = s.score === null || s.score === undefined || s.score === '';
            const score = empty ? null : Number(s.score);
            if (!Number.isInteger(sid)) return fail(res, 400, 'Invalid student.', 'INVALID_STUDENT_ID');
            if (score !== null && (isNaN(score) || score < 0 || score > 100)) {
                return fail(res, 400, 'Scores must be between 0 and 100.', 'INVALID_SCORE');
            }
            clean.push({ sid: sid, score: score });
        }

        await pool.tx(async (client) => {
            for (const s of clean) {
                await client.query(
                    `UPDATE assessments a SET score = $1, status = $2
                 FROM enrollments e
                 WHERE a.enrollment_id = e.id AND e.course_id = $3 AND a.course_assessment_id = $4 AND a.student_id = $5`,
                    [s.score, s.score === null ? 'upcoming' : 'done', course.id, aid, s.sid],
                );
            }
        });
        await recomputeCourse(course.id);
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true, updated: clean.length });
    }),
);

router.get(
    '/courses/:id/attendance',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))
            ? req.query.date
            : (await one('SELECT CURRENT_DATE::text AS d')).d;

        const students = await rows(
            `SELECT e.student_id AS "userId", u.name, u.university_id AS "universityId", r.present
         FROM enrollments e JOIN users u ON u.id = e.student_id
         LEFT JOIN attendance_sessions s ON s.course_id = e.course_id AND s.held_on = $2::date
         LEFT JOIN attendance_records r ON r.session_id = s.id AND r.student_id = e.student_id
         WHERE e.course_id = $1 ORDER BY u.name`,
            [course.id, date],
        );
        const n = await one('SELECT COUNT(*)::int AS n FROM attendance_sessions WHERE course_id = $1', [course.id]);

        res.json({
            date: date,
            sessions: num(n && n.n),
            students: students.map((s) => ({
                userId: s.userId,
                name: s.name,
                universityId: s.universityId,
                present: s.present == null ? true : s.present,
            })),
        });
    }),
);

router.get(
    '/courses/:id/attendance/summary',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;

        const sessions = await rows(
            `SELECT s.id, s.held_on::text AS date,
                    COUNT(r.student_id)::int AS recorded,
                    COUNT(*) FILTER (WHERE r.present)::int AS present
               FROM attendance_sessions s
               LEFT JOIN attendance_records r ON r.session_id = s.id
              WHERE s.course_id = $1
              GROUP BY s.id, s.held_on
              ORDER BY s.held_on DESC`,
            [course.id],
        );

        const totalSessions = sessions.length;
        const students = await rows(
            `SELECT e.student_id AS "userId", u.name, u.university_id AS "universityId",
                    COUNT(r.session_id) FILTER (WHERE r.present)::int AS "presentCount",
                    COUNT(r.session_id) FILTER (WHERE r.present IS NOT TRUE AND r.session_id IS NOT NULL)::int AS "absentCount"
               FROM enrollments e
               JOIN users u ON u.id = e.student_id
               LEFT JOIN attendance_sessions s ON s.course_id = e.course_id
               LEFT JOIN attendance_records r ON r.session_id = s.id AND r.student_id = e.student_id
              WHERE e.course_id = $1
              GROUP BY e.student_id, u.name, u.university_id
              ORDER BY u.name`,
            [course.id],
        );

        res.json({
            totalSessions: totalSessions,
            sessions: sessions,
            students: students.map((s) => {
                const denom = totalSessions || s.presentCount + s.absentCount;
                return {
                    userId: s.userId,
                    name: s.name,
                    universityId: s.universityId,
                    present: s.presentCount,
                    absent: s.absentCount,
                    total: denom,
                    rate: denom ? Math.round((s.presentCount / denom) * 100) : 100,
                };
            }),
        });
    }),
);

router.put(
    '/courses/:id/attendance',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const b = req.body || {};
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) return fail(res, 400, 'Please choose a valid date.', 'INVALID_DATE');
        const list = Array.isArray(b.records) ? b.records : [];
        if (!list.length) return fail(res, 400, 'No students were sent.', 'NO_STUDENTS_SENT');
        if (list.some((r) => !isId(r.studentId))) return fail(res, 400, 'Invalid student.', 'INVALID_STUDENT_ID');

        await pool.tx(async (client) => {
            const s = (
                await client.query(
                    `INSERT INTO attendance_sessions (course_id, held_on) VALUES ($1, $2)
             ON CONFLICT (course_id, held_on) DO UPDATE SET held_on = EXCLUDED.held_on RETURNING id`,
                    [course.id, b.date],
                )
            ).rows[0];
            for (const r of list) {
                await client.query(
                    `INSERT INTO attendance_records (session_id, student_id, present)
                 SELECT $1::int, e.student_id, $3::boolean FROM enrollments e WHERE e.course_id = $4 AND e.student_id = $2::int
                 ON CONFLICT (session_id, student_id) DO UPDATE SET present = EXCLUDED.present`,
                    [s.id, r.studentId, !!r.present, course.id],
                );
            }
        });
        await recomputeCourse(course.id);
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.get(
    '/courses/:id/announcements',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const list = await rows(
            `SELECT title, text, MIN(created_at) AS "createdAt", COUNT(*)::int AS recipients
               FROM student_announcements
              WHERE course_id = $1 AND student_id IN (SELECT student_id FROM enrollments WHERE course_id = $1)
              GROUP BY title, text, date_trunc('minute', created_at)
              ORDER BY 3 DESC LIMIT 50`,
            [course.id],
        );
        res.json({ announcements: list });
    }),
);

router.post(
    '/courses/:id/announcements',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const title = String((req.body || {}).title || '')
            .trim()
            .slice(0, 120);
        const text = String((req.body || {}).text || '')
            .trim()
            .slice(0, 1000);
        if (!title) return fail(res, 400, 'Please enter a title.', 'MISSING_ANNOUNCEMENT_TITLE');
        const r = await pool.query(
            `INSERT INTO student_announcements (student_id, course_id, course, title, text)
         SELECT e.student_id, $1::int, $2::text, $3::text, $4::text FROM enrollments e WHERE e.course_id = $1`,
            [course.id, course.code, title, text],
        );
        if (!r.rowCount) {
            return fail(res, 400, 'No students have joined this course yet.', 'NO_ENROLLED_STUDENTS');
        }
        res.status(201).json({ sent: r.rowCount });
    }),
);

router.get(
    '/courses/:id/resources',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        res.json({
            resources: await rows(
                'SELECT id, title, type, url, week, size FROM resources WHERE course_id = $1 AND professor_id = $2 ORDER BY added_at DESC',
                [course.id, req.user.id],
            ),
        });
    }),
);

router.post(
    '/courses/:id/resources',
    upload.single('file'),
    wrap(async (req, res) => {
        const drop = () => {
            if (req.file) fs.unlink(req.file.path, () => {});
        };
        const course = await ownCourse(req, res);
        if (!course) return drop();

        if (req.file && !looksRight(req.file)) {
            drop();
            return fail(res, 400, 'The file content does not match its type.', 'FILE_CONTENT_MISMATCH');
        }

        const b = req.body || {};
        const title = String(b.title || '')
            .trim()
            .slice(0, 150);
        const type = String(b.type || '');
        const url = String(b.url || '').trim();
        if (!title) {
            drop();
            return fail(res, 400, 'Please enter a title.', 'MISSING_RESOURCE_TITLE');
        }
        if (RES_TYPES.indexOf(type) < 0) {
            drop();
            return fail(res, 400, 'Invalid resource type.', 'INVALID_RESOURCE_TYPE');
        }
        if (url && !/^https?:\/\//i.test(url)) {
            drop();
            return fail(res, 400, 'The link must start with http:// or https://', 'INVALID_URL');
        }
        if (!url && !req.file) {
            return fail(res, 400, 'Choose a PDF, Word or PowerPoint file (max 20 MB), or enter a link.', 'MISSING_FILE_OR_URL');
        }

        await pool.query(
            `INSERT INTO resources (course, course_id, type, title, description, url, file_path, week, size, duration, professor_id)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
                course.code,
                course.id,
                type,
                title,
                String(b.description || '')
                    .trim()
                    .slice(0, 300) || null,
                url || null,
                req.file ? req.file.filename : null,
                parseInt(b.week, 10) || null,
                req.file ? sizeLabel(req.file.size) : null,
                parseInt(b.duration, 10) || 0,
                req.user.id,
            ],
        );
        res.status(201).json({ ok: true });
    }),
);

router.delete(
    '/courses/:id/resources/:rid',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const r = await one('DELETE FROM resources WHERE id = $1 AND course_id = $2 AND professor_id = $3 RETURNING file_path', [
            req.params.rid,
            course.id,
            req.user.id,
        ]);
        if (!r) return fail(res, 404, 'Resource not found.', 'RESOURCE_NOT_FOUND');
        if (r.file_path) fs.unlink(path.join(UPLOAD_DIR, path.basename(r.file_path)), () => {});
        res.json({ ok: true });
    }),
);

router.delete(
    '/courses/:id',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const files = await pool.tx(async (client) => {
            await client.query('DELETE FROM risk_students WHERE course_id = $1', [course.id]);
            await client.query('DELETE FROM student_announcements WHERE course_id = $1', [course.id]);
            await client.query('DELETE FROM enrollments WHERE course_id = $1', [course.id]);
            const d = await client.query('DELETE FROM documents WHERE course_id = $1 RETURNING file_path', [course.id]);
            const f = await client.query('DELETE FROM resources WHERE course_id = $1 RETURNING file_path', [course.id]);
            await client.query('DELETE FROM courses WHERE id = $1', [course.id]);
            return f.rows.concat(d.rows);
        });
        files.forEach((f) => {
            if (f.file_path) fs.unlink(path.join(UPLOAD_DIR, path.basename(f.file_path)), () => {});
        });
        await audit(req, 'course.delete', course.code);
        await safeRefreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.get(
    '/courses/:id/community',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        res.json({
            posts: await rows(
                `SELECT p.id, p.parent_id AS "parentId", p.kind, p.title, p.body, p.url, p.created_at AS "createdAt",
                        u.name AS author, u.role AS "authorRole"
                    FROM community_posts p JOIN users u ON u.id = p.author_id
                    WHERE p.course_id = $1 ORDER BY p.created_at DESC LIMIT 200`,
                [course.id],
            ),
        });
    }),
);

router.post(
    '/courses/:id/community/:pid/answers',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const parent = await one('SELECT id, title FROM community_posts WHERE id = $1 AND course_id = $2', [req.params.pid, course.id]);
        if (!parent) return fail(res, 404, 'Post not found.', 'POST_NOT_FOUND');

        const body = String((req.body && (req.body.body || req.body.text)) || '')
            .trim()
            .slice(0, 2000);
        if (!body) return fail(res, 400, 'Please enter an answer.', 'MISSING_ANSWER_BODY');

        const inserted = await one(
            `INSERT INTO community_posts (course_code, course_id, author_id, kind, parent_id, title, body)
            VALUES ($1, $2, $3, 'answer', $4, $5, $6)
            RETURNING id, parent_id AS "parentId", kind, title, body, url, created_at AS "createdAt"`,
            [course.code, course.id, req.user.id, parent.id, parent.title || '', body],
        );

        const author = await one('SELECT name, role FROM users WHERE id = $1', [req.user.id]);
        res.status(201).json({
            answer: Object.assign({}, inserted, {
                author: (author && author.name) || 'Professor',
                authorRole: (author && author.role) || 'professor',
            }),
        });
    }),
);

router.delete(
    '/courses/:id/community/:pid',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const r = await pool.query('DELETE FROM community_posts WHERE id = $1 AND course_id = $2', [req.params.pid, course.id]);
        if (!r.rowCount) return fail(res, 404, 'Post not found.', 'POST_NOT_FOUND');
        res.json({ ok: true });
    }),
);

module.exports = router;
module.exports.removeStudentFromCourse = removeStudentFromCourse;
