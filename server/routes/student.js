/* Smart QA - server/routes/student.js
   Student API, mounted at /api/student (student role only):

     GET  /dashboard
     GET  /courses?term=<term>                PUT  /courses/:id/components
     GET  /exams
     GET  /grades?term=<term>
     GET  /achievements
     GET  /resources                       POST /resources/:id/(view|save|complete)
     GET  /resources/:id/download
     GET  /planner                         POST /planner/tasks
     PUT  /planner/tasks/:id               DELETE /planner/tasks/:id

   Requires: npm i express pg
   Mounted in app.js:
     const auth = require('./routes/auth');
     app.use('/api/student', auth.requireAuth, auth.requireRole('student'), require('./routes/student'));
   Every query is filtered by student_id = req.user.id, so a student only sees their own data.
*/
const express = require('express');
const path = require('path');
const fs = require('fs');
const pool = require('../db');
const config = require('../config');
const { recomputeCourse } = require('../services/courseLoad');
const { refreshBadges } = require('../services/badges');
const { removeStudentFromCourse } = require('./professor');
const { requireVerifiedEmail } = require('../middleware/auth');
const { SCALE, pointsOf } = require('../services/grading');

const router = express.Router();
router.param('id', (req, res, next, v) => (/^\d+$/.test(v) ? next() : fail(res, 400, 'Invalid id.', 'INVALID_ID')));
const WEEKS = 16;
const UPLOAD_DIR = config.uploads.dir;
const TASK_TYPES = ['study', 'deadline', 'exam'];
const DEFAULT_COMPONENTS = [];

function fail(res, status, message, code = 'STUDENT_ERROR') {
    return res.status(status).json({ message, code });
}

const wrap = (fn) => (req, res) =>
    fn(req, res).catch((err) => {
        if (err && (err.code === '22P02' || err.code === '22003')) return fail(res, 400, 'Invalid input.', 'INVALID_INPUT');
        console.error('[student]', err);
        fail(res, 500, 'Server error. Please try again.', 'SERVER_ERROR');
    });

const rows = (text, params) => pool.query(text, params).then((r) => r.rows);
const one = (text, params) => pool.query(text, params).then((r) => r.rows[0] || null);

const num = (v) => Number(v) || 0;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const sum = (a) => a.reduce((s, v) => s + num(v), 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);

function pad2(n) {
    return n < 10 ? '0' + n : String(n);
}

function localIso(d) {
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '';
    return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
}

