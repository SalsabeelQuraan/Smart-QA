/* Smart QA - server/routes/professorShared.js
   Helpers shared by coursesprof.js, documentsprof.js, reportsprof.js and riskprof.js.
*/
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const pool = require('../db');
const { aiLimit } = require('../limit');
const { generateRecommendations } = require('../services/recommender');
const { reviewTopics } = require('../services/aiReview');
const { buildLectureSet } = require('../services/lectureAnalyzer');

const WEEKS = 16;
const UPLOAD_DIR = config.uploads.dir;
const ALLOWED_EXT = config.uploads.allowedExt;
const MAX_TOPIC_UNITS = 300;

function ensureUploadDir(dirPath) {
    try {
        const stat = fs.lstatSync(dirPath);
        if (!stat.isDirectory()) {
            if (stat.isSymbolicLink()) {
                const targetStat = fs.statSync(dirPath);
                if (targetStat.isDirectory()) return;
            }
            fs.rmSync(dirPath, { force: true });
        }
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
    }

    try {
        fs.mkdirSync(dirPath, { recursive: true });
    } catch (err) {
        if (err.code !== 'EEXIST') throw err;
    }
}

ensureUploadDir(UPLOAD_DIR);

const MAGIC = {
    '.pdf': [Buffer.from('%PDF')],
    '.docx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
    '.pptx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
    '.doc': [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
    '.ppt': [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
};

function looksRight(file) {
    if (!file || !file.path) return false;
    const ext = path.extname(file.originalname).toLowerCase();
    const expected = MAGIC[ext];
    if (!expected || !expected.length) return false;

    const head = Buffer.alloc(8);
    const fd = fs.openSync(file.path, 'r');
    let bytesRead = 0;
    try {
        bytesRead = fs.readSync(fd, head, 0, 8, 0);
    } finally {
        fs.closeSync(fd);
    }
    const slice = head.subarray(0, bytesRead);
    return expected.some((m) => slice.length >= m.length && slice.subarray(0, m.length).equals(m));
}

const upload = multer({
    storage: multer.diskStorage({
        destination: UPLOAD_DIR,
        filename: (req, file, cb) =>
            cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + path.extname(file.originalname).toLowerCase()),
    }),
    limits: { fileSize: config.uploads.maxBytes },
    fileFilter: (req, file, cb) => cb(null, ALLOWED_EXT.indexOf(path.extname(file.originalname).toLowerCase()) >= 0),
});

function fail(res, status, message, code = 'PROFESSOR_ERROR') {
    return res.status(status).json({ message, code });
}

const wrap = (fn) => (req, res) =>
    fn(req, res).catch((err) => {
        if (err && (err.code === '22P02' || err.code === '22003' || err.code === '22008')) {
            return fail(res, 400, 'Invalid input.', 'INVALID_INPUT');
        }
        if (err && err.code === '23505') return fail(res, 409, 'This record already exists.', 'RECORD_EXISTS');
        console.error('[professor]', err);
        fail(res, 500, 'Server error. Please try again.', 'SERVER_ERROR');
    });

const isId = (v) => /^\d+$/.test(String(v));

function applyParams(router) {
    ['id', 'aid', 'rid', 'pid', 'uid'].forEach((name) =>
        router.param(name, (req, res, next, v) => (isId(v) ? next() : fail(res, 400, 'Invalid id.', 'INVALID_ID'))),
    );
}

const rows = (text, params) => pool.query(text, params).then((r) => r.rows);
const one = (text, params) => pool.query(text, params).then((r) => r.rows[0] || null);

const mean = (a) => (a.length ? a.reduce((s, v) => s + Number(v || 0), 0) / a.length : 0);
const num = (v) => Number(v) || 0;

const refreshRecs = (uid) => generateRecommendations(uid, true).catch((e) => console.error('[reco]', e));

async function myCourses(userId, courseId, term) {
    const params = [userId];
    let where = 'professor_id = $1';
    if (courseId && courseId !== 'all') {
        if (!isId(courseId)) return [];
        params.push(courseId);
        where += ' AND id = $' + params.length;
    }
    if (term && String(term).trim() && String(term).trim().toLowerCase() !== 'all') {
        params.push(String(term).trim());
        where += ' AND term = $' + params.length;
    }
    return rows(`SELECT * FROM courses WHERE ${where} ORDER BY code`, params);
}

function avgCurve(courses) {
    const out = [];
    for (let w = 0; w < WEEKS; w++) {
        const vals = courses.map((c) => (c.workload || [])[w]).filter((v) => v != null && !isNaN(v));
        out.push(vals.length ? Math.round(mean(vals)) : 0);
    }
    return out;
}

async function ownCourse(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
        fail(res, 400, 'Invalid course.', 'INVALID_COURSE_ID');
        return null;
    }
    const c = await one('SELECT * FROM courses WHERE id = $1 AND professor_id = $2', [id, req.user.id]);
    if (!c) fail(res, 404, 'Course not found.', 'COURSE_NOT_FOUND');
    return c;
}

