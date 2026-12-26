/* Smart QA - server/routes/reportsprof.js
   Reports API (mounted via professor.js at /api/professor):

     GET    /reports                         POST /reports
     POST   /reports/schedules               DELETE /reports/schedules/:id
     GET    /reports/:id                     GET  /reports/:id/download     GET /reports/:id/print
     POST   /reports/:id/retry               DELETE /reports/:id

   Optional packages: pdfkit, exceljs, puppeteer (PDF / XLSX / Arabic PDF export)
*/
const express = require('express');
const config = require('../config');
const pool = require('../db');
const { officeLimit } = require('../limit');
const { requireVerifiedEmail } = require('../middleware/auth');
const { fail, wrap, isId, applyParams, rows, one, mean, num, myCourses } = require('./professorShared');

const router = express.Router();
applyParams(router);

const OVERLOAD_THRESHOLD = config.ali.overloadThreshold;
const WORKLOAD_HOURS_THRESHOLD = config.scoring.workloadHoursThreshold;
const HIGH_RISK = config.scoring.risk.highThreshold;
const CLO_TARGET = 70;
const REPORT_TYPES = ['course', 'clo', 'exam', 'risk', 'abet'];
const FORMATS = ['pdf', 'xlsx', 'csv'];
const FREQUENCIES = ['weekly', 'monthly', 'term'];
const TYPE_LABEL = { course: 'Course Quality', clo: 'CLO Alignment', exam: 'Exam Analysis', risk: 'Student Risk', abet: 'ABET Summary' };

async function validCourse(uid, courseId) {
    if (!courseId || courseId === 'all') return true;
    if (!isId(courseId)) return false;
    return !!(await one('SELECT 1 FROM courses WHERE id = $1 AND professor_id = $2', [courseId, uid]));
}

async function courseLabel(userId, courseId) {
    if (!courseId || courseId === 'all') return 'All courses';
    const c = await one('SELECT code FROM courses WHERE id = $1 AND professor_id = $2', [courseId, userId]);
    return c ? c.code : 'All courses';
}

function reportOut(r) {
    return {
        id: r.id,
        title: r.title,
        type: r.type,
        course: r.course,
        term: r.term,
        generatedAt: r.created_at,
        format: r.format,
        status: r.status,
        sections: r.sections || [],
    };
}

function nextRun(freq) {
    const d = new Date();
    if (freq === 'weekly') d.setDate(d.getDate() + 7);
    else if (freq === 'monthly') d.setMonth(d.getMonth() + 1);
    else d.setMonth(d.getMonth() + 3);
    return d;
}