function startOfTodayLocal() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseDayLocal(val) {
    const iso = localIso(val);
    if (!iso) return new Date(NaN);
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function isSafeHttpUrl(raw) {
    try {
        const u = new URL(String(raw || '').trim());
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

async function getEnrollmentByParam(uid, param) {
    if (!param) return null;
    return one(
        `SELECT * FROM enrollments WHERE student_id = $1 AND (id::text = $2 OR code = $2) ORDER BY term_start DESC NULLS LAST LIMIT 1`,
        [uid, String(param)],
    );
}

async function resolveTerm(uid, requested) {
    const list = await rows(
        `SELECT term, MAX(term_start) AS s FROM enrollments WHERE student_id = $1
         GROUP BY term ORDER BY s DESC NULLS LAST, term DESC`,
        [uid],
    );
    const terms = list.map((r) => r.term);
    const term = requested && terms.indexOf(requested) >= 0 ? requested : terms[0] || '';
    return { terms: terms, term: term };
}

function currentWeek(start) {
    if (!start) return 0;
    return clamp(Math.floor((Date.now() - new Date(start).getTime()) / (7 * 86400000)) + 1, 1, WEEKS);
}

function comps(e) {
    return (e.components || []).map((x) => {
        const label = x.name || x.title || '';
        return {
            name: label,
            title: label,
            weight: num(x.weight),
            score: x.score != null && x.score !== '' ? num(x.score) : null,
        };
    });
}
function currentPct(e) {
    const graded = comps(e).filter((x) => x.score != null);
    const w = sum(graded.map((x) => x.weight));
    return w ? sum(graded.map((x) => x.weight * x.score)) / w : null;
}

async function enrollments(uid, term) {
    return rows('SELECT * FROM enrollments WHERE student_id = $1 AND term = $2 ORDER BY code', [uid, term]);
}

async function assessments(uid, term) {
    return rows(
        `SELECT a.*, e.code AS course_code FROM assessments a
         JOIN enrollments e ON e.id = a.enrollment_id
         WHERE a.student_id = $1 AND e.term = $2 ORDER BY a.due_at`,
        [uid, term],
    );
}

function deadlineOut(a) {
    return {
        id: a.id,
        course: a.course_code,
        title: a.title,
        due: a.due_at,
        type: a.type,
        hours: num(a.est_hours) || undefined,
    };
}

function upcomingOnly(list) {
    const now = startOfTodayLocal();
    return list.filter((a) => a.status !== 'done' && parseDayLocal(a.due_at) >= now);
}

function overdueOnly(list) {
    const now = startOfTodayLocal();
    return list.filter((a) => a.status !== 'done' && parseDayLocal(a.due_at) < now);
}

function examOut(a) {
    return {
        id: a.id,
        title: a.title,
        course: a.course_code,
        type: a.type,
        date: a.due_at,
        weight: num(a.weight),
        duration: num(a.duration),
        hours: num(a.est_hours) || undefined,
        room: a.room || '',
        readiness: a.readiness != null ? num(a.readiness) : null,
        topics: a.topics || [],
        score: a.score != null ? num(a.score) : null,
        classAvg: a.class_avg != null ? num(a.class_avg) : null,
    };
}

router.get(
    '/dashboard',
    wrap(async (req, res) => {
        const uid = req.user.id;
        refreshBadges(uid).catch((err) => console.error('[badges]', err));
        const { term } = await resolveTerm(uid, req.query.term || null);
        const list = await enrollments(uid, term);
        const week = list[0] ? currentWeek(list[0].term_start) : 0;
        const all = await assessments(uid, term);

        const perWeek = [];
        for (let w = 1; w <= week; w++) {
            const scores = all
                .filter(
                    (a) =>
                        a.status === 'done' &&
                        a.score != null &&
                        list[0] &&
                        Math.floor((new Date(a.due_at) - new Date(list[0].term_start)) / (7 * 86400000)) + 1 === w,
                )
                .map((a) => num(a.score));
            perWeek.push(scores.length ? Math.round(mean(scores)) : null);
        }
        const first = perWeek.filter((v) => v != null)[0];
        let last = first;
        const trend =
            first == null
                ? []
                : perWeek.map((v) => {
                      if (v != null) last = v;
                      return last;
                  });

        const achievements = await rows(
            `SELECT id, name, icon, points, earned_at FROM student_badges
         WHERE student_id = $1 AND (earned_at IS NOT NULL OR current >= target)
         ORDER BY earned_at DESC NULLS LAST LIMIT 3`,
            [uid],
        );

        res.json({
            term: term,
            week: week,
            courses: list.map((e) => {
                const g = currentPct(e);
                return {
                    id: e.id,
                    code: e.code,
                    name: e.name,
                    progress: e.progress != null ? num(e.progress) : Math.round((week / WEEKS) * 100),
                    grade: g != null ? Math.round(g * 10) / 10 : null,
                    hoursPerWeek: num(e.hours_per_week),
                    workload: e.workload || [],
                };
            }),
            trend: trend,
            deadlines: upcomingOnly(all).slice(0, 20).map(deadlineOut),
            achievements: achievements.map((b) => ({ id: b.id, name: b.name, icon: b.icon, points: b.points, earnedAt: b.earned_at })),
        });
    }),
);

router.get(
    '/courses',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const { terms, term } = await resolveTerm(uid, req.query.term);
        const list = await enrollments(uid, term);
        const all = await assessments(uid, term);

        const courseIds = list.map((e) => e.course_id).filter(Boolean);
        const attByCourse = {};
        const profAssessByCourse = new Set();

        if (courseIds.length) {
            const attRows = await rows(
                `SELECT s.course_id,
                        COUNT(DISTINCT s.id)::int AS sessions,
                        COUNT(r.session_id) FILTER (WHERE r.present)::int AS present,
                        COUNT(r.session_id) FILTER (WHERE r.present IS NOT TRUE AND r.session_id IS NOT NULL)::int AS absences
                   FROM attendance_sessions s
                   LEFT JOIN attendance_records r ON r.session_id = s.id AND r.student_id = $1
                  WHERE s.course_id = ANY($2::int[])
                  GROUP BY s.course_id`,
                [uid, courseIds],
            );
            attRows.forEach((row) => {
                const total = row.sessions || row.present + row.absences;
                attByCourse[row.course_id] = {
                    sessions: row.sessions,
                    present: row.present,
                    absences: row.absences,
                    rate: total ? Math.round((row.present / total) * 100) : 100,
                };
            });

            const caRows = await rows(`SELECT DISTINCT course_id FROM course_assessments WHERE course_id = ANY($1::int[])`, [courseIds]);
            caRows.forEach((r) => profAssessByCourse.add(r.course_id));
        }

        const announcements = await rows(
            `SELECT id, course, title, text, created_at AS date FROM student_announcements
         WHERE student_id = $1 ORDER BY created_at DESC LIMIT 20`,
            [uid],
        );

        res.json({
            terms: terms,
            term: term,
            courses: list.map((e) => {
                const g = currentPct(e);
                const att =
                    e.course_id && attByCourse[e.course_id]
                        ? attByCourse[e.course_id]
                        : { sessions: 0, present: 0, absences: 0, rate: 100 };
                const componentsEditable = !(e.course_id && profAssessByCourse.has(e.course_id));
                return {
                    id: e.id,
                    courseId: e.course_id,
                    code: e.code,
                    name: e.name,
                    professor: e.professor || '',
                    credits: num(e.credits),
                    room: e.room || '',
                    progress: e.progress != null ? num(e.progress) : Math.round((currentWeek(e.term_start) / WEEKS) * 100),
                    grade: g != null ? Math.round(g * 10) / 10 : null,
                    status: e.status,
                    description: e.description || '',
                    schedule: e.schedule || [],
                    clos: e.clos || [],
                    components: comps(e),
                    componentsEditable: componentsEditable,
                    attendanceRate: att.rate,
                    absencesCount: att.absences,
                    sessionsCount: att.sessions,
                };
            }),
            deadlines: upcomingOnly(all).map(deadlineOut),
            overdue: overdueOnly(all).map(deadlineOut),
            announcements: announcements,
        });
    }),
);

router.put(
    '/courses/:id/components',
    wrap(async (req, res) => {
        const enrollment = await one('SELECT * FROM enrollments WHERE id = $1 AND student_id = $2', [req.params.id, req.user.id]);
        if (!enrollment) return fail(res, 404, 'Course not found.', 'COURSE_NOT_FOUND');

        if (enrollment.course_id) {
            const locked = await one('SELECT 1 FROM course_assessments WHERE course_id = $1 LIMIT 1', [enrollment.course_id]);
            if (locked) {
                return fail(res, 409, 'Assessment components are managed by the professor for this course.', 'COMPONENTS_LOCKED');
            }
        }

        const raw = Array.isArray((req.body || {}).components) ? req.body.components : [];
        if (!raw.length) return fail(res, 400, 'Please add at least one component.', 'EMPTY_COMPONENTS');

        const clean = [];
        let totalWeight = 0;
        for (const item of raw) {
            const name = String((item && (item.name || item.title)) || '')
                .trim()
                .slice(0, 80);
            const weight = Number(item && item.weight);
            if (!name) return fail(res, 400, 'Each component needs a name.', 'MISSING_COMPONENT_NAME');
            if (!Number.isFinite(weight) || weight <= 0 || weight > 100) {
                return fail(res, 400, 'Each component weight must be between 1 and 100.', 'INVALID_COMPONENT_WEIGHT');
            }
            const hasScore = item && item.score !== null && item.score !== undefined && item.score !== '';
            const score = hasScore ? Number(item.score) : null;
            if (hasScore && (!Number.isFinite(score) || score < 0 || score > 100)) {
                return fail(res, 400, 'Scores must be between 0 and 100.', 'INVALID_SCORE');
            }
            totalWeight += weight;
            clean.push({ name: name, title: name, weight: weight, score: score });
        }

        if (Math.round(totalWeight * 100) / 100 > 100) {
            return fail(res, 400, 'Total component weight cannot exceed 100%.', 'WEIGHT_EXCEEDS_100');
        }

        await pool.query('UPDATE enrollments SET components = $1 WHERE id = $2 AND student_id = $3', [
            JSON.stringify(clean),
            enrollment.id,
            req.user.id,
        ]);
        const pct = currentPct({ components: clean });
        res.json({ ok: true, components: clean, grade: pct != null ? Math.round(pct * 10) / 10 : null });
    }),
);

router.get(
    '/exams',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const { term } = await resolveTerm(uid, req.query.term || null);
        const list = await enrollments(uid, term);
        const graded = (await assessments(uid, term)).filter((a) => a.type === 'exam' || a.type === 'quiz');

        const upcoming = upcomingOnly(graded);
        const overdue = overdueOnly(graded);
        const past = graded.filter((a) => a.status === 'done');

        const clos = [];
        list.forEach((e) =>
            (e.clos || []).forEach((x) => clos.push({ code: x.code, course: e.code, text: x.text || '', pct: num(x.pct) })),
        );

        res.json({
            term: term,
            courses: list.map((e) => ({ id: e.id, code: e.code, name: e.name })),
            upcoming: upcoming.map(examOut),
            overdue: overdue.map(examOut),
            past: past.map(examOut),
            topics: [],
            clos: clos,
            tips: [],
        });
    }),
);

