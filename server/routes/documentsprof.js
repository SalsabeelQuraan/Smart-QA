/* Smart QA - server/routes/documentsprof.js
   Documents, exams and lecture-set API (mounted via professor.js at /api/professor):

     GET    /documents                       POST /documents (multipart: file, type, courseId, week?)
     POST   /documents/:id/analyze           GET  /documents/:id/download     DELETE /documents/:id
     GET    /exams                           POST /exams/:id/analyze          DELETE /exams/:id
     POST   /courses/:id/exams               POST /courses/:id/exams/precheck
     GET    /lectures                        POST /lectures/:id/analyze

   Requires: jszip (docx/pptx parsing), optional LibreOffice for old .doc/.ppt
*/
const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const config = require('../config');
const pool = require('../db');
const { officeLimit, aiLimit } = require('../limit');
const { recomputeCourse } = require('../services/courseLoad');
const { analyzeAssignment } = require('../services/assignmentQuality');
const { enrichExam } = require('../services/examQuality');
const { analyzeExamCsv } = require('../services/examImport');
const { parseInWorker } = require('../services/docText');
const { reviewDocument } = require('../services/aiReview');
const { extractSyllabusTopics } = require('../services/syllabusTopics');
const { classify } = require('../services/lectureAnalyzer');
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
    num,
    refreshRecs,
    myCourses,
    ownCourse,
    rebuildLectureSet,
} = require('./professorShared');

const router = express.Router();
applyParams(router);

const DOC_TYPES = ['syllabus', 'lecture', 'exam', 'assignment'];

function createSemaphore(maxConcurrent, maxQueue = 10) {
    let active = 0;
    const queue = [];

    function next() {
        if (active >= maxConcurrent || !queue.length) return;
        active++;
        const resolve = queue.shift();
        let released = false;
        resolve(() => {
            if (released) return;
            released = true;
            active--;
            next();
        });
    }

    return function acquire() {
        if (active < maxConcurrent) {
            active++;
            let released = false;
            return Promise.resolve(() => {
                if (released) return;
                released = true;
                active--;
                next();
            });
        }
        if (queue.length >= maxQueue) {
            return Promise.resolve(null);
        }
        return new Promise((resolve) => {
            queue.push(resolve);
        });
    };
}

const acquireAnalysisSlot = createSemaphore(2, 10);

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
    return officeLimit(
        () =>
            new Promise((resolve, reject) => {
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
            }),
    );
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
            const slideNo = (n) => parseInt(n.match(/(\d+)\.xml$/)[1], 10);
            const names = Object.keys(zip.files)
                .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
                .sort((a, b) => slideNo(a) - slideNo(b));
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
    const ai = await aiLimit(() => reviewDocument(text.slice(0, 40000), doc.type, courseClos, doc.professor_id));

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
        if (doc.type === 'syllabus') {
            const cleanMissing = Array.isArray(missing) ? missing.map((item) => String(item ?? '').trim()).filter(Boolean) : [];

            if (cleanMissing.length > 0) {
                issues.push({
                    severity: 'medium',
                    text: 'Not clearly addressed: ' + cleanMissing.join(', ') + '.',
                });
            }
        }
        ai.issues.forEach((i) => issues.push(i));
    }

    let topicsAuto = null;
    if (doc.type === 'syllabus' && doc.course_id) {
        topicsAuto = await aiLimit(() => extractSyllabusTopics(text, doc.professor_id));
    }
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
        if (!isId(req.params.id)) return fail(res, 400, 'Invalid document ID.', 'INVALID_DOCUMENT_ID');
        const doc = await one('SELECT * FROM documents WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!doc) return fail(res, 404, 'Document not found.', 'DOCUMENT_NOT_FOUND');

        const releaseSlot = await acquireAnalysisSlot();
        if (!releaseSlot) {
            return fail(res, 429, 'Document analysis queue is currently busy. Please try again in a moment.', 'ANALYSIS_BUSY');
        }

        let a;
        try {
            a = await analyzeFile(doc);
        } finally {
            releaseSlot();
        }
        if (a.error) return fail(res, 422, a.error, 'DOCUMENT_ANALYSIS_FAILED');

        const flagged = a.issues.some((i) => i.severity === 'high') || a.score < 65;
        const summary = {
            score: a.score,
            pages: a.pages,
            clos: a.clos,
            skills: a.skills || undefined,
            bloom: a.bloom || undefined,
        };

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
        if (!isId(req.params.id)) return fail(res, 400, 'Invalid document ID.', 'INVALID_DOCUMENT_ID');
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
        if (!isId(req.params.id)) return fail(res, 400, 'Invalid document ID.', 'INVALID_DOCUMENT_ID');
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
        if (!isId(req.params.id)) return fail(res, 400, 'Invalid exam ID.', 'INVALID_EXAM_ID');
        const r = await pool.query('DELETE FROM exams WHERE id = $1 AND professor_id = $2', [req.params.id, req.user.id]);
        if (!r.rowCount) return fail(res, 404, 'Exam not found.', 'EXAM_NOT_FOUND');
        await refreshRecs(req.user.id);
        res.json({ ok: true });
    }),
);

router.post(
    '/exams/:id/analyze',
    wrap(async (req, res) => {
        if (!isId(req.params.id)) return fail(res, 400, 'Invalid exam ID.', 'INVALID_EXAM_ID');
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
                const sids = scoresPayload.map((x) => x.sid);
                const scores = scoresPayload.map((x) => x.score);
                const up = await pool.query(
                    `UPDATE assessments a
                        SET score = v.score, status = 'done'
                       FROM enrollments e,
                            unnest($1::int[], $2::numeric[]) AS v(sid, score)
                      WHERE a.enrollment_id = e.id
                        AND e.course_id = $3
                        AND a.course_assessment_id = $4
                        AND a.student_id = v.sid`,
                    [sids, scores, course.id, assessmentId],
                );
                updatedGrades = up.rowCount || 0;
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
        if (!isId(req.params.id)) return fail(res, 400, 'Invalid lecture set ID.', 'INVALID_LECTURE_ID');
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

module.exports = router;
