/* Smart QA - server/routes/professor.js
   Professor API, mounted at /api/professor (professor role only):

     GET    /dashboard?course=<id>
     GET    /documents                       POST /documents (multipart: file, type, courseId, week?)
     POST   /documents/:id/analyze           GET  /documents/:id/download     DELETE /documents/:id
     GET    /exams                           POST /exams/:id/analyze          DELETE /exams/:id
     GET    /lectures                        POST /lectures/:id/analyze
     GET    /recommendations                 POST /recommendations/:id/(apply|dismiss|revert)
     GET    /reports                         POST /reports
     POST   /reports/schedules               DELETE /reports/schedules/:id
     GET    /reports/:id                     GET  /reports/:id/download       GET /reports/:id/print
     POST   /reports/:id/retry               DELETE /reports/:id
     GET    /risk?course=<id>                POST /risk/notify               POST /risk/interventions
     PUT    /courses/:id                     DELETE /courses/:id
     PUT    /courses/:id/assessments/:aid    DELETE /courses/:id/students/:uid
     GET    /courses/:id/attendance/summary
     GET    /courses/:id/announcements
     POST   /courses/:id/community/:pid/answers

   Requires: npm i express multer pg      (optional: pdfkit, exceljs, puppeteer for PDF / XLSX reports)
   Mounted in app.js:
     const auth = require('./routes/auth');
     app.use('/api/professor', auth.requireAuth, auth.requireRole('professor'), require('./routes/professor'));
   Every query is filtered by professor_id = req.user.id, so a professor only sees their own data.
*/
const config = require('../config');
const { analyzeAssignment } = require('../services/assignmentQuality');
const { enrichExam } = require('../services/examQuality');
const { insightsFor } = require('../services/courseInsights');
const { previewAssessment } = require('../services/earlyWarning');
const { generateRecommendations } = require('../services/recommender');
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const pool = require('../db');
const { audit } = require('../middleware/auth');
const { recomputeCourse } = require('../services/courseLoad');
const { analyzeExamCsv } = require('../services/examImport');
const os = require('os');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { parseInWorker } = require('../services/docText');
const crypto = require('crypto');
const { reviewDocument, reviewTopics } = require('../services/aiReview');
const { extractSyllabusTopics } = require('../services/syllabusTopics');
const { sendMail } = require('../services/mailer');
const { requireVerifiedEmail } = require('../middleware/auth');

const router = express.Router();
const WEEKS = 16;
const UPLOAD_DIR = config.uploads.dir;
const ALLOWED_EXT = config.uploads.allowedExt;