async function rebuildLectureSet(uid, courseId, opts) {
    opts = opts || {};
    const course = await one('SELECT * FROM courses WHERE id = $1 AND professor_id = $2', [courseId, uid]);
    if (!course) return null;

    const docs = await rows(
        `SELECT id, name, week, units, design, summary, issues FROM documents
          WHERE course_id = $1 AND professor_id = $2 AND type = 'lecture' AND units IS NOT NULL
          ORDER BY uploaded_at`,
        [courseId, uid],
    );
    const old = await one('SELECT id, data FROM lectures WHERE course_id = $1 AND professor_id = $2 ORDER BY id LIMIT 1', [courseId, uid]);
    if (!docs.length) {
        if (old) await pool.query('DELETE FROM lectures WHERE id = $1', [old.id]);
        return null;
    }

    const ca = await rows('SELECT clos FROM course_assessments WHERE course_id = $1', [courseId]);
    const assessed = new Set(
        [].concat.apply(
            [],
            ca.map((a) => a.clos || []),
        ),
    );

    let aiTopics = null;
    let aiCache = null;
    const topics = (course.topics || []).filter((t) => t && t.name);
    if (config.ai.key && topics.length) {
        const fingerprint = docs.map((d) => [d.id, (d.units || []).length, (d.units || []).reduce((s, u) => s + (u.w || 0), 0)]);
        const hash = crypto
            .createHash('sha1')
            .update(JSON.stringify([topics, fingerprint]))
            .digest('hex');
        const cached = old && old.data && old.data.aiTopics;

        if (!opts.force && cached && cached.hash === hash) {
            aiTopics = cached.list;
        } else {
            const all = [];
            for (const d of docs) {
                for (const u of d.units || []) {
                    if (all.length >= MAX_TOPIC_UNITS) break;
                    all.push({ t: u.t });
                }
                if (all.length >= MAX_TOPIC_UNITS) break;
            }
            aiTopics = await aiLimit(() => reviewTopics(all, topics, uid));
        }
        if (aiTopics) aiCache = { hash: hash, list: aiTopics };
    }

    const set = buildLectureSet({ course: course, docs: docs, assessed: assessed, aiTopics: aiTopics });

    const all = await one(`SELECT COUNT(*)::int AS n FROM documents WHERE course_id = $1 AND professor_id = $2 AND type = 'lecture'`, [
        courseId,
        uid,
    ]);
    const docIssues = [];
    docs.forEach((d) => (d.issues || []).forEach((i) => docIssues.push({ name: d.name, severity: i.severity, text: i.text })));

    const data = Object.assign(
        { title: course.code + ' — Lecture Set', course: course.code, date: new Date().toISOString().slice(0, 10) },
        set,
        {
            documents: {
                total: num(all && all.n),
                analyzed: docs.length,
                avgScore: Math.round(mean(docs.map((d) => num((d.summary || {}).score)))),
                pages: set.slides,
            },
            docIssues: docIssues.slice(0, 10),
            aiTopics: aiCache || undefined,
        },
    );

    if (old) return one('UPDATE lectures SET data = $1, analyzed_at = NOW() WHERE id = $2 RETURNING *', [JSON.stringify(data), old.id]);
    return one('INSERT INTO lectures (professor_id, course_id, data, analyzed_at) VALUES ($1, $2, $3, NOW()) RETURNING *', [
        uid,
        courseId,
        JSON.stringify(data),
    ]);
}

module.exports = {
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
};