router.get(
    '/grades',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const { terms, term } = await resolveTerm(uid, req.query.term);
        const list = await enrollments(uid, term);

        const all = await rows('SELECT term, term_start, credits, components FROM enrollments WHERE student_id = $1', [uid]);
        const byTerm = {};
        all.forEach((e) => {
            const p = currentPct(e);
            if (p == null) return;
            const cr = num(e.credits) || 3;
            const t = (byTerm[e.term] = byTerm[e.term] || { s: e.term_start, pts: 0, cr: 0 });
            t.pts += pointsOf(p) * cr;
            t.cr += cr;
        });

        const gpaHistory = Object.keys(byTerm)
            .sort((a, b) => String(byTerm[a].s || '').localeCompare(String(byTerm[b].s || '')))
            .map((k) => ({
                term: k,
                gpa: byTerm[k].cr ? Math.round((byTerm[k].pts / byTerm[k].cr) * 100) / 100 : null,
                credits: byTerm[k].cr,
            }));

        res.json({
            terms: terms,
            term: term,
            scale: SCALE,
            gpaHistory: gpaHistory,
            courses: list.map((e) => ({
                id: e.id,
                code: e.code,
                name: e.name,
                credits: num(e.credits),
                classAvg: e.class_avg != null ? num(e.class_avg) : null,
                trend: num(e.trend),
                components: comps(e),
                clos: e.clos || [],
            })),
        });
    }),
);

