/* Smart QA - server/services/assignmentQuality.js
   Rule-based checks for an assignment document: rubric, size vs time, submission info, skills. */
const { classify } = require('./lectureAnalyzer');

const BLOOM = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];
const HOURS_PER_TASK = 1.5;
const MAX_TEXT_CHARS = 100000;

const TASK_LINE = /^\s*(?:\d{1,2}\s*[.)]|task\s*\d*|question\s*\d*|part\s*\d*|problem\s*\d*)\s*[:.\-)]?\s+(.{8,})$/i;
const RUBRIC = /\b(?:rubric|grading criteria|marking scheme|evaluation criteria|assessment criteria)\b/i;
const POINTS = /\d+(?:\.\d+)?\s*(?:pts?|points?|marks?|%)/gi;
const DEADLINE = /\b(?:due|deadline|submit by|submission date)\b/i;
const SUBMISSION = /\b(?:upload|submission format|file format|pdf|zip|word file|e-?mail|moodle|portal|submit\s+via)\b/i;

const SKILLS = {
    'Coding / technical': /\b(?:code|sql|query|implement|program|script|database|algorithm|schema)\b/i,
    Analysis: /\b(?:analy[sz]e|compare|evaluate|justify|investigate)\b/i,
    Design: /\b(?:design|diagram|architecture|prototype|model)\b/i,
    'Writing / communication': /\b(?:report|write|essay|present|document|explain)\b/i,
    Teamwork: /\b(?:team|group|collaborat\w*)\b/i,
};

function analyzeAssignment(text, opts) {
    const safeOpts = opts && typeof opts === 'object' ? opts : {};
    const srcText = String(text == null ? '' : text).slice(0, MAX_TEXT_CHARS);
    const issues = [];
    const tasks = srcText
        .split(/\r?\n/)
        .map((l) => l.match(TASK_LINE))
        .filter(Boolean)
        .map((m) => m[1].trim())
        .slice(0, 40);

    const hasRubric = RUBRIC.test(srcText);
    const hasPoints = (srcText.match(POINTS) || []).length >= 2;
    if (!hasRubric && !hasPoints) {
        issues.push({
            severity: 'high',
            text: 'No grading criteria (rubric) or marks per part. Students cannot know how they are graded.',
        });
    } else if (!hasRubric) {
        issues.push({ severity: 'medium', text: 'Marks are listed but there is no rubric explaining what earns them.' });
    }

    if (!DEADLINE.test(srcText)) issues.push({ severity: 'medium', text: 'No deadline is written in the document.' });
    if (!SUBMISSION.test(srcText)) {
        issues.push({ severity: 'medium', text: 'No submission instructions (format, file type or where to upload).' });
    }

    const need = Math.round(tasks.length * HOURS_PER_TASK * 10) / 10;
    const expected = Number(safeOpts.expectedHours);
    if (tasks.length && Number.isFinite(expected) && expected > 0) {
        if (need > expected * 1.5) {
            issues.push({
                severity: 'medium',
                text:
                    tasks.length +
                    ' tasks need about ' +
                    need +
                    ' h, but the course plans about ' +
                    Math.round(expected * 10) / 10 +
                    ' h for an assignment.',
            });
        } else if (need < expected * 0.4) {
            issues.push({
                severity: 'medium',
                text:
                    'Only ' +
                    tasks.length +
                    ' task(s) (about ' +
                    need +
                    ' h) for a planned ' +
                    Math.round(expected * 10) / 10 +
                    ' h assignment. It may be too small.',
            });
        }
    }

    const source = tasks.length ? tasks : [srcText.slice(0, 4000)];
    const bloom = {};
    BLOOM.forEach((b) => (bloom[b] = 0));
    const tags = new Set();
    source.forEach((t) => {
        const rawLevel = classify({ t: t, w: (t.match(/\S+/g) || []).length });
        const level = BLOOM.includes(rawLevel) ? rawLevel : 'Understand';
        bloom[level]++;
        Object.keys(SKILLS).forEach((k) => {
            if (SKILLS[k].test(t)) tags.add(k);
        });
    });
    const top = BLOOM.filter((b) => bloom[b] > 0).pop() || 'Remember';
    const higher = bloom.Apply + bloom.Analyze + bloom.Evaluate + bloom.Create;
    if (tasks.length >= 3 && higher === 0) {
        issues.push({ severity: 'medium', text: 'All tasks only test recall or understanding. Add at least one apply or analyze task.' });
    }

    return { issues: issues, skills: { bloom: bloom, tags: Array.from(tags), top: top, tasks: tasks.length } };
}

module.exports = { analyzeAssignment };