const MAGIC = {
    '.pdf': [Buffer.from('%PDF')],
    '.docx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
    '.pptx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
    '.doc': [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
    '.ppt': [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
};

function looksRight(file) {
    const ext = path.extname(file.originalname).toLowerCase();
    const head = Buffer.alloc(8);
    const fd = fs.openSync(file.path, 'r');
    try {
        fs.readSync(fd, head, 0, 8, 0);
    } finally {
        fs.closeSync(fd);
    }
    return (MAGIC[ext] || []).some((m) => head.subarray(0, m.length).equals(m));
}

const DOC_TYPES = ['syllabus', 'lecture', 'exam', 'assignment'];
const REPORT_TYPES = ['course', 'clo', 'exam', 'risk', 'abet'];
const FORMATS = ['pdf', 'xlsx', 'csv'];
const FREQUENCIES = ['weekly', 'monthly', 'term'];
const INTERVENTIONS = ['email', 'meeting', 'tutoring'];
const REC_ACTIONS = { apply: 'applied', dismiss: 'dismissed', revert: 'open' };
const VALID_DAYS = [0, 1, 2, 3, 4, 5, 6];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
    storage: multer.diskStorage({
        destination: UPLOAD_DIR,
        filename: (req, file, cb) =>
            cb(null, Date.now() + '-' + Math.round(Math.random() * 1e6) + path.extname(file.originalname).toLowerCase()),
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

const rows = (text, params) => pool.query(text, params).then((r) => r.rows);
const one = (text, params) => pool.query(text, params).then((r) => r.rows[0] || null);

const mean = (a) => (a.length ? a.reduce((s, v) => s + Number(v || 0), 0) / a.length : 0);
const num = (v) => Number(v) || 0;

const refreshRecs = (uid) => generateRecommendations(uid, true).catch((e) => console.error('[reco]', e));

const isId = (v) => /^\d+$/.test(String(v));

['id', 'aid', 'rid', 'pid', 'uid'].forEach((name) =>
    router.param(name, (req, res, next, v) => (isId(v) ? next() : fail(res, 400, 'Invalid id.', 'INVALID_ID'))),
);

async function validCourse(uid, courseId) {
    if (!courseId || courseId === 'all') return true;
    if (!isId(courseId)) return false;
    return !!(await one('SELECT 1 FROM courses WHERE id = $1 AND professor_id = $2', [courseId, uid]));
}

const RES_TYPES = ['slides', 'video', 'document', 'link', 'exam'];
const sizeLabel = (b) => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB');

function avgCurve(courses) {
    const out = [];
    for (let w = 0; w < WEEKS; w++) {
        const vals = courses.map((c) => (c.workload || [])[w]).filter((v) => v != null && !isNaN(v));
        out.push(vals.length ? Math.round(mean(vals)) : 0);
    }
    return out;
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

async function courseLabel(userId, courseId) {
    if (!courseId || courseId === 'all') return 'All courses';
    const c = await one('SELECT code FROM courses WHERE id = $1 AND professor_id = $2', [courseId, userId]);
    return c ? c.code : 'All courses';
}

router.get(
    '/dashboard',
    wrap(async (req, res) => {
        const uid = req.user.id;
        await generateRecommendations(uid).catch(console.error);
        const courses = await myCourses(uid, req.query.course);
        const curve = avgCurve(courses);
        const ins = await insightsFor(courses);
        const alerts = [];
        curve.forEach((v, i) => {
            if (v >= 75)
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
            `SELECT course_id, COUNT(*) FILTER (WHERE risk >= 70)::int AS n
               FROM risk_students WHERE professor_id = $1 GROUP BY course_id`,
            [uid],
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

function docOut(r) {
    return {
        id: r.id,
        name: r.name,
        type: r.type,
        courseId: r.course_id,
        courseCode: r.course_code || '',
        week: r.week || null,
        uploadedAt: r.uploaded_at,
        status: r.status,
        size: num(r.size),
        summary: r.summary || null,
        issues: r.issues || [],
    };
}

const DOC_SELECT = `SELECT d.id, d.professor_id, d.course_id, d.name, d.type, d.status, d.size, d.file_path, d.week, d.summary, d.issues, d.uploaded_at, c.code AS course_code
    FROM documents d LEFT JOIN courses c ON c.id = d.course_id`;
router.get(
    '/documents',
    wrap(async (req, res) => {
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
        const docs = await rows(`${DOC_SELECT} WHERE d.professor_id = $1 ORDER BY d.uploaded_at DESC LIMIT $2 OFFSET $3`, [
            req.user.id,
            limit,
            offset,
        ]);
        const total = await one('SELECT COUNT(*)::int AS n FROM documents WHERE professor_id = $1', [req.user.id]);
        const courses = await myCourses(req.user.id);
        res.json({
            documents: docs.map(docOut),
            total: num(total && total.n),
            courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.name })),
        });
    }),
);

router.post(
    '/documents',
    upload.single('file'),
    wrap(async (req, res) => {
        const drop = () => {
            if (req.file) fs.unlink(req.file.path, () => {});
        };
        if (!req.file) return fail(res, 400, 'Unsupported file type or file is larger than 20 MB.', 'INVALID_FILE_OR_SIZE');
        if (!looksRight(req.file)) {
            drop();
            return fail(res, 400, 'The file content does not match its type.', 'FILE_CONTENT_MISMATCH');
        }

        const rawCourseId = req.body && req.body.courseId != null ? String(req.body.courseId).trim() : '';
        if (!rawCourseId || !isId(rawCourseId)) {
            drop();
            return fail(res, 400, 'Please select a course for this document.', 'MISSING_COURSE_ID');
        }

        const c = await one('SELECT id FROM courses WHERE id = $1 AND professor_id = $2', [rawCourseId, req.user.id]);
        if (!c) {
            drop();
            return fail(res, 400, 'Unknown course.', 'COURSE_NOT_FOUND');
        }

        const type = DOC_TYPES.indexOf(req.body.type) >= 0 ? req.body.type : 'syllabus';
        const rawWeek = parseInt(req.body.week, 10);
        const week = rawWeek >= 1 && rawWeek <= WEEKS ? rawWeek : null;

        const row = await one(
            `INSERT INTO documents (professor_id, course_id, name, type, status, size, file_path, week)
            VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7) RETURNING id`,
            [
                req.user.id,
                c.id,
                Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
                type,
                req.file.size,
                req.file.filename,
                week,
            ],
        );
        const doc = await one(`${DOC_SELECT} WHERE d.id = $1`, [row.id]);
        res.status(201).json({ document: docOut(doc) });
    }),
);

function readLimited(entry, limit) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        const stream = entry.nodeStream();
        stream.on('data', (c) => {
            size += c.length;
            if (size > limit) {
                stream.destroy();
                reject(new Error('too big'));
            } else chunks.push(c);
        });
        stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        stream.on('error', reject);
    });
}

function convertOld(file, targetExt) {
    return new Promise((resolve, reject) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-'));
        const args = [
            '--headless',
            '-env:UserInstallation=' + pathToFileURL(path.join(dir, 'profile')).href,
            '--convert-to',
            targetExt,
            '--outdir',
            dir,
            file,
        ];
        execFile(config.soffice, args, { timeout: 90000 }, (err) => {
            const out = path.join(dir, path.basename(file, path.extname(file)) + '.' + targetExt);
            if (err || !fs.existsSync(out)) {
                fs.rmSync(dir, { recursive: true, force: true });
                return reject(err || new Error('conversion failed'));
            }
            resolve({ out: out, dir: dir });
        });
    });
}

async function analyzeFile(doc) {
    if (!doc.file_path) return { error: 'No file is stored for this document.' };
    const file = path.join(UPLOAD_DIR, path.basename(doc.file_path));
    if (!fs.existsSync(file)) return { error: 'File is missing on the server.' };

    const ext = path.extname(file).toLowerCase();
    if (ext !== '.doc' && ext !== '.ppt') return analyzeReadable(doc, file);

    let converted;
    try {
        converted = await convertOld(file, ext === '.doc' ? 'docx' : 'pptx');
    } catch (e) {
        return { error: 'Old .doc/.ppt files need LibreOffice on the server. Save the file as .docx/.pptx and upload it again.' };
    }
    try {
        return await analyzeReadable(doc, converted.out);
    } finally {
        fs.rmSync(converted.dir, { recursive: true, force: true });
    }
}

const decodeXml = (s) =>
    s
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');

const wc = (s) => (String(s).match(/\S+/g) || []).length;

function chunkWords(text, size) {
    const w = String(text).split(/\s+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < w.length; i += size) out.push(w.slice(i, i + size).join(' '));
    return out;
}

function weekFromName(name) {
    const m = String(name).match(/(?:^|[^a-z])(?:week|wk)[\s_\-]*(\d{1,2})/i);
    const n = m ? parseInt(m[1], 10) : 0;
    return n >= 1 && n <= WEEKS ? n : null;
}

async function analyzeReadable(doc, file) {
    const ext = path.extname(file).toLowerCase();
    let text = '';
    let pages = 0;
    let heavy = 0;
    let unitsRaw = [];
    let design = null;

    if (ext === '.pdf') {
        try {
            const r = await parseInWorker(file, ext);
            text = r.text;
            pages = r.pages;
            unitsRaw = (r.units || []).map((t) => ({ t: t, p: 0 }));
        } catch (e) {
            return { error: 'Could not read this PDF: ' + e.message };
        }
    } else if (ext === '.docx') {
        try {
            const zip = await require('jszip').loadAsync(fs.readFileSync(file));
            if (!zip.files['word/document.xml']) return { error: 'This is not a valid Word file.' };
            const xml = await readLimited(zip.files['word/document.xml'], 20 * 1024 * 1024);
            if (doc.type !== 'lecture') {
                design = { fonts: {}, runs: 0, small: 0, picSlides: 0, slides: 0 };
                let m;
                const fre = /<w:rFonts [^>]*w:ascii="([^"]+)"/g;
                while ((m = fre.exec(xml))) design.fonts[m[1]] = (design.fonts[m[1]] || 0) + 1;
                const sre = /<w:sz w:val="(\d+)"/g;
                while ((m = sre.exec(xml))) {
                    design.runs++;
                    if (parseInt(m[1], 10) < 24) design.small++;
                }
            }
            text = (await parseInWorker(file, ext)).text;
            unitsRaw = chunkWords(text, 250).map((t) => ({ t: t, p: 0 }));
        } catch (e) {
            return { error: 'This file is too large or malformed to analyze.' };
        }
    } else if (ext === '.pptx') {
        const slides = [];
        design = { fonts: {}, runs: 0, small: 0, picSlides: 0, slides: 0 };
        try {
            const zip = await require('jszip').loadAsync(fs.readFileSync(file));
            const num = (n) => parseInt(n.match(/(\d+)\.xml$/)[1], 10);
            const names = Object.keys(zip.files)
                .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
                .sort((a, b) => num(a) - num(b));
            if (names.length > 500) return { error: 'This presentation has too many slides to analyze (max 500).' };
            let total = 0;
            for (const n of names) {
                const xml = await readLimited(zip.files[n], 5 * 1024 * 1024);
                total += xml.length;
                if (total > 40 * 1024 * 1024) throw new Error('too big');

                const paras = xml
                    .split('</a:p>')
                    .map((p) => (p.match(/<a:t(?: [^>]*)?>[^<]*<\/a:t>/g) || []).map((s) => s.replace(/<[^>]+>/g, '')).join(''))
                    .filter((s) => s.trim());
                const hasPic = /<p:pic[ >]/.test(xml);
                slides.push({ t: decodeXml(paras.join('\n')), p: hasPic ? 1 : 0 });

                let m;
                const fre = /<a:latin typeface="([^"]+)"/g;
                while ((m = fre.exec(xml))) design.fonts[m[1]] = (design.fonts[m[1]] || 0) + 1;
                const sre = / sz="(\d+)"/g;
                while ((m = sre.exec(xml))) {
                    design.runs++;
                    if (parseInt(m[1], 10) < 1400) design.small++;
                }
                if (hasPic) design.picSlides++;
                design.slides++;
            }
        } catch (e) {
            return { error: 'This file is too large or malformed to analyze.' };
        }
        text = slides.map((s) => s.t).join('\n');
        pages = slides.length;
        heavy = slides.filter((s) => wc(s.t) > 150).length;
        unitsRaw = slides;
    } else {
        return { error: 'Text analysis supports PDF, DOCX and PPTX files.' };
    }

    const words = (text.match(/\S+/g) || []).length;
    if (words < 30) return { error: 'No readable text found (is it a scanned file?).' };
    if (!pages) pages = Math.max(1, Math.round(words / 450));

    const course = doc.course_id ? await one('SELECT clos FROM courses WHERE id = $1', [doc.course_id]) : null;
    const courseClos = (course && course.clos) || [];
    const ai = await reviewDocument(text.slice(0, 40000), doc.type, courseClos, doc.professor_id);

    const mentioned = new Set((text.match(/\bCLO\s*-?\s*\d+/gi) || []).map((s) => s.replace(/\D/g, '')));
    const cloCount = ai && courseClos.length ? ai.covered.length : mentioned.size;
    const perPage = Math.round(words / pages);
    const limit = doc.type === 'lecture' ? 120 : 500;
    let skills = null;
    let score = 100;
    const issues = [];
    if (!cloCount && doc.type === 'syllabus') {
        score -= 25;
        issues.push({ severity: 'high', text: 'No learning outcomes (CLO1, CLO2...) are mentioned or clearly addressed.' });
    }
    if (perPage > limit) {
        score -= 20;
        issues.push({ severity: 'medium', text: 'Very dense: about ' + perPage + ' words per page (aim for under ' + limit + ').' });
    }
    if (heavy) {
        score -= Math.min(20, heavy * 2);
        issues.push({
            severity: heavy > 5 ? 'high' : 'medium',
            text: heavy + ' slide' + (heavy > 1 ? 's have' : ' has') + ' more than 150 words.',
        });
    }
    if (words < 150) {
        score -= 15;
        issues.push({ severity: 'medium', text: 'The document is very short (' + words + ' words).' });
    }

    if (doc.type === 'assignment') {
        const hrs = doc.course_id
            ? await one(
                  `SELECT AVG(COALESCE(est_hours, $2::numeric)) AS h FROM course_assessments WHERE course_id = $1 AND type = 'assignment'`,
                  [doc.course_id, config.scoring.hours.assignment],
              )
            : null;
        const aq = analyzeAssignment(text, { expectedHours: hrs && hrs.h ? Number(hrs.h) : config.scoring.hours.assignment });
        aq.issues.forEach((i) => {
            issues.push(i);
            score -= i.severity === 'high' ? 15 : 7;
        });
        skills = aq.skills;
    }

    if (design && (doc.type === 'exam' || doc.type === 'assignment')) {
        const fonts = Object.keys(design.fonts).filter((k) => k[0] !== '+');
        const smallPct = design.runs ? Math.round((design.small / design.runs) * 100) : 0;
        if (fonts.length > 2) {
            score -= 5;
            issues.push({
                severity: 'medium',
                text: fonts.length + ' different fonts are used (' + fonts.slice(0, 3).join(', ') + '). Use one or two.',
            });
        }
        if (smallPct > 20) {
            score -= 5;
            issues.push({ severity: 'medium', text: smallPct + '% of the text is smaller than 12pt.' });
        }
    }

    if (ai) {
        score = Math.round((Math.max(score, 0) + ai.clarity) / 2);
        const missing = courseClos.filter((c) => ai.covered.indexOf(c.code) < 0).map((c) => c.code);
        if (doc.type === 'syllabus') issues.push({ severity: 'medium', text: 'Not clearly addressed: ' + missing.join(', ') + '.' });
        ai.issues.forEach((i) => issues.push(i));
    }

    let topicsAuto = null;
    if (doc.type === 'syllabus' && doc.course_id) topicsAuto = await extractSyllabusTopics(text, doc.professor_id);
    const units = unitsRaw.slice(0, 600).map((u) => ({ t: String(u.t).slice(0, 4000), w: wc(u.t), p: u.p || 0 }));
    return {
        score: Math.max(0, Math.min(100, score)),
        pages: pages,
        clos: cloCount,
        issues: issues.slice(0, 10),
        units: units,
        design: design,
        week: doc.week || weekFromName(doc.name),
        bloom: ai ? ai.bloom : null,
        topicsAuto: topicsAuto,
        skills: skills,
    };
}