function firstName(full) {
    const p = String(full || '')
        .trim()
        .split(/\s+/);
    return p.length > 1 ? p[0] + ' ' + p[p.length - 1].charAt(0) + '.' : p[0] || 'Student';
}

router.get(
    '/achievements',
    wrap(async (req, res) => {
        const uid = req.user.id;
        refreshBadges(uid).catch((err) => console.error('[badges]', err));
        const { term } = await resolveTerm(uid, req.query.term || null);
        const today = startOfTodayLocal();
        const badges = await rows('SELECT * FROM student_badges WHERE student_id = $1 ORDER BY id', [uid]);
        const start = new Date(today);
        start.setDate(start.getDate() - start.getDay() - (WEEKS - 1) * 7);
        const days = await rows('SELECT day, level FROM study_days WHERE student_id = $1 AND day >= $2', [uid, localIso(start)]);
        const level = {};
        days.forEach((d) => {
            level[localIso(d.day)] = num(d.level);
        });
        const streak = [];
        for (let w = 0; w < WEEKS; w++) {
            const row = [];
            for (let d = 0; d < 7; d++) {
                const date = new Date(start);
                date.setDate(start.getDate() + w * 7 + d);
                row.push(date > today ? null : level[localIso(date)] || 0);
            }
            streak.push(row);
        }

        const all = await rows(
            `SELECT u.id, u.name, COALESCE(SUM(b.points) FILTER (WHERE b.earned_at IS NOT NULL OR b.current >= b.target), 0)::int AS points
         FROM users u LEFT JOIN student_badges b ON b.student_id = u.id
        WHERE u.role = 'student'
          AND (u.id = $1 OR COALESCE(u.preferences->>'leaderboard', 'false') = 'true')
          AND u.id IN (
            SELECT e2.student_id FROM enrollments e2
             WHERE e2.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND course_id IS NOT NULL))
         GROUP BY u.id ORDER BY points DESC, u.id ASC`,
            [uid],
        );

        const rank = all.findIndex((r) => r.id === uid) + 1;
        const top = all.slice(0, 10);

        const meRow = all.find((r) => r.id === uid);
        const myPoints = meRow
            ? meRow.points
            : num(
                  (
                      await one(
                          `SELECT COALESCE(SUM(points) FILTER (WHERE earned_at IS NOT NULL OR current >= target), 0)::int AS points
                         FROM student_badges WHERE student_id = $1`,
                          [uid],
                      )
                  )?.points,
              );

        const others = top.filter((r) => r.id !== uid).map((r) => ({ name: firstName(r.name), points: r.points }));
        const combined = others.concat([{ name: 'You', points: myPoints, you: true }]).sort((a, b) => b.points - a.points);
        const leaderboard = combined.slice(0, 5);
        if (!leaderboard.some((item) => item.you)) {
            leaderboard[leaderboard.length - 1] = { name: 'You', points: myPoints, you: true };
        }

        res.json({
            term: term,
            badges: badges.map((b) => ({
                id: b.id,
                name: b.name,
                description: b.description,
                category: b.category,
                icon: b.icon,
                points: b.points,
                current: b.current,
                target: b.target,
                earnedAt: b.earned_at,
            })),
            streak: streak,
            leaderboard: leaderboard,
            rank: rank || 1,
            totalStudents: Math.max(all.length, 1),
        });
    }),
);

const RES_SELECT = `
    SELECT r.*, COALESCE(s.saved, FALSE) AS saved, COALESCE(s.completed, FALSE) AS completed, s.viewed_at
    FROM resources r
    LEFT JOIN student_resource_state s ON s.resource_id = r.id AND s.student_id = $1
    WHERE r.course_id IN (SELECT course_id FROM enrollments WHERE student_id = $1 AND course_id IS NOT NULL)`;

