/* Smart QA - server/services/recommender.js
   Recommendations engine: reads the analysis (workload, CLOs, lectures, exams, risk) and
   writes recommendations. Every rule has a stable key ("rule:..."), so running it again updates
   open items, never touches applied / dismissed ones, and removes items that no longer apply. */
const pool = require('../db');
const config = require('../config');
const { computeAli } = require('./academicLoad');
const { insightsFor } = require('./courseInsights');

const C = config.lecture || {};
const HIGH_RISK = config.scoring.risk.highThreshold;
const OVERLOAD_THRESHOLD = config.ali.overloadThreshold;
const DAY = 86400000;
const DENSE_WORDS = 120;
const COOLDOWN_MS = 30000;
const lastRun = new Map();
const inflightRun = new Map();

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const slug = (s) =>
    String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
        .slice(0, 40);

function groupByCourseId(rows) {
    const map = new Map();
    for (const row of rows) {
        const list = map.get(row.course_id);
        if (list) list.push(row);
        else map.set(row.course_id, [row]);
    }
    return map;
}

function pruneLastRun(now) {
    if (lastRun.size <= 2000) return;
    for (const [k, ts] of lastRun.entries()) {
        if (now - ts > COOLDOWN_MS * 10) lastRun.delete(k);
    }
}

function moveRules(course, list) {
    const out = [];
    const startMs = new Date(course.term_start).getTime();
    if (!Number.isFinite(startMs)) return out;

    const before = computeAli(list, course.term_start);
    if (!before.overloadWeeks) return out;

    const weekOf = (a) => {
        const dueMs = new Date(a && a.due_at).getTime();
        return Number.isFinite(dueMs) ? Math.floor((dueMs - startMs) / (7 * DAY)) : -1;
    };

    before.weeks.forEach((v, w) => {
        if (v < OVERLOAD_THRESHOLD || w + 1 >= 16) return;
        const movable = list
            .filter((a) => weekOf(a) === w && a.type !== 'exam' && Number.isFinite(new Date(a.due_at).getTime()))
            .sort((a, b) => Number(a.weight) - Number(b.weight));

        for (const a of movable) {
            const nextDue = new Date(new Date(a.due_at).getTime() + 7 * DAY);
            const shifted = list.map((x) => (x.id === a.id ? Object.assign({}, x, { due_at: nextDue }) : x));
            const after = computeAli(shifted, course.term_start);
            if (after.value >= before.value) continue;

            const drop = before.peak - after.peak;
            const effect = {};
            if (drop > 0) effect.peakWorkload = -drop;
            if (before.overloadWeeks > after.overloadWeeks) {
                effect.overloadWeeks = after.overloadWeeks - before.overloadWeeks;
            }

            out.push({
                key: 'rule:move:' + a.id,
                title: 'Move ' + a.title + ' to Week ' + (w + 2),
                description:
                    'Week ' +
                    (w + 1) +
                    ' reaches ' +
                    v +
                    '/100. Moving it one week later lowers the Academic Load Index from ' +
                    before.value +
                    ' to ' +
                    after.value +
                    '.',
                category: 'workload',
                priority: v >= 85 ? 'high' : 'medium',
                impact: clamp(Math.round(40 + drop * 2 + (before.value - after.value) * 2), 0, 100),
                effort: 'low',
                course: course.code,
                effect,
                action_type: 'move_assessment',
                target_id: a.id,
            });
            break;
        }
    });
    return out;
}

function cloRules(course) {
    const clos = Array.isArray(course.clos) ? course.clos : [];
    return clos
        .filter((c) => Number(c.pct) < 50)
        .slice(0, 2)
        .map((c) => ({
            key: 'rule:clo:' + course.id + ':' + c.code,
            title: 'Add assessment coverage for ' + c.code,
            description:
                c.code +
                ' is only ' +
                Math.round(Number(c.pct)) +
                '% covered by the planned assessments in ' +
                course.code +
                '. Link it to an existing assessment or add a new item.',
            category: 'clo',
            priority: Number(c.pct) < 30 ? 'high' : 'medium',
            impact: clamp(Math.round(55 + (50 - Number(c.pct)) / 2), 0, 100),
            effort: 'medium',
            course: course.code,
            effect: { cloCoverage: Math.max(1, Math.round((60 - Number(c.pct)) / (clos.length || 1))) },
        }));
}