router.post(
    '/documents/:id/analyze',
    wrap(async (req, res) => {
        const doc = await one('SELECT * FROM documents WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!doc) return fail(res, 404, 'Document not found.', 'DOCUMENT_NOT_FOUND');

        const a = await analyzeFile(doc);
        if (a.error) return fail(res, 422, a.error, 'DOCUMENT_ANALYSIS_FAILED');

        const flagged = a.score < 65 || a.issues.some((i) => i.severity === 'high');
        const summary = { score: a.score, pages: a.pages, clos: a.clos };
        if (a.skills) summary.skills = a.skills;
        if (a.bloom) summary.bloom = a.bloom;

        await pool.query(`UPDATE documents SET status = $1, summary = $2, issues = $3, units = $4, design = $5, week = $6 WHERE id = $7`, [
            flagged ? 'flagged' : 'analyzed',
            JSON.stringify(summary),
            JSON.stringify(a.issues),
            JSON.stringify(a.units),
            a.design ? JSON.stringify(a.design) : null,
            a.week,
            doc.id,
        ]);

        if (doc.course_id) {
            let rebuild = doc.type === 'lecture';

            if (doc.type === 'syllabus' && a.topicsAuto && a.topicsAuto.length) {
                const t = await pool.query(
                    `UPDATE courses SET topics = $1, topics_source = 'auto'
                      WHERE id = $2 AND professor_id = $3
                        AND (topics_source IS DISTINCT FROM 'manual' OR jsonb_array_length(topics) = 0)`,
                    [JSON.stringify(a.topicsAuto), doc.course_id, req.user.id],
                );
                if (t.rowCount) rebuild = true;
            }
            if (rebuild) await rebuildLectureSet(req.user.id, doc.course_id).catch((err) => console.error('[lecture]', err));
        }

        const fresh = await one(`${DOC_SELECT} WHERE d.id = $1`, [doc.id]);
        await refreshRecs(req.user.id);
        res.json({ document: docOut(fresh) });
    }),
);

router.get(
    '/documents/:id/download',
    wrap(async (req, res) => {
        const doc = await one('SELECT * FROM documents WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!doc || !doc.file_path) return fail(res, 404, 'Document not found.', 'DOCUMENT_NOT_FOUND');
        const file = path.join(UPLOAD_DIR, path.basename(doc.file_path));
        if (!fs.existsSync(file)) return fail(res, 404, 'File is missing on the server.', 'FILE_NOT_FOUND');
        res.download(file, doc.name);
    }),
);

router.delete(
    '/documents/:id',
    wrap(async (req, res) => {
        const doc = await one('DELETE FROM documents WHERE id = $1 AND professor_id = $2 RETURNING file_path, type, course_id', [
            req.params.id,
            req.user.id,
        ]);
        if (!doc) return fail(res, 404, 'Document not found.', 'DOCUMENT_NOT_FOUND');
        if (doc.file_path) fs.unlink(path.join(UPLOAD_DIR, path.basename(doc.file_path)), () => {});
        if (doc.type === 'lecture' && doc.course_id) await rebuildLectureSet(req.user.id, doc.course_id).catch(() => {});
        await refreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

function jsonOut(r) {
    return Object.assign({}, r.data, { id: String(r.id), courseId: r.course_id });
}

router.get(
    '/exams',
    wrap(async (req, res) => {
        const withCourse = isId(req.query.course);
        const list = await rows(
            'SELECT * FROM exams WHERE professor_id = $1' + (withCourse ? ' AND course_id = $2' : '') + ' ORDER BY id',
            withCourse ? [req.user.id, req.query.course] : [req.user.id],
        );
        res.json({ exams: list.map(jsonOut) });
    }),
);

router.delete(
    '/exams/:id',
    wrap(async (req, res) => {
        const r = await pool.query('DELETE FROM exams WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!r.rowCount) return fail(res, 404, 'Exam not found.', 'EXAM_NOT_FOUND');
        await refreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.post(
    '/exams/:id/analyze',
    wrap(async (req, res) => {
        const exam = await one('SELECT * FROM exams WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!exam) return fail(res, 404, 'Exam not found.', 'EXAM_NOT_FOUND');

        if (!exam.source_csv) {
            return fail(
                res,
                422,
                'This exam has no saved results file. Import the CSV again from the course card (Import exam).',
                'EXAM_CSV_MISSING',
            );
        }

        const course = exam.course_id ? await one('SELECT clos FROM courses WHERE id = $1', [exam.course_id]) : null;

        let result;
        try {
            result = analyzeExamCsv(exam.source_csv, (course && course.clos) || [], {
                units: await courseUnits(req.user.id, exam.course_id),
                duration: (exam.data || {}).duration || 0,
            });
        } catch (e) {
            return fail(res, 422, e.message, 'EXAM_ANALYSIS_FAILED');
        }

        const data = Object.assign({}, exam.data, result);
        const updated = await one('UPDATE exams SET data = $1, analyzed_at = NOW() WHERE id = $2 RETURNING *', [
            JSON.stringify(data),
            exam.id,
        ]);
        await refreshRecs(req.user.id);
        res.json({ exam: jsonOut(updated) });
    }),
);

const { buildLectureSet, classify } = require('../services/lectureAnalyzer');
async function courseUnits(uid, courseId) {
    if (!courseId) return [];
    const docs = await rows(
        `SELECT units FROM documents WHERE course_id = $1 AND professor_id = $2 AND type = 'lecture' AND units IS NOT NULL`,
        [courseId, uid],
    );
    return [].concat.apply(
        [],
        docs.map((d) => (d.units || []).map((u) => u.t)),
    );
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
            docs.forEach((d) => (d.units || []).forEach((u) => all.push({ t: u.t })));
            aiTopics = await reviewTopics(all, topics, uid);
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

router.get(
    '/lectures',
    wrap(async (req, res) => {
        const withCourse = isId(req.query.course);
        const list = await rows(
            'SELECT * FROM lectures WHERE professor_id = $1' + (withCourse ? ' AND course_id = $2' : '') + ' ORDER BY id',
            withCourse ? [req.user.id, req.query.course] : [req.user.id],
        );
        res.json({ lectures: list.map(jsonOut) });
    }),
);

router.post(
    '/lectures/:id/analyze',
    wrap(async (req, res) => {
        const lecture = await one('SELECT * FROM lectures WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!lecture) return fail(res, 404, 'Lecture set not found.', 'LECTURE_NOT_FOUND');
        if (!lecture.course_id) return fail(res, 422, 'This lecture set is not linked to a course.', 'LECTURE_UNLINKED_COURSE');

        const updated = await rebuildLectureSet(req.user.id, lecture.course_id, { force: true });
        if (!updated) {
            return fail(
                res,
                422,
                'No analyzed lecture files yet. Upload lecture slides in Documents and press Analyze first.',
                'NO_ANALYZED_LECTURES',
            );
        }
        await refreshRecs(req.user.id);
        res.json({ lecture: jsonOut(updated) });
    }),
);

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

router.get(
    '/risk',
    wrap(async (req, res) => {
        const uid = req.user.id;
        const courses = await myCourses(uid);
        const params = [uid];
        let where = 'r.professor_id = $1';
        if (req.query.course && req.query.course !== 'all' && isId(req.query.course)) {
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
            { label: 'Heavy weekly workload', pct: pct((s) => s.workload >= 24) },
            { label: 'Low attendance', pct: pct((s) => s.attendance != null && s.attendance < 70) },
            { label: 'Declining grade trend', pct: pct((s) => s.trend < 0) },
            { label: 'Low grade average', pct: pct((s) => s.grade < 60) },
        ].sort((a, b) => b.pct - a.pct);

        const scoped = courses.filter((c) => !req.query.course || req.query.course === 'all' || String(c.id) === String(req.query.course));
        const weeklyWorkload = avgCurve(scoped);
        const alerts = [];
        const peak = Math.max.apply(null, weeklyWorkload.concat([0]));
        if (peak >= 75)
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

        const interventions = await rows(
            `SELECT i.id, s.name AS student, i.type, i.status, i.created_at AS date
         FROM interventions i JOIN risk_students s ON s.id = i.student_id
         WHERE i.professor_id = $1 ORDER BY i.created_at DESC LIMIT 20`,
            [uid],
        );

        res.json({
            courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.name })),
            students: list,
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
        const ids = Array.isArray(req.body.studentIds) ? req.body.studentIds.map(Number).filter(Number.isInteger) : [];
        if (!ids.length) return fail(res, 400, 'No students selected.', 'NO_STUDENTS_SELECTED');

        const list = await rows(
            `SELECT r.id, r.name, r.grade, c.name AS course_name, u.email
         FROM risk_students r JOIN users u ON u.id = r.user_id LEFT JOIN courses c ON c.id = r.course_id
         WHERE r.professor_id = $1 AND r.id = ANY($2::int[])
           AND COALESCE(u.preferences->'notifications'->>'email', 'true') <> 'false'`,
            [req.user.id, ids],
        );
        if (!list.length) {
            return fail(
                res,
                400,
                'None of the selected students can be emailed (no account, or email notifications are off).',
                'NO_ELIGIBLE_RECIPIENTS',
            );
        }

        let sent = 0;
        const failed = [];
        for (const s of list) {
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
                await pool.query('UPDATE risk_students SET notified = TRUE, last_notified_at = NOW() WHERE id = $1', [s.id]);
                sent++;
            } catch (err) {
                if (err.code === 'MAIL_OFF') return fail(res, 503, err.message, 'MAIL_OFF');
                console.error('[mail]', err.message);
                failed.push(s.name);
            }
        }
        res.json({ notified: sent, skipped: ids.length - list.length, failed: failed });
    }),
);

router.post(
    '/risk/interventions',
    wrap(async (req, res) => {
        const type = String(req.body.type || '');
        if (INTERVENTIONS.indexOf(type) < 0) return fail(res, 400, 'Invalid intervention type.', 'INVALID_INTERVENTION_TYPE');
        const s = await one('SELECT id, name FROM risk_students WHERE id = $1 AND professor_id = $2', [req.body.studentId, req.user.id]);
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
    const risk = await one('SELECT COUNT(*)::int AS n FROM risk_students WHERE professor_id = $1 AND risk >= 70', [uid]);
    const b = {
        peakWorkload: Math.max.apply(null, curve.concat([0])),
        overloadWeeks: curve.filter((v) => v >= 75).length,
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
        await generateRecommendations(req.user.id).catch(console.error);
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

        const r = await pool.tx(async (client) => {
            const rec = (
                await client.query('SELECT * FROM recommendations WHERE id = $1 AND professor_id = $2 FOR UPDATE', [
                    req.params.id,
                    req.user.id,
                ])
            ).rows[0];
            if (!rec) return null;

            let shiftDays = 0;
            if (rec.action_type === 'move_assessment' && rec.target_id) {
                if (action === 'apply' && rec.status !== 'applied') shiftDays = 7;
                if (action === 'revert' && rec.status === 'applied') shiftDays = -7;
            }

            if (shiftDays) {
                const moved = (
                    await client.query(
                        `UPDATE course_assessments SET due_at = due_at + make_interval(days => $1::int)
                          WHERE id = $2 AND professor_id = $3 RETURNING course_id`,
                        [shiftDays, rec.target_id, req.user.id],
                    )
                ).rows[0];
                if (moved) {
                    await client.query(
                        `UPDATE assessments SET due_at = due_at + make_interval(days => $1::int)
                          WHERE course_assessment_id = $2`,
                        [shiftDays, rec.target_id],
                    );
                    courseToRecompute = moved.course_id;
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

        if (!r) return fail(res, 404, 'Recommendation not found.', 'RECOMMENDATION_NOT_FOUND');
        if (courseToRecompute) await recomputeCourse(courseToRecompute);
        res.json({ recommendation: recOut(r) });
    }),
);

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

const TYPE_LABEL = { course: 'Course Quality', clo: 'CLO Alignment', exam: 'Exam Analysis', risk: 'Student Risk', abet: 'ABET Summary' };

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
            const overloaded = curve.filter((v) => v >= 75).length;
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
                outRows.push([c.code, x.code, x.text || '', pct, pct >= 70 ? 'Met' : pct >= 50 ? 'Partial' : 'Below target']);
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
                ['Heavy weekly workload', pct((s) => num(s.workload) >= 24)],
                ['Low attendance', pct((s) => s.attendance != null && num(s.attendance) < 70)],
                ['Declining grade trend', pct((s) => num(s.trend) < 0)],
                ['Low grade average', pct((s) => num(s.grade) < 60)],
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
    if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
};
const fileBase = (r) => r.title.replace(/[^\p{L}\p{N}\-]+/gu, '_');
const dispo = (name) =>
    'attachment; filename="' + name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '') + "\"; filename*=UTF-8''" + encodeURIComponent(name);
const ARABIC = /[\u0600-\u06FF]/;
const reportDate = (r) => new Date(r.created_at || Date.now()).toISOString().slice(0, 10);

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
            const ws = wb.addWorksheet(t.name.slice(0, 30));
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

        const validStart = /^\d{4}-\d{2}-\d{2}$/.test(termStart) && !isNaN(new Date(termStart).getTime());

        if (termStart && !validStart) return fail(res, 400, 'Please choose a valid start date.', 'INVALID_START_DATE');
        if (code.length > 20 || name.length > 120 || term.length > 40) {
            return fail(res, 400, 'One of the fields is too long.', 'FIELD_TOO_LONG');
        }

        for (let i = 0; i < 5; i++) {
            const joinCode = crypto.randomBytes(4).toString('hex').toUpperCase();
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
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
        await recomputeCourse(course.id);
        await rebuildLectureSet(req.user.id, course.id).catch((err) => console.error('[lecture]', err));
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
        await refreshRecs(req.user.id);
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
              WHERE course = $1 AND student_id IN (SELECT student_id FROM enrollments WHERE course_id = $2)
              GROUP BY title, text, date_trunc('minute', created_at)
              ORDER BY 3 DESC LIMIT 50`,
            [course.code, course.id],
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
            `INSERT INTO student_announcements (student_id, course, title, text)
         SELECT e.student_id, $2::text, $3::text, $4::text FROM enrollments e WHERE e.course_id = $1`,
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
            await client.query(
                `DELETE FROM student_announcements a USING enrollments e
             WHERE e.course_id = $1 AND a.student_id = e.student_id AND a.course = $2`,
                [course.id, course.code],
            );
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
        await refreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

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

    // browser print page: external CSS (CSP blocks inline <style>); puppeteer PDF: inline CSS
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
    const page = await (await getBrowser()).newPage();
    try {
        await page.setContent(html, { waitUntil: 'load' });
        return Buffer.from(
            await page.pdf({ format: 'A4', printBackground: true, margin: { top: '15mm', bottom: '15mm', left: '12mm', right: '12mm' } }),
        );
    } finally {
        await page.close();
    }
}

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
            `INSERT INTO community_posts (course_id, author_id, kind, parent_id, title, body)
             VALUES ($1, $2, 'answer', $3, $4, $5)
             RETURNING id, parent_id AS "parentId", kind, title, body, url, created_at AS "createdAt"`,
            [course.id, req.user.id, parent.id, parent.title || '', body],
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

router.post(
    '/courses/:id/exams',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const b = req.body || {};
        const title = String(b.title || '')
            .trim()
            .slice(0, 120);
        const kind = ['Midterm', 'Quiz', 'Final', 'Exam'].indexOf(b.kind) >= 0 ? b.kind : 'Exam';
        const date = String(b.date || '');
        if (!title) return fail(res, 400, 'Please enter a title.', 'MISSING_EXAM_TITLE');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(res, 400, 'Please choose the exam date.', 'INVALID_EXAM_DATE');

        let assessmentId = null;
        if (b.assessmentId !== '' && b.assessmentId != null) {
            assessmentId = parseInt(b.assessmentId, 10);
            if (!Number.isInteger(assessmentId) || assessmentId <= 0) {
                return fail(res, 400, 'Invalid assessment.', 'INVALID_ASSESSMENT_ID');
            }
            const ca = await one('SELECT id FROM course_assessments WHERE id = $1 AND course_id = $2', [assessmentId, course.id]);
            if (!ca) return fail(res, 404, 'Assessment not found.', 'ASSESSMENT_NOT_FOUND');
        }

        const duration = Math.max(0, Math.min(300, parseInt(b.duration, 10) || 0));
        let result;
        try {
            result = analyzeExamCsv(String(b.csv || ''), course.clos || [], {
                units: await courseUnits(req.user.id, course.id),
                duration: duration,
            });
        } catch (e) {
            return fail(res, 400, e.message, 'EXAM_CSV_INVALID');
        }

        const data = Object.assign({ title: title, kind: kind, course: course.code, date: date }, result);
        const r = await one(
            'INSERT INTO exams (professor_id, course_id, data, analyzed_at, source_csv) VALUES ($1, $2, $3, NOW(), $4) RETURNING id',
            [req.user.id, course.id, JSON.stringify(data), String(b.csv || '')],
        );

        let updatedGrades = 0;
        if (assessmentId && Array.isArray(result.roster)) {
            const map = await rows(
                `SELECT e.student_id, u.university_id FROM enrollments e
                 JOIN users u ON u.id = e.student_id WHERE e.course_id = $1`,
                [course.id],
            );
            const byUid = {};
            map.forEach((m) => {
                if (m.university_id != null) byUid[String(m.university_id).trim()] = m.student_id;
            });
            const scoresPayload = result.roster
                .filter((item) => byUid[item.id] != null)
                .map((item) => ({ sid: byUid[item.id], score: item.pct }));

            if (scoresPayload.length) {
                await pool.tx(async (client) => {
                    for (const s of scoresPayload) {
                        const up = await client.query(
                            `UPDATE assessments a SET score = $1, status = 'done'
                             FROM enrollments e
                             WHERE a.enrollment_id = e.id AND e.course_id = $2 AND a.course_assessment_id = $3 AND a.student_id = $4`,
                            [s.score, course.id, assessmentId, s.sid],
                        );
                        updatedGrades += up.rowCount || 0;
                    }
                });
                await recomputeCourse(course.id);
            }
        }

        await refreshRecs(req.user.id);
        res.status(201).json({ id: r.id, updatedGrades: updatedGrades });
    }),
);

router.post(
    '/courses/:id/exams/precheck',
    wrap(async (req, res) => {
        const course = await ownCourse(req, res);
        if (!course) return;
        const b = req.body || {};
        const lines = String(b.questions || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 100);
        if (!lines.length) return fail(res, 400, 'Paste at least one question.', 'MISSING_EXAM_QUESTIONS');
        const duration = Math.max(0, Math.min(300, parseInt(b.duration, 10) || 0));

        const known = (course.clos || []).map((c) => c.code);
        const questions = lines.map((line, i) => {
            const p = line.split('|').map((s) => s.trim());
            return {
                id: 'Q' + (i + 1),
                text: p[0],
                rawType: p[1] || '',
                clo: (p[2] || '').toUpperCase() || '—',
                bloom: p[3] || classify({ t: p[0], w: wc(p[0]) }),
                avgTime: 0,
            };
        });
        const extra = enrichExam(
            questions,
            { text: true, type: questions.map((q) => q.rawType) },
            { units: await courseUnits(req.user.id, course.id), duration: duration },
        );

        const warnings = [];
        questions.forEach((q) => {
            if (q.ambiguity.length)
                warnings.push({ severity: 'medium', title: q.id + ': possible ambiguity', text: q.ambiguity.join('; ') + '.' });
            if (q.inScope === false)
                warnings.push({
                    severity: 'high',
                    title: q.id + ': not found in the lecture slides',
                    text: 'Only ' + q.slideMatch + '% of its key words appear in the slides. Make sure it was taught.',
                });
            if (q.clo !== '—' && known.length && known.indexOf(q.clo) < 0)
                warnings.push({ severity: 'high', title: q.id + ': unknown ' + q.clo, text: 'This CLO is not defined for the course.' });
        });
        const used = new Set(questions.map((q) => q.clo));
        const missing = known.filter((c) => !used.has(c));
        if (missing.length)
            warnings.push({
                severity: 'medium',
                title: 'CLOs without a question',
                text: missing.join(', ') + ' are not assessed by this draft.',
            });
        const lower = questions.filter((q) => q.bloom === 'Remember' || q.bloom === 'Understand').length / questions.length;
        if (questions.length >= 4 && lower > 0.6)
            warnings.push({
                severity: 'medium',
                title: 'Draft is recall-heavy',
                text: Math.round(lower * 100) + '% of the questions test remembering or understanding.',
            });
        const tc = extra.timeCheck;
        if (tc && tc.status === 'short')
            warnings.push({
                severity: 'high',
                title: 'Time looks too short',
                text: 'The questions need about ' + tc.neededMin + ' min but the exam gives ' + tc.durationMin + ' min.',
            });
        if (tc && tc.status === 'long')
            warnings.push({
                severity: 'medium',
                title: 'Time looks too long',
                text: 'The questions need about ' + tc.neededMin + ' min but the exam gives ' + tc.durationMin + ' min.',
            });
        if (!extra.scoped)
            warnings.push({
                severity: 'medium',
                title: 'Slide check is off',
                text: 'Upload and analyze the lecture slides first so questions can be matched to them.',
            });

        res.json({
            questions: questions.map((q) => ({
                id: q.id,
                text: q.text,
                type: q.type,
                typeSource: q.typeSource,
                clo: q.clo,
                bloom: q.bloom,
                slideMatch: q.slideMatch,
                inScope: q.inScope,
            })),
            warnings: warnings,
            timeCheck: tc,
            scoped: extra.scoped,
        });
    }),
);

async function closeBrowser() {
    if (!browserPromise) return;
    try {
        (await browserPromise).close();
    } catch (e) {
        /* already closed or never started */
    }
}

module.exports = router;
module.exports.closeBrowser = closeBrowser;
module.exports.removeStudentFromCourse = removeStudentFromCourse;
module.exports.buildAndSaveReport = buildAndSaveReport;