function cleanSheetName(name) {
    const cleaned = String(name || 'Sheet')
        .replace(/[\\/?*[\]:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return (cleaned || 'Sheet').slice(0, 31);
}

async function buildAndSaveReport(uid, cfg) {
    const label = await courseLabel(uid, cfg.courseId);
    const courseId = cfg.courseId === 'all' ? null : cfg.courseId;
    const draft = { type: cfg.type, course_id: courseId, sections: cfg.sections, term: cfg.term };

    let status = 'ready';
    let tables = null;
    try {
        tables = await reportTables(uid, draft);
    } catch (err) {
        console.error('[report build]', err);
        status = 'failed';
        tables = null;
    }

    return one(
        `INSERT INTO reports (professor_id, title, type, course, course_id, term, format, status, sections, snapshot)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [
            uid,
            TYPE_LABEL[cfg.type] + ' — ' + label,
            cfg.type,
            label,
            courseId,
            cfg.term,
            cfg.format,
            status,
            JSON.stringify(cfg.sections),
            tables ? JSON.stringify(tables) : null,
        ],
    );
}

router.get(
    '/reports',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
        const reports = await rows('SELECT * FROM reports WHERE professor_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3', [
            uid,
            limit,
            offset,
        ]);
        const totalRow = await one('SELECT COUNT(*)::int AS n FROM reports WHERE professor_id = $1', [uid]);
        const scheduled = await rows('SELECT * FROM report_schedules WHERE professor_id = $1 ORDER BY next_run', [uid]);
        const courses = await myCourses(uid);

        const clos = [].concat.apply(
            [],
            courses.map((c) => (c.clos || []).map((x) => num(x.pct))),
        );
        const docs = await one(
            `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status IN ('analyzed', 'flagged'))::int AS done FROM documents WHERE professor_id = $1`,
            [uid],
        );
        const recs = await one(
            `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'applied')::int AS done FROM recommendations WHERE professor_id = $1`,
            [uid],
        );
        const share = (x) => (x && x.total ? Math.round((x.done / x.total) * 100) : 0);

        res.json({
            reports: reports.map(reportOut),
            total: num(totalRow && totalRow.n),
            scheduled: scheduled.map((s) => ({
                id: s.id,
                title: s.title,
                type: s.type,
                course: s.course,
                format: s.format,
                frequency: s.frequency,
                nextRun: s.next_run,
            })),
            readiness: [
                { label: 'CLO coverage mapped', pct: Math.round(mean(clos)) },
                { label: 'Evidence documents analyzed', pct: share(docs) },
                { label: 'Improvement actions applied', pct: share(recs) },
            ],
            courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.name })),
            terms: Array.from(new Set(courses.map((c) => c.term).filter(Boolean))),
        });
    }),
);

function cleanConfig(b) {
    const type = REPORT_TYPES.indexOf(b.type) >= 0 ? b.type : null;
    const format = FORMATS.indexOf(b.format) >= 0 ? b.format : null;
    const sections = Array.isArray(b.sections) ? b.sections.map(String).slice(0, 12) : [];
    return { type: type, format: format, sections: sections, term: String(b.term || ''), courseId: b.courseId || 'all' };
}

router.post(
    '/reports',
    requireVerifiedEmail,
    wrap(async (req, res) => {
        const cfg = cleanConfig(req.body || {});
        if (!cfg.type || !cfg.format) return fail(res, 400, 'Invalid report type or format.', 'INVALID_REPORT_CONFIG');
        if (!(await validCourse(req.user.id, cfg.courseId))) return fail(res, 400, 'Unknown course.', 'COURSE_NOT_FOUND');
        if (!cfg.sections.length) return fail(res, 400, 'Select at least one section.', 'MISSING_SECTIONS');

        const r = await buildAndSaveReport(req.user.id, cfg);
        res.status(201).json({ report: reportOut(r) });
    }),
);

router.post(
    '/reports/schedules',
    wrap(async (req, res) => {
        const cfg = cleanConfig(req.body || {});
        const freq = String((req.body || {}).frequency || '');
        if (!cfg.type || !cfg.format || FREQUENCIES.indexOf(freq) < 0) {
            return fail(res, 400, 'Invalid schedule.', 'INVALID_SCHEDULE_CONFIG');
        }
        if (!(await validCourse(req.user.id, cfg.courseId))) return fail(res, 400, 'Unknown course.', 'COURSE_NOT_FOUND');

        const label = await courseLabel(req.user.id, cfg.courseId);
        const s = await one(
            `INSERT INTO report_schedules (professor_id, title, type, course, course_id, format, frequency, next_run, sections, term)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
            [
                req.user.id,
                TYPE_LABEL[cfg.type] + ' — ' + label,
                cfg.type,
                label,
                cfg.courseId === 'all' ? null : cfg.courseId,
                cfg.format,
                freq,
                nextRun(freq),
                JSON.stringify(cfg.sections),
                cfg.term,
            ],
        );
        res.status(201).json({
            schedule: {
                id: s.id,
                title: s.title,
                type: s.type,
                course: s.course,
                format: s.format,
                frequency: s.frequency,
                nextRun: s.next_run,
            },
        });
    }),
);