function lectureRules(course, data) {
    const out = [];
    const topics = Array.isArray(data.topics) ? data.topics : [];
    for (const t of topics.filter((x) => x.status === 'missing').slice(0, 2)) {
        out.push({
            key: 'rule:topic:' + course.id + ':' + slug(t.name),
            title: 'Cover missing topic: ' + t.name,
            description:
                'The syllabus plans it for week ' + (t.week || '?') + ' but only ' + t.coverage + '% of it is found in the slides.',
            category: 'content',
            priority: 'medium',
            impact: 62,
            effort: 'high',
            course: course.code,
            effect: {},
        });
    }
    for (const t of topics.filter((x) => x.taughtWeek && x.week && Math.abs(x.taughtWeek - x.week) >= (C.lateWeeks || 2)).slice(0, 1)) {
        out.push({
            key: 'rule:timing:' + course.id + ':' + slug(t.name),
            title: 'Align timing of ' + t.name,
            description: 'Planned for week ' + t.week + ' but the slides for it are labelled week ' + t.taughtWeek + '.',
            category: 'content',
            priority: 'low',
            impact: 35,
            effort: 'low',
            course: course.code,
            effect: {},
        });
    }
    for (const s of (Array.isArray(data.sections) ? data.sections : []).filter((x) => Number(x.density) >= DENSE_WORDS).slice(0, 1)) {
        out.push({
            key: 'rule:dense:' + course.id + ':' + slug(s.title),
            title: 'Split the dense section: ' + s.title,
            description: 'Slides average ' + s.density + ' words each. Split them into more slides with worked examples.',
            category: 'content',
            priority: 'medium',
            impact: 58,
            effort: 'high',
            course: course.code,
            effect: { peakWorkload: -2 },
        });
    }
    for (const c of (Array.isArray(data.clos) ? data.clos : []).filter((x) => Number(x.slides) > 0 && !x.assessed).slice(0, 1)) {
        out.push({
            key: 'rule:assess:' + course.id + ':' + c.code,
            title: c.code + ' is taught but never assessed',
            description: 'Add an exam or assignment item that measures ' + c.code + '.',
            category: 'assessment',
            priority: 'medium',
            impact: 60,
            effort: 'medium',
            course: course.code,
            effect: { cloCoverage: 5 },
        });
    }
    return out;
}

function examRules(course, exam) {
    const out = [];
    const qs = (exam.data && Array.isArray(exam.data.questions) && exam.data.questions) || [];
    const poor = qs.filter((q) => Number(q.discrimination) < 0.15).map((q) => q.id);
    const weak = qs.filter((q) => (q.distractors || []).some((d) => !d.correct && Number(d.pct) < 5)).map((q) => q.id);
    if (poor.length) {
        out.push({
            key: 'rule:exam:' + exam.id + ':poor',
            title: 'Revise ' + poor.length + ' low-discrimination question' + (poor.length > 1 ? 's' : ''),
            description:
                poor.slice(0, 5).join(', ') +
                ' barely separate strong and weak students in "' +
                ((exam.data || {}).title || 'the exam') +
                '". Rewrite or remove them.',
            category: 'assessment',
            priority: poor.length >= 3 ? 'high' : 'medium',
            impact: clamp(50 + poor.length * 6, 0, 100),
            effort: 'medium',
            course: course.code,
            effect: {},
        });
    }
    if (weak.length) {
        out.push({
            key: 'rule:exam:' + exam.id + ':distractors',
            title: 'Replace non-functional distractors in ' + weak.length + ' question' + (weak.length > 1 ? 's' : ''),
            description: weak.slice(0, 5).join(', ') + ' have options chosen by fewer than 5% of students.',
            category: 'assessment',
            priority: 'low',
            impact: 40,
            effort: 'low',
            course: course.code,
            effect: {},
        });
    }
    return out;
}