router.get(
    '/resources',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const list = await rows(RES_SELECT + ' ORDER BY r.added_at DESC LIMIT 300', [uid]);
        const courses = await rows(
            'SELECT DISTINCT ON (code) id, code, name FROM enrollments WHERE student_id = $1 ORDER BY code, term_start DESC NULLS LAST',
            [uid],
        );

        res.json({
            courses: courses,
            resources: list.map((r) => ({
                id: r.id,
                title: r.title,
                course: r.course,
                type: r.type,
                description: r.description || '',
                url: r.url || '',
                week: r.week,
                size: r.size || '',
                duration: num(r.duration),
                views: num(r.views),
                addedAt: r.added_at,
                completed: r.completed,
                saved: r.saved,
                viewedAt: r.viewed_at,
            })),
        });
    }),
);

async function ownedResource(uid, id) {
    return one(RES_SELECT + ' AND r.id = $2', [uid, id]);
}

async function setState(uid, resourceId, field, value) {
    await pool.query(
        `INSERT INTO student_resource_state (student_id, resource_id, ${field}) VALUES ($1, $2, $3)
         ON CONFLICT (student_id, resource_id) DO UPDATE SET ${field} = EXCLUDED.${field}`,
        [uid, resourceId, value],
    );
}

router.post(
    '/resources/:id/view',
    wrap(async (req, res) => {
        const r = await ownedResource(req.user.id, req.params.id);
        if (!r) return fail(res, 404, 'Resource not found.', 'RESOURCE_NOT_FOUND');
        const seen = await one('SELECT viewed_at FROM student_resource_state WHERE student_id = $1 AND resource_id = $2', [
            req.user.id,
            r.id,
        ]);
        if (!seen || !seen.viewed_at || Date.now() - new Date(seen.viewed_at).getTime() > 86400000) {
            await pool.query('UPDATE resources SET views = views + 1 WHERE id = $1', [r.id]);
        }
        await pool.query(
            `INSERT INTO student_resource_state (student_id, resource_id, viewed_at) VALUES ($1, $2, NOW())
         ON CONFLICT (student_id, resource_id) DO UPDATE SET viewed_at = NOW()`,
            [req.user.id, r.id],
        );
        res.json({ ok: true });
    }),
);

router.post(
    '/resources/:id/save',
    wrap(async (req, res) => {
        const r = await ownedResource(req.user.id, req.params.id);
        if (!r) return fail(res, 404, 'Resource not found.', 'RESOURCE_NOT_FOUND');
        await setState(req.user.id, r.id, 'saved', !!(req.body || {}).saved);
        res.json({ ok: true });
    }),
);

router.post(
    '/resources/:id/complete',
    wrap(async (req, res) => {
        const r = await ownedResource(req.user.id, req.params.id);
        if (!r) return fail(res, 404, 'Resource not found.', 'RESOURCE_NOT_FOUND');
        await setState(req.user.id, r.id, 'completed', !!(req.body || {}).completed);
        res.json({ ok: true });
    }),
);

router.get(
    '/resources/:id/download',
    wrap(async (req, res) => {
        const r = await ownedResource(req.user.id, req.params.id);
        if (!r) return fail(res, 404, 'Resource not found.', 'RESOURCE_NOT_FOUND');
        if (r.url) {
            if (!isSafeHttpUrl(r.url)) return fail(res, 400, 'Invalid resource URL.', 'INVALID_RESOURCE_URL');
            return res.redirect(r.url);
        }
        if (!r.file_path) return fail(res, 404, 'This resource has no file.', 'RESOURCE_FILE_MISSING');
        const file = path.join(UPLOAD_DIR, path.basename(r.file_path));
        if (!fs.existsSync(file)) return fail(res, 404, 'File is missing on the server.', 'FILE_NOT_FOUND');
        res.download(file, r.title + path.extname(file));
    }),
);

function taskOut(t) {
    return { id: t.id, title: t.title, course: t.course || '', date: localIso(t.date), hours: num(t.hours), type: t.type, done: !!t.done };
}

function cleanTask(b) {
    const title = String(b.title || '').trim();
    const rawDate = String(b.date || '').trim();
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(rawDate + 'T12:00:00') : new Date(b.date);
    const hours = num(b.hours);
    if (!title) return { error: 'Please enter a task title.', code: 'MISSING_TASK_TITLE' };
    if (!rawDate || isNaN(parsedDate.getTime())) return { error: 'Please choose a valid date.', code: 'INVALID_TASK_DATE' };
    if (hours < 0.5 || hours > 12) return { error: 'Hours must be between 0.5 and 12.', code: 'INVALID_TASK_HOURS' };
    const type = TASK_TYPES.indexOf(b.type) >= 0 ? b.type : 'study';
    return { title: title, date: localIso(parsedDate), hours: hours, type: type, course: String(b.course || '').trim() || null };
}