router.delete(
    '/reports/schedules/:id',
    wrap(async (req, res) => {
        const r = await pool.query('DELETE FROM report_schedules WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!r.rowCount) return fail(res, 404, 'Schedule not found.', 'SCHEDULE_NOT_FOUND');
        res.json({ ok: true });
    }),
);

router.get(
    '/reports/:id',
    wrap(async (req, res) => {
        const r = await one('SELECT * FROM reports WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!r) return fail(res, 404, 'Report not found.', 'REPORT_NOT_FOUND');
        res.json({ report: reportOut(r) });
    }),
);

router.post(
    '/reports/:id/retry',
    wrap(async (req, res) => {
        const existing = await one('SELECT * FROM reports WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!existing) return fail(res, 404, 'Report not found.', 'REPORT_NOT_FOUND');

        let status = 'ready';
        let tables = null;
        try {
            tables = await reportTables(req.user.id, existing);
        } catch (err) {
            console.error('[report retry]', err);
            status = 'failed';
            tables = null;
        }

        const r = await one(
            `UPDATE reports SET status = $1, created_at = NOW(), snapshot = $2
              WHERE id = $3 AND professor_id = $4 RETURNING *`,
            [status, tables ? JSON.stringify(tables) : null, req.params.id, req.user.id],
        );
        res.json({ report: reportOut(r) });
    }),
);

router.delete(
    '/reports/:id',
    wrap(async (req, res) => {
        const r = await pool.query('DELETE FROM reports WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!r.rowCount) return fail(res, 404, 'Report not found.', 'REPORT_NOT_FOUND');
        res.json({ ok: true });
    }),
);

const TABLE_SECTIONS = {
    Courses: ['Executive summary', 'Course summary', 'Courses'],
    'Learning outcomes': ['Learning outcomes'],
    'Workload analysis': ['Workload analysis'],
    'Student performance': ['Student performance'],
    'Assessment quality': ['Assessment quality', 'Assessment evidence'],
    'Coverage gaps': ['Coverage gaps'],
    'CLO mapping matrix': ['CLO mapping matrix'],
    'Assessment alignment': ['Assessment alignment'],
    'Attainment by CLO': ['Attainment by CLO'],
    'Student outcomes mapping': ['Student outcomes mapping'],
    'Score distribution': ['Score distribution'],
    'Item analysis': ['Item analysis'],
    'Bloom balance': ['Bloom balance'],
    'Distractor analysis': ['Distractor analysis'],
    'Quality flags': ['Quality flags'],
    'Risk factors': ['Risk factors'],
    Trends: ['Trends'],
    'At-risk students': ['At-risk students'],
    Recommendations: ['Recommendations'],
    Interventions: ['Interventions'],
    'Continuous improvement': ['Continuous improvement'],
};

const SECTION_BUILDERS = {
    'Executive summary': async (uid, report, courses) => ({
        name: 'Executive summary',
        head: ['Metric', 'Value'],
        rows: [
            ['Courses', courses.length],
            ['Average quality %', Math.round(mean(courses.map((c) => num(c.quality))))],
            ['Students', courses.reduce((s, c) => s + num(c.students), 0)],
        ],
    }),

    'Workload analysis': async (uid, report, courses) => ({
        name: 'Workload analysis',
        head: ['Code', 'Course', 'Peak workload', 'Overloaded weeks', 'Sessions/wk'],
        rows: courses.map((c) => {
            const curve = Array.isArray(c.workload) ? c.workload.map((v) => num(v)) : [];
            const peak = Math.max.apply(null, curve.concat([0]));
            const overloaded = curve.filter((v) => v >= OVERLOAD_THRESHOLD).length;
            return [c.code, c.name, peak, overloaded, c.sessions_per_week || 2];
        }),
    }),

    'Student performance': async (uid, report) => {
        const params = [uid];
        let where = 'r.professor_id = $1';
        if (report.course_id) {
            params.push(report.course_id);
            where += ' AND r.course_id = $2';
        }
        const list = await rows(
            `SELECT r.name, r.student_id, c.code AS course_code, r.grade, r.attendance, r.risk
               FROM risk_students r
               LEFT JOIN courses c ON c.id = r.course_id
              WHERE ${where}
              ORDER BY r.grade ASC, r.name ASC`,
            params,
        );
        return {
            name: 'Student performance',
            head: ['Name', 'ID', 'Course', 'Grade %', 'Attendance %', 'Risk'],
            rows: list.map((s) => [
                s.name,
                s.student_id || '',
                s.course_code || '',
                Math.round(num(s.grade)),
                s.attendance == null ? '—' : Math.round(num(s.attendance)),
                Math.round(num(s.risk)),
            ]),
        };
    },

    'Assessment quality': async (uid, report) => {
        const params = [uid];
        let where = 'ca.professor_id = $1';
        if (report.course_id) {
            params.push(report.course_id);
            where += ' AND ca.course_id = $2';
        }
        const list = await rows(
            `SELECT c.code AS course_code, ca.title, ca.type, ca.weight, ca.est_hours, ca.clos
               FROM course_assessments ca
               JOIN courses c ON c.id = ca.course_id
              WHERE ${where}
              ORDER BY c.code, ca.due_at`,
            params,
        );
        return {
            name: 'Assessment quality',
            head: ['Course', 'Assessment', 'Type', 'Weight %', 'Est. hrs', 'CLOs'],
            rows: list.map((a) => [
                a.course_code,
                a.title,
                a.type,
                num(a.weight),
                a.est_hours == null ? '—' : num(a.est_hours),
                Array.isArray(a.clos) && a.clos.length ? a.clos.join(', ') : '—',
            ]),
        };
    },

    'Coverage gaps': async (uid, report, courses) => {
        const gaps = [];
        courses.forEach((c) => {
            (c.clos || []).forEach((x) => {
                const pct = Math.round(num(x.pct));
                if (pct < 50) gaps.push([c.code, x.code, x.text || '', pct]);
            });
        });
        return {
            name: 'Coverage gaps',
            head: ['Course', 'CLO', 'Description', 'Coverage %'],
            rows: gaps,
        };
    },

    'CLO mapping matrix': async (uid, report, courses) => {
        const courseIds = courses.map((c) => c.id);
        const caList = courseIds.length
            ? await rows('SELECT course_id, title, type, weight, clos FROM course_assessments WHERE course_id = ANY($1::int[])', [
                  courseIds,
              ])
            : [];
        const byCourse = {};
        caList.forEach((a) => {
            (byCourse[a.course_id] = byCourse[a.course_id] || []).push(a);
        });
        const matrixRows = [];
        courses.forEach((c) => {
            const list = byCourse[c.id] || [];
            (c.clos || []).forEach((clo) => {
                const matched = list.filter((a) => Array.isArray(a.clos) && a.clos.indexOf(clo.code) >= 0);
                const weightSum = matched.reduce((s, a) => s + num(a.weight), 0);
                matrixRows.push([
                    c.code,
                    clo.code,
                    clo.text || '',
                    matched.length ? matched.map((a) => a.title).join(', ') : 'None',
                    weightSum,
                ]);
            });
        });
        return {
            name: 'CLO mapping matrix',
            head: ['Course', 'CLO', 'Description', 'Mapped assessments', 'Total weight %'],
            rows: matrixRows,
        };
    },

    'Assessment alignment': async (uid, report, courses) => {
        const courseIds = courses.map((c) => c.id);
        const caList = courseIds.length
            ? await rows(
                  `SELECT ca.course_id, c.code AS course_code, ca.title, ca.type, ca.weight, ca.clos
                     FROM course_assessments ca JOIN courses c ON c.id = ca.course_id
                    WHERE ca.course_id = ANY($1::int[]) ORDER BY c.code, ca.due_at`,
                  [courseIds],
              )
            : [];
        const cloSetByCourse = {};
        courses.forEach((c) => {
            cloSetByCourse[c.id] = new Set((c.clos || []).map((x) => x.code));
        });
        return {
            name: 'Assessment alignment',
            head: ['Course', 'Assessment', 'Type', 'Weight %', 'Aligned CLOs', 'Status'],
            rows: caList.map((a) => {
                const validSet = cloSetByCourse[a.course_id] || new Set();
                const clos = Array.isArray(a.clos) ? a.clos : [];
                const aligned = clos.filter((code) => validSet.has(code));
                return [
                    a.course_code,
                    a.title,
                    a.type,
                    num(a.weight),
                    aligned.length ? aligned.join(', ') : 'Unmapped',
                    aligned.length ? 'Aligned' : 'Needs mapping',
                ];
            }),
        };
    },

    'Attainment by CLO': async (uid, report, courses) => {
        const outRows = [];
        courses.forEach((c) => {
            (c.clos || []).forEach((x) => {
                const pct = Math.round(num(x.pct));
                outRows.push([c.code, x.code, x.text || '', pct, pct >= CLO_TARGET ? 'Met' : pct >= 50 ? 'Partial' : 'Below target']);
            });
        });
        return {
            name: 'Attainment by CLO',
            head: ['Course', 'CLO', 'Description', 'Attainment %', 'Status'],
            rows: outRows,
        };
    },

    'Student outcomes mapping': async (uid, report, courses) => {
        return {
            name: 'Student outcomes mapping',
            head: ['Course', 'CLO', 'Outcome description', 'Coverage %', 'Level'],
            rows: [].concat.apply(
                [],
                courses.map((c) =>
                    (c.clos || []).map((x) => {
                        const pct = Math.round(num(x.pct));
                        return [c.code, x.code, x.text || '', pct, c.level || '—'];
                    }),
                ),
            ),
        };
    },

    'Score distribution': async (uid, report) => {
        const list = await rows(
            `SELECT e.id, c.code AS course_code, e.data
           FROM exams e
           LEFT JOIN courses c ON c.id = e.course_id
          WHERE e.professor_id = $1 ${report.course_id ? 'AND e.course_id = $2' : ''}
          ORDER BY e.id`,
            report.course_id ? [uid, report.course_id] : [uid],
        );
        return {
            name: 'Score distribution',
            head: ['Exam', 'Course', 'Avg %', 'Pass %', 'Questions'],
            rows: list.map((e) => {
                const d = e.data || {};
                const scores = Array.isArray(d.scores) ? d.scores.map(Number).filter((n) => !isNaN(n)) : [];
                const avg = scores.length ? Math.round(mean(scores)) : '—';
                const pass = scores.length
                    ? Math.round((scores.filter((s) => s >= config.grading.passMark).length / scores.length) * 100)
                    : '—';
                const qs = Array.isArray(d.questions) ? d.questions.length : num(d.questions);
                return [d.title || 'Exam #' + e.id, e.course_code || d.course || '', avg, pass, qs];
            }),
        };
    },

    'Bloom balance': async (uid, report) => {
        const list = await rows(
            `SELECT e.id, c.code AS course_code, e.data
               FROM exams e
               LEFT JOIN courses c ON c.id = e.course_id
              WHERE e.professor_id = $1 ${report.course_id ? 'AND e.course_id = $2' : ''}
              ORDER BY e.id`,
            report.course_id ? [uid, report.course_id] : [uid],
        );
        const out = [];
        list.forEach((e) => {
            const d = e.data || {};
            const qs = Array.isArray(d.questions) ? d.questions : [];
            const counts = {};
            qs.forEach((q) => {
                const lvl = q.bloom || 'Unspecified';
                counts[lvl] = (counts[lvl] || 0) + 1;
            });
            Object.keys(counts).forEach((lvl) => {
                out.push([
                    d.title || 'Exam #' + e.id,
                    e.course_code || d.course || '',
                    lvl,
                    counts[lvl],
                    qs.length ? Math.round((counts[lvl] / qs.length) * 100) : 0,
                ]);
            });
        });
        return {
            name: 'Bloom balance',
            head: ['Exam', 'Course', 'Bloom level', 'Questions', 'Share %'],
            rows: out,
        };
    },

    'Distractor analysis': async (uid, report) => {
        const list = await rows(
            `SELECT e.id, c.code AS course_code, e.data
               FROM exams e
               LEFT JOIN courses c ON c.id = e.course_id
              WHERE e.professor_id = $1 ${report.course_id ? 'AND e.course_id = $2' : ''}
              ORDER BY e.id`,
            report.course_id ? [uid, report.course_id] : [uid],
        );
        const out = [];
        list.forEach((e) => {
            const d = e.data || {};
            (Array.isArray(d.questions) ? d.questions : []).forEach((q) => {
                const dist =
                    Array.isArray(q.distractors) && q.distractors.length
                        ? q.distractors.map((x) => x.label + (x.correct ? '*' : '') + ': ' + x.pct + '%').join(', ')
                        : '—';
                out.push([
                    d.title || 'Exam #' + e.id,
                    e.course_code || d.course || '',
                    q.id || '',
                    q.difficulty != null ? q.difficulty : '—',
                    q.discrimination != null ? q.discrimination : '—',
                    dist,
                ]);
            });
        });
        return {
            name: 'Distractor analysis',
            head: ['Exam', 'Course', 'Question', 'Difficulty', 'Discrimination', 'Distractors'],
            rows: out,
        };
    },

    'Quality flags': async (uid, report) => {
        const list = await rows(
            `SELECT e.id, c.code AS course_code, e.data
            FROM exams e
            LEFT JOIN courses c ON c.id = e.course_id
            WHERE e.professor_id = $1 ${report.course_id ? 'AND e.course_id = $2' : ''}
            ORDER BY e.id`,
            report.course_id ? [uid, report.course_id] : [uid],
        );
        const out = [];
        list.forEach((e) => {
            const d = e.data || {};
            const title = d.title || 'Exam #' + e.id;
            const code = e.course_code || d.course || '';
            (Array.isArray(d.questions) ? d.questions : []).forEach((q) => {
                const p = Number(q.difficulty);
                const disc = Number(q.discrimination);
                if (disc < 0.15) {
                    out.push([code, title, q.id, disc < 0 ? 'high' : 'medium', 'Poor discrimination (' + disc.toFixed(2) + ')']);
                }
                if (p < 0.3 || p > 0.8) {
                    out.push([code, title, q.id, 'medium', 'Difficulty ' + p.toFixed(2) + ' is outside 0.30-0.80']);
                }
                const weak = (q.distractors || []).filter((x) => !x.correct && x.pct < 5).map((x) => x.label);
                if (weak.length) {
                    out.push([code, title, q.id, 'medium', 'Unused distractor(s): ' + weak.join(', ')]);
                }
                if (Array.isArray(q.ambiguity) && q.ambiguity.length) {
                    out.push([code, title, q.id, 'medium', 'Possible ambiguity: ' + q.ambiguity.join('; ')]);
                }
            });
        });
        return { name: 'Quality flags', head: ['Course', 'Exam', 'Question', 'Severity', 'Issue'], rows: out };
    },

    Trends: async (uid, report, courses) => {
        const rowsOut = [];
        courses.forEach((c) => {
            const curve = Array.isArray(c.workload) ? c.workload.map((v) => num(v)) : [];
            const firstHalf = curve.slice(0, 8);
            const secondHalf = curve.slice(8);
            const avg1 = Math.round(mean(firstHalf));
            const avg2 = Math.round(mean(secondHalf));
            rowsOut.push([c.code, c.name, c.term || '', avg1, avg2, avg2 - avg1]);
        });
        return {
            name: 'Trends',
            head: ['Code', 'Course', 'Term', 'Weeks 1–8 avg', 'Weeks 9–16 avg', 'Delta'],
            rows: rowsOut,
        };
    },

    'Risk factors': async (uid, report) => {
        const params = [uid];
        let where = 'professor_id = $1';
        if (report.course_id) {
            params.push(report.course_id);
            where += ' AND course_id = $2';
        }
        const list = await rows(`SELECT workload, attendance, trend, grade FROM risk_students WHERE ${where}`, params);
        const pct = (fn) => (list.length ? Math.round((list.filter(fn).length / list.length) * 100) : 0);
        return {
            name: 'Risk factors',
            head: ['Factor', 'Affected %'],
            rows: [
                ['Heavy weekly workload', pct((s) => num(s.workload) >= WORKLOAD_HOURS_THRESHOLD)],
                ['Low attendance', pct((s) => s.attendance != null && num(s.attendance) < config.scoring.risk.attendanceTarget)],
                ['Declining grade trend', pct((s) => num(s.trend) < 0)],
                ['Low grade average', pct((s) => num(s.grade) < config.grading.passMark)],
            ],
        };
    },

    Recommendations: async (uid, report, courses) => {
        const codes = courses.map((c) => c.code).filter(Boolean);
        let list;
        if (report.course_id) {
            list = await rows(
                `SELECT title, category, priority, impact, status, course
                   FROM recommendations
                  WHERE professor_id = $1
                    AND ($2::text = '' OR course = $2)
                  ORDER BY id`,
                [uid, codes[0] || ''],
            );
        } else {
            list = await rows(
                `SELECT title, category, priority, impact, status, course
                   FROM recommendations
                  WHERE professor_id = $1
                  ORDER BY id`,
                [uid],
            );
        }

        return {
            name: 'Recommendations',
            head: ['Title', 'Category', 'Priority', 'Impact', 'Status', 'Course'],
            rows: list.map((r) => [r.title, r.category, r.priority, r.impact, r.status, r.course || '']),
        };
    },

    Interventions: async (uid, report) => {
        const params = [uid];
        let where = 'i.professor_id = $1';
        if (report.course_id) {
            params.push(report.course_id);
            where += ' AND s.course_id = $2';
        }

        const list = await rows(
            `SELECT s.name AS student, s.student_id, c.code AS course_code, i.type, i.status, i.created_at
               FROM interventions i
               JOIN risk_students s ON s.id = i.student_id
               LEFT JOIN courses c ON c.id = s.course_id
              WHERE ${where}
              ORDER BY i.created_at DESC`,
            params,
        );

        return {
            name: 'Interventions',
            head: ['Student', 'ID', 'Course', 'Type', 'Status', 'Date'],
            rows: list.map((i) => [
                i.student,
                i.student_id || '',
                i.course_code || '',
                i.type,
                i.status,
                i.created_at ? new Date(i.created_at).toISOString().slice(0, 10) : '',
            ]),
        };
    },

    'Continuous improvement': async (uid, report, courses) => {
        const codes = courses.map((c) => c.code).filter(Boolean);
        const list = codes.length
            ? await rows(
                  `SELECT title, category, priority, impact, status, course, applied_at
                     FROM recommendations
                    WHERE professor_id = $1 AND course = ANY($2::text[])
                    ORDER BY id`,
                  [uid, codes],
              )
            : await rows(
                  `SELECT title, category, priority, impact, status, course, applied_at
                     FROM recommendations
                    WHERE professor_id = $1
                    ORDER BY id`,
                  [uid],
              );
        return {
            name: 'Continuous improvement',
            head: ['Course', 'Action', 'Category', 'Priority', 'Impact', 'Status', 'Applied at'],
            rows: list.map((r) => [
                r.course || '',
                r.title,
                r.category,
                r.priority,
                r.impact,
                r.status,
                r.applied_at ? new Date(r.applied_at).toISOString().slice(0, 10) : '—',
            ]),
        };
    },
};

async function reportTables(uid, report) {
    const courses = await myCourses(uid, report.course_id, report.term);
    const wanted = Array.isArray(report.sections) ? report.sections : [];
    const tables = [];

    if (report.type === 'course' || report.type === 'abet') {
        tables.push({
            name: 'Courses',
            head: ['Code', 'Course', 'Students', 'Quality %', 'Peak workload'],
            rows: courses.map((c) => [c.code, c.name, c.students, c.quality, Math.max.apply(null, (c.workload || [0]).concat([0]))]),
        });
    }
    if (report.type === 'clo' || report.type === 'abet') {
        const r = [];
        courses.forEach((c) => (c.clos || []).forEach((x) => r.push([c.code, x.code, x.text || '', Math.round(num(x.pct))])));
        tables.push({ name: 'Learning outcomes', head: ['Course', 'CLO', 'Description', 'Coverage %'], rows: r });
    }
    if (report.type === 'exam') {
        const exams = await rows(
            'SELECT * FROM exams WHERE professor_id = $1' + (report.course_id ? ' AND course_id = $2' : '') + ' ORDER BY id',
            report.course_id ? [uid, report.course_id] : [uid],
        );
        const r = [];
        exams.forEach((e) =>
            ((e.data || {}).questions || []).forEach((q) =>
                r.push([(e.data || {}).title || '', q.id, q.clo, q.bloom, q.difficulty, q.discrimination]),
            ),
        );
        tables.push({ name: 'Item analysis', head: ['Exam', 'Question', 'CLO', 'Bloom', 'Difficulty', 'Discrimination'], rows: r });
    }
    if (report.type === 'risk') {
        const students = await rows(
            `SELECT r.*, c.code AS course_code FROM risk_students r LEFT JOIN courses c ON c.id = r.course_id
             WHERE r.professor_id = $1 ${report.course_id ? 'AND r.course_id = $2' : ''} ORDER BY r.risk DESC`,
            report.course_id ? [uid, report.course_id] : [uid],
        );
        tables.push({
            name: 'At-risk students',
            head: ['Name', 'ID', 'Course', 'Risk', 'Grade %', 'Attendance %', 'Workload h'],
            rows: students.map((s) => [s.name, s.student_id, s.course_code || '', s.risk, s.grade, s.attendance, s.workload]),
        });
    }

    const seen = new Set(tables.map((t) => t.name));
    for (const sec of wanted) {
        const builder = SECTION_BUILDERS[sec];
        if (!builder) continue;
        const built = await builder(uid, report, courses);
        if (built && !seen.has(built.name)) {
            seen.add(built.name);
            tables.push(built);
        }
    }

    const chosen = wanted.length
        ? tables.filter(
              (t) =>
                  seen.has(t.name) && ((TABLE_SECTIONS[t.name] || []).some((s) => wanted.indexOf(s) >= 0) || wanted.indexOf(t.name) >= 0),
          )
        : tables;

    return chosen.length ? chosen : tables;
}

const csvCell = (v) => {
    let s = String(v == null ? '' : v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
};
const fileBase = (r) => r.title.replace(/[^\p{L}\p{N}\-]+/gu, '_');
const dispo = (name) =>
    'attachment; filename="' + name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '') + "\"; filename*=UTF-8''" + encodeURIComponent(name);
const ARABIC = /[\u0600-\u06FF]/;
const reportDate = (r) => new Date(r.created_at || Date.now()).toISOString().slice(0, 10);

const escHtml = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const PRINT_CSS =
    'body{font-family:"Segoe UI",Tahoma,"Noto Naskh Arabic","Noto Sans Arabic",Arial,sans-serif;margin:24px;color:#111}h1{font-size:22px}h2{font-size:16px;margin-top:24px}' +
    'table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:start}th{background:#f1f5f9}' +
    'h1,h2,p,th,td{unicode-bidi:plaintext}.meta{color:#64748b;font-size:12px}';

function reportHtml(report, tables, autoPrint) {
    const body = tables
        .map(
            (t) =>
                '<h2>' +
                escHtml(t.name) +
                '</h2><table><thead><tr>' +
                t.head.map((h) => '<th scope="col">' + escHtml(h) + '</th>').join('') +
                '</tr></thead><tbody>' +
                t.rows.map((r) => '<tr>' + r.map((c) => '<td>' + escHtml(c) + '</td>').join('') + '</tr>').join('') +
                '</tbody></table>',
        )
        .join('');

    const css = autoPrint ? '<link rel="stylesheet" href="/css/report-print.css">' : '<style>' + PRINT_CSS + '</style>';
    return (
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>' +
        escHtml(report.title) +
        '</title>' +
        css +
        '</head><body>' +
        '<h1>' +
        escHtml(report.title) +
        '</h1><p class="meta">' +
        escHtml(report.term || '') +
        ' · ' +
        reportDate(report) +
        '</p>' +
        body +
        (autoPrint ? '<script src="/js/print-report.js"></script>' : '') +
        '</body></html>'
    );
}

let browserPromise;
function getBrowser() {
    if (!browserPromise) {
        browserPromise = require('puppeteer').launch({
            headless: true,
            executablePath: config.chromePath || undefined,
            args: process.platform === 'win32' ? [] : ['--no-sandbox', '--disable-setuid-sandbox'],
        });
        browserPromise.catch(() => {
            browserPromise = null;
        });
    }
    return browserPromise;
}

async function htmlToPdf(html) {
    return officeLimit(async () => {
        const page = await (await getBrowser()).newPage();
        try {
            page.setDefaultTimeout(30000);
            await page.setContent(html, { waitUntil: 'load' });
            return Buffer.from(
                await page.pdf({
                    format: 'A4',
                    printBackground: true,
                    margin: { top: '15mm', bottom: '15mm', left: '12mm', right: '12mm' },
                }),
            );
        } finally {
            await page.close().catch(() => {});
        }
    });
}

async function closeBrowser() {
    if (!browserPromise) return;
    try {
        const browser = await browserPromise;
        browserPromise = null;
        await browser.close();
    } catch (e) {
        browserPromise = null;
    }
}

router.get(
    '/reports/:id/download',
    wrap(async (req, res) => {
        const report = await one('SELECT * FROM reports WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!report) return fail(res, 404, 'Report not found.', 'REPORT_NOT_FOUND');
        if (report.status !== 'ready') return fail(res, 409, 'Report is not ready yet.', 'REPORT_NOT_READY');

        const tables = report.snapshot || (await reportTables(req.user.id, report));
        const name = fileBase(report) + '.' + report.format;

        if (report.format === 'csv') {
            const out = [csvCell(report.title), csvCell(report.term), ''];
            tables.forEach((t) => {
                out.push(csvCell(t.name), t.head.map(csvCell).join(','));
                t.rows.forEach((r) => out.push(r.map(csvCell).join(',')));
                out.push('');
            });
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', dispo(name));
            return res.send('\ufeff' + out.join('\n'));
        }

        if (report.format === 'pdf') {
            if (ARABIC.test(JSON.stringify(tables)) || ARABIC.test(report.title)) {
                let pdf;
                try {
                    pdf = await htmlToPdf(reportHtml(report, tables, false));
                } catch (e) {
                    console.error('[pdf]', e.message);
                    return fail(res, 422, 'Arabic PDF needs the "puppeteer" package (npm i puppeteer).', 'ARABIC_PDF_UNAVAILABLE');
                }
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', dispo(name));
                return res.send(pdf);
            }

            let PDFDocument;
            try {
                PDFDocument = require('pdfkit');
            } catch (e) {
                return fail(res, 501, 'PDF export needs the "pdfkit" package (npm i pdfkit).', 'PDFKIT_UNAVAILABLE');
            }
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', dispo(name));
            const doc = new PDFDocument({ margin: 40, size: 'A4' });
            doc.pipe(res);
            doc.fontSize(20)
                .text(report.title)
                .fontSize(10)
                .fillColor('#64748b')
                .text((report.term || '') + ' · ' + reportDate(report))
                .moveDown();
            doc.fillColor('#000');
            tables.forEach((t) => {
                doc.fontSize(14).text(t.name).moveDown(0.3).fontSize(9).font('Helvetica-Bold').text(t.head.join('  |  ')).font('Helvetica');
                t.rows.forEach((r) => doc.text(r.join('  |  ')));
                doc.moveDown();
            });
            return doc.end();
        }

        let ExcelJS;
        try {
            ExcelJS = require('exceljs');
        } catch (e) {
            return fail(res, 501, 'Excel export needs the "exceljs" package (npm i exceljs).', 'EXCELJS_UNAVAILABLE');
        }
        const wb = new ExcelJS.Workbook();
        tables.forEach((t) => {
            const ws = wb.addWorksheet(cleanSheetName(t.name));
            if (ARABIC.test(JSON.stringify(t))) ws.views = [{ rightToLeft: true }];
            ws.addRow(t.head).font = { bold: true };
            t.rows.forEach((r) => ws.addRow(r));
            ws.columns.forEach((c) => {
                c.width = 18;
            });
        });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', dispo(name));
        await wb.xlsx.write(res);
        res.end();
    }),
);

router.get(
    '/reports/:id/print',
    wrap(async (req, res) => {
        const report = await one('SELECT * FROM reports WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!report) return fail(res, 404, 'Report not found.', 'REPORT_NOT_FOUND');
        if (report.status !== 'ready') return fail(res, 409, 'Report is not ready yet.', 'REPORT_NOT_READY');
        const tables = report.snapshot || (await reportTables(req.user.id, report));
        res.type('html').send(reportHtml(report, tables, true));
    }),
);

module.exports = router;
module.exports.closeBrowser = closeBrowser;
module.exports.buildAndSaveReport = buildAndSaveReport;