async function runRecommendations(uid) {
    const courses = (await pool.query('SELECT * FROM courses WHERE professor_id = $1', [uid])).rows;
    if (!courses.length) {
        lastRun.set(uid, Date.now());
        return;
    }
    const ids = courses.map((c) => c.id);
    const q = (text, params = [ids]) => pool.query(text, params).then((r) => r.rows);

    const [assessments, lectures, exams, risk] = await Promise.all([
        q('SELECT * FROM course_assessments WHERE course_id = ANY($1::int[])'),
        q('SELECT course_id, data FROM lectures WHERE course_id = ANY($1::int[]) ORDER BY id'),
        q('SELECT id, course_id, data FROM exams WHERE course_id = ANY($1::int[]) ORDER BY id'),
        q(
            'SELECT course_id, COUNT(*) FILTER (WHERE risk >= $2)::int AS hi FROM risk_students WHERE course_id = ANY($1::int[]) GROUP BY course_id',
            [ids, HIGH_RISK],
        ),
    ]);
    const ins = await insightsFor(courses);

    const assessmentsByCourse = groupByCourseId(assessments);
    const lecturesByCourse = groupByCourseId(lectures);
    const examsByCourse = groupByCourseId(exams);
    const riskByCourse = new Map(risk.map((x) => [x.course_id, x]));

    const items = [];
    for (const c of courses) {
        const list = assessmentsByCourse.get(c.id) || [];
        items.push(...moveRules(c, list), ...cloRules(c));

        const lecList = lecturesByCourse.get(c.id) || [];
        const lec = lecList[lecList.length - 1];
        if (lec) items.push(...lectureRules(c, lec.data || {}));

        const examList = examsByCourse.get(c.id) || [];
        const exam = examList[examList.length - 1];
        if (exam) items.push(...examRules(c, exam));

        const r = riskByCourse.get(c.id);
        if (r && r.hi > 0) {
            items.push({
                key: 'rule:support:' + c.id,
                title: 'Reach out to ' + r.hi + ' at-risk student' + (r.hi > 1 ? 's' : ''),
                description:
                    r.hi +
                    ' student(s) in ' +
                    c.code +
                    ' have a risk score of ' +
                    HIGH_RISK +
                    ' or more. A short check-in can prevent withdrawals.',
                category: 'support',
                priority: r.hi >= 3 ? 'high' : 'medium',
                impact: clamp(60 + r.hi * 5, 0, 100),
                effort: 'low',
                course: c.code,
                effect: { atRisk: -Math.ceil(r.hi * 0.4) },
            });
        }

        const p = ins[c.id] && ins[c.id].prediction;
        if (p && p.pct >= 30) {
            items.push({
                key: 'rule:risk:' + c.id,
                title: 'Predicted failure risk is ' + p.pct + '% in ' + c.code,
                description:
                    'Main factors: ' +
                    ((Array.isArray(p.factors) && p.factors.join('; ')) || 'overall plan') +
                    '. Rebalance the assessments or add support before the next deadline.',
                category: 'workload',
                priority: p.pct >= 50 ? 'high' : 'medium',
                impact: clamp(p.pct + 30, 0, 100),
                effort: 'medium',
                course: c.code,
                effect: {},
            });
        }
    }

    const activeKeys = Array.from(new Set(items.map((i) => i.key)));

    await pool.tx(async (client) => {
        if (items.length) {
            await client.query(
                `INSERT INTO recommendations (professor_id, title, description, category, priority, impact, effort, course, status, effect, action_type, target_id, target_value)
                 SELECT $1, u.title, u.description, u.category, u.priority, u.impact, u.effort, u.course, 'open',
                        u.effect::jsonb, u.action_type, u.target_id, u.target_value
                   FROM unnest(
                       $2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[],
                       $9::text[], $10::text[], $11::int[], $12::text[]
                   ) AS u(title, description, category, priority, impact, effort, course, effect, action_type, target_id, target_value)
                 ON CONFLICT (professor_id, target_value) WHERE target_value IS NOT NULL
                 DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, category = EXCLUDED.category,
                               priority = EXCLUDED.priority, impact = EXCLUDED.impact, effort = EXCLUDED.effort,
                               course = EXCLUDED.course, effect = EXCLUDED.effect, action_type = EXCLUDED.action_type,
                               target_id = EXCLUDED.target_id,
                               status = 'open', applied_at = NULL
                 WHERE recommendations.status = 'open'
                    OR (recommendations.status = 'applied' AND recommendations.action_type IS NULL
                        AND recommendations.applied_at < NOW() - INTERVAL '7 days')`,
                [
                    uid,
                    items.map((i) => i.title),
                    items.map((i) => i.description),
                    items.map((i) => i.category),
                    items.map((i) => i.priority),
                    items.map((i) => i.impact),
                    items.map((i) => i.effort),
                    items.map((i) => i.course),
                    items.map((i) => JSON.stringify(i.effect || {})),
                    items.map((i) => i.action_type || null),
                    items.map((i) => (i.target_id != null ? i.target_id : null)),
                    items.map((i) => i.key),
                ],
            );
        }
        await client.query(
            `DELETE FROM recommendations WHERE professor_id = $1 AND status = 'open' AND target_value LIKE 'rule:%' AND NOT (target_value = ANY($2::text[]))`,
            [uid, activeKeys],
        );
    });
    lastRun.set(uid, Date.now());
}

async function generateRecommendations(uid, force = false) {
    const now = Date.now();
    pruneLastRun(now);
    if (!force && now - (lastRun.get(uid) || 0) < COOLDOWN_MS) return;
    if (inflightRun.has(uid)) return inflightRun.get(uid);

    const promise = runRecommendations(uid).finally(() => {
        inflightRun.delete(uid);
    });
    inflightRun.set(uid, promise);
    return promise;
}

module.exports = { generateRecommendations };