router.get(
    '/planner',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const { term } = await resolveTerm(uid, req.query.term || null);
        const tasks = await rows(
            `SELECT * FROM planner_tasks WHERE student_id = $1 AND (date >= CURRENT_DATE - 60 OR NOT done) AND date <= CURRENT_DATE + 200
         ORDER BY date, id LIMIT 1000`,
            [uid],
        );
        const list = await enrollments(uid, term);
        const all = await assessments(uid, term);
        const f = await one(`SELECT COUNT(*)::int AS n FROM focus_sessions WHERE student_id = $1 AND finished_at::date = CURRENT_DATE`, [
            uid,
        ]);

        res.json({
            term: term,
            focusToday: num(f && f.n),
            courses: list.map((e) => ({ id: e.id, code: e.code, name: e.name })),
            tasks: tasks.map(taskOut),
            deadlines: upcomingOnly(all).map(deadlineOut),
            overdue: overdueOnly(all).map(deadlineOut),
            exams: upcomingOnly(all)
                .filter((a) => a.type === 'exam' || a.type === 'quiz')
                .map(examOut),
        });
    }),
);

router.post(
    '/planner/tasks',
    wrap(async (req, res) => {
        const t = cleanTask(req.body || {});
        if (t.error) return fail(res, 400, t.error, t.code || 'INVALID_TASK');
        const row = await one(
            `INSERT INTO planner_tasks (student_id, title, course, date, hours, type) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [req.user.id, t.title, t.course, t.date, t.hours, t.type],
        );
        res.status(201).json({ task: taskOut(row) });
    }),
);

router.put(
    '/planner/tasks/:id',
    wrap(async (req, res) => {
        const b = req.body || {};
        if (Object.keys(b).length === 1 && b.done != null) {
            const row = await one(
                `UPDATE planner_tasks SET done = $1, done_at = CASE WHEN $1 THEN NOW() ELSE NULL END
                  WHERE id = $2 AND student_id = $3 RETURNING *`,
                [!!b.done, req.params.id, req.user.id],
            );
            if (!row) return fail(res, 404, 'Task not found.', 'TASK_NOT_FOUND');
            if (b.done && row.type === 'study') {
                await pool.query(
                    `INSERT INTO study_days (student_id, day, level) VALUES ($1, CURRENT_DATE, $2)
                 ON CONFLICT (student_id, day) DO UPDATE SET level = GREATEST(study_days.level, EXCLUDED.level)`,
                    [req.user.id, num(row.hours) >= 1 ? 2 : 1],
                );
            }
            if (b.done) {
                await refreshBadges(req.user.id, true).catch((err) => console.error('[badges]', err));
            }
            return res.json({ task: taskOut(row) });
        }
        const t = cleanTask(b);
        if (t.error) return fail(res, 400, t.error, t.code || 'INVALID_TASK');
        const row = await one(
            `UPDATE planner_tasks SET title = $1, course = $2, date = $3, hours = $4, type = $5, done = COALESCE($6, done)
         WHERE id = $7 AND student_id = $8 RETURNING *`,
            [t.title, t.course, t.date, t.hours, t.type, b.done != null ? !!b.done : null, req.params.id, req.user.id],
        );
        if (!row) return fail(res, 404, 'Task not found.', 'TASK_NOT_FOUND');
        res.json({ task: taskOut(row) });
    }),
);

router.delete(
    '/planner/tasks/:id',
    wrap(async (req, res) => {
        const r = await pool.query('DELETE FROM planner_tasks WHERE id = $1 AND student_id = $2', [req.params.id, req.user.id]);
        if (!r.rowCount) return fail(res, 404, 'Task not found.', 'TASK_NOT_FOUND');
        res.json({ ok: true });
    }),
);

router.post(
    '/enroll',
    requireVerifiedEmail,
    wrap(async (req, res) => {
        const joinCode = String((req.body || {}).joinCode || '')
            .trim()
            .toUpperCase();
        if (!joinCode || joinCode === 'NULL') {
            return fail(res, 400, 'Please enter the join code.', 'MISSING_JOIN_CODE');
        }

        const course = await one(
            `SELECT c.*, u.name AS professor_name
               FROM courses c
               JOIN users u ON u.id = c.professor_id
              WHERE c.join_code = $1
                AND c.join_code IS NOT NULL`,
            [joinCode],
        );
        if (!course) return fail(res, 404, 'No course found with this join code.', 'JOIN_CODE_NOT_FOUND');

        const courseCredits = num(course.credits) || 3;
        const courseRoom = course.room || null;
        const courseSchedule = Array.isArray(course.schedule) ? course.schedule : [];

        try {
            await pool.tx(async (client) => {
                const caRows = await client.query(
                    `SELECT title, weight FROM course_assessments WHERE course_id = $1 ORDER BY due_at NULLS LAST, id ASC`,
                    [course.id],
                );
                const weightSum = caRows.rows.reduce((acc, row) => acc + (Number(row.weight) || 0), 0);
                const initialComponents =
                    caRows.rows.length && weightSum > 0 && weightSum <= 100
                        ? caRows.rows.map((row) => ({
                              name: String(row.title || '').trim() || 'Assessment',
                              title: String(row.title || '').trim() || 'Assessment',
                              weight: Number(row.weight) || 0,
                              score: null,
                          }))
                        : DEFAULT_COMPONENTS;

                const ins = await client.query(
                    `INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, schedule, status, progress, course_id, components)
                    VALUES ($1, $2, (SELECT term_start FROM courses WHERE id = $10), $3, $4, $5, $6, $7, $8::jsonb, 'active', NULL, $10, $9)
                    ON CONFLICT (student_id, term, code) DO NOTHING
                    RETURNING id`,
                    [
                        req.user.id,
                        course.term,
                        course.code,
                        course.name,
                        course.professor_name,
                        courseCredits,
                        courseRoom,
                        JSON.stringify(courseSchedule),
                        JSON.stringify(initialComponents),
                        course.id,
                    ],
                );

                if (ins.rowCount === 0) {
                    const dup = new Error('Already enrolled');
                    dup.code = '23505';
                    throw dup;
                }

                await client.query(
                    `INSERT INTO assessments (student_id, enrollment_id, title, type, due_at, status, weight, duration, est_hours, topics, course_assessment_id, room)
                     SELECT $1::int, $2::int, ca.title, ca.type, ca.due_at, 'upcoming', ca.weight, ca.duration, ca.est_hours, '[]', ca.id, ca.room
                     FROM course_assessments ca WHERE ca.course_id = $3`,
                    [req.user.id, ins.rows[0].id, course.id],
                );

                await client.query('UPDATE courses SET students = (SELECT COUNT(*) FROM enrollments WHERE course_id = $1) WHERE id = $1', [
                    course.id,
                ]);
            });
        } catch (err) {
            if (err && err.code === '23505') return fail(res, 409, 'You are already enrolled in this course.', 'ALREADY_ENROLLED');
            throw err;
        }

        await recomputeCourse(course.id);
        res.status(201).json({ ok: true });
    }),
);

router.post(
    '/planner/focus',
    wrap(async (req, res) => {
        const body = req.body || {};
        const rawMinutes = Number(body.minutes);
        if (!Number.isFinite(rawMinutes) || !Number.isInteger(rawMinutes) || rawMinutes < 1 || rawMinutes > 180) {
            return fail(res, 400, 'Minutes must be between 1 and 180.', 'INVALID_FOCUS_MINUTES');
        }
        const minutes = rawMinutes;

        const rawTaskId = body.taskId;
        const isTaskId = /^\d+$/.test(String(rawTaskId ?? ''));
        const taskId = isTaskId ? Number(rawTaskId) : null;

        const own = taskId ? await one('SELECT id FROM planner_tasks WHERE id = $1 AND student_id = $2', [taskId, req.user.id]) : null;

        await pool.query('INSERT INTO focus_sessions (student_id, minutes, task_id) VALUES ($1, $2, $3)', [
            req.user.id,
            minutes,
            own ? own.id : null,
        ]);

        await pool.query(
            `INSERT INTO study_days (student_id, day, level) VALUES ($1, CURRENT_DATE, $2)
             ON CONFLICT (student_id, day) DO UPDATE SET level = GREATEST(study_days.level, EXCLUDED.level)`,
            [req.user.id, minutes >= 25 ? 2 : 1],
        );

        await refreshBadges(req.user.id, true).catch((err) => console.error('[badges]', err));

        res.status(201).json({ ok: true });
    }),
);

router.get(
    '/community',
    wrap(async (req, res) => {
        const courseParam = req.query.courseId || req.query.course;
        const enrollment = await getEnrollmentByParam(req.user.id, courseParam);
        if (!enrollment || !enrollment.course_id) return fail(res, 404, 'Course not found.', 'COURSE_NOT_FOUND');

        const list = await rows(
            `SELECT p.*, u.name AS author, u.role AS author_role FROM community_posts p JOIN users u ON u.id = p.author_id
            WHERE p.course_id = $1 ORDER BY p.created_at DESC LIMIT 300`,
            [enrollment.course_id],
        );
        const out = list.map((p) => {
            const isProf = p.author_role === 'professor';
            return {
                id: p.id,
                kind: p.kind,
                parentId: p.parent_id,
                title: p.title || '',
                body: p.body || '',
                url: p.url || '',
                author: isProf ? 'Professor' : firstName(p.author),
                authorName: p.author || '',
                authorRole: p.author_role || 'student',
                isProfessor: isProf,
                mine: p.author_id === req.user.id,
                createdAt: p.created_at,
            };
        });
        const posts = out
            .filter((p) => !p.parentId)
            .map((p) => Object.assign({}, p, { answers: out.filter((a) => a.parentId === p.id).reverse() }));
        res.json({ posts: posts });
    }),
);

async function tooMany(uid) {
    const n = await one(`SELECT COUNT(*)::int AS n FROM community_posts WHERE author_id = $1 AND created_at > NOW() - INTERVAL '1 hour'`, [
        uid,
    ]);
    return num(n && n.n) >= 20;
}

router.post(
    '/community',
    wrap(async (req, res) => {
        const b = req.body || {};
        const courseParam = b.courseId || b.course;
        const kind = b.kind === 'share' ? 'share' : 'question';
        const title = String(b.title || '')
            .trim()
            .slice(0, 150);
        const body = String(b.body || '')
            .trim()
            .slice(0, 2000);
        const url = String(b.url || '')
            .trim()
            .slice(0, 500);

        const enrollment = await getEnrollmentByParam(req.user.id, courseParam);
        if (!enrollment || !enrollment.course_id) return fail(res, 404, 'Course not found.', 'COURSE_NOT_FOUND');
        const courseCode = enrollment.code;
        const courseId = enrollment.course_id;

        if (!title) return fail(res, 400, 'Please enter a title.', 'MISSING_POST_TITLE');
        if (url && !isSafeHttpUrl(url)) return fail(res, 400, 'The link must start with http:// or https://', 'INVALID_URL');
        if (kind === 'share' && !url && !body) {
            return fail(res, 400, 'Add a link or a note to share.', 'MISSING_SHARE_CONTENT');
        }
        if (await tooMany(req.user.id)) return fail(res, 429, 'You are posting too fast. Please try again later.', 'RATE_LIMITED');

        await pool.query(
            `INSERT INTO community_posts (course_code, course_id, author_id, kind, title, body, url)
            VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [courseCode, courseId, req.user.id, kind, title, body || null, url || null],
        );
        res.status(201).json({ ok: true });
    }),
);

router.post(
    '/community/:id/answers',
    wrap(async (req, res) => {
        const b = req.body || {};
        const rawBody = b.body != null ? b.body : b.text;
        const body = String(rawBody || '')
            .trim()
            .slice(0, 2000);
        if (!body) return fail(res, 400, 'Please enter an answer.', 'MISSING_ANSWER_BODY');

        const q = await one(`SELECT * FROM community_posts WHERE id = $1 AND kind = 'question'`, [req.params.id]);
        const member =
            q && q.course_id
                ? await one('SELECT 1 AS ok FROM enrollments WHERE student_id = $1 AND course_id = $2', [req.user.id, q.course_id])
                : null;
        if (!member) return fail(res, 404, 'Question not found.', 'QUESTION_NOT_FOUND');
        if (await tooMany(req.user.id)) return fail(res, 429, 'You are posting too fast. Please try again later.', 'RATE_LIMITED');

        const inserted = await one(
            `INSERT INTO community_posts (course_code, course_id, author_id, kind, parent_id, body)
            VALUES ($1, $2, $3, 'answer', $4, $5) RETURNING *`,
            [q.course_code, q.course_id, req.user.id, q.id, body],
        );
        res.status(201).json({ ok: true, id: inserted.id, answer: inserted });
    }),
);

router.delete(
    '/community/:id',
    wrap(async (req, res) => {
        const r = await pool.query('DELETE FROM community_posts WHERE id = $1 AND author_id = $2', [req.params.id, req.user.id]);
        if (!r.rowCount) return fail(res, 404, 'Post not found.', 'POST_NOT_FOUND');
        res.json({ ok: true });
    }),
);

router.delete(
    '/enroll/:id',
    wrap(async (req, res) => {
        const e = await one('SELECT id, course_id FROM enrollments WHERE id = $1 AND student_id = $2', [req.params.id, req.user.id]);
        if (!e) return fail(res, 404, 'Course not found.', 'COURSE_NOT_FOUND');
        if (e.course_id) {
            await removeStudentFromCourse(e.course_id, req.user.id);
        } else {
            await pool.query('DELETE FROM enrollments WHERE id = $1 AND student_id = $2', [e.id, req.user.id]);
        }
        res.json({ ok: true });
    }),
);

module.exports = router;
