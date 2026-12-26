/* Smart QA - server/services/badges.js
   Badge rules. refreshBadges(studentId) makes sure the student has every badge,
   then recalculates progress from real activity. Called when the student opens the dashboard or achievements. */
const pool = require('../db');

const CATALOG = [
    {
        name: 'First Steps',
        description: 'Complete your first study session.',
        category: 'consistency',
        icon: 'directions_walk',
        points: 50,
        target: 1,
    },
    {
        name: 'Planner Pro',
        description: 'Plan 10 study sessions in the planner.',
        category: 'planning',
        icon: 'event_note',
        points: 100,
        target: 10,
    },
    {
        name: 'Week Warrior',
        description: 'Study 7 days in a row.',
        category: 'consistency',
        icon: 'local_fire_department',
        points: 150,
        target: 7,
    },
    {
        name: 'Top Scorer',
        description: 'Score 90% or higher on an exam.',
        category: 'academic',
        icon: 'emoji_events',
        points: 200,
        target: 1,
    },
    {
        name: 'Early Bird',
        description: 'Finish 5 deadlines on or before their due date.',
        category: 'planning',
        icon: 'alarm_on',
        points: 120,
        target: 5,
    },
    {
        name: 'Month Master',
        description: 'Keep a 30-day study streak.',
        category: 'consistency',
        icon: 'calendar_month',
        points: 300,
        target: 30,
    },
    {
        name: 'Straight A',
        description: 'Reach 90% in three courses at once.',
        category: 'academic',
        icon: 'grade',
        points: 250,
        target: 3,
    },
    {
        name: 'Focus Master',
        description: 'Complete 50 focus-timer sessions.',
        category: 'planning',
        icon: 'timer',
        points: 180,
        target: 50,
    },
    {
        name: 'Comeback Kid',
        description: 'Raise a course grade by 10 points.',
        category: 'academic',
        icon: 'trending_up',
        points: 160,
        target: 10,
    },
    {
        name: 'Outcome Hunter',
        description: 'Reach 80% on 6 learning outcomes.',
        category: 'academic',
        icon: 'checklist_rtl',
        points: 220,
        target: 6,
    },
    {
        name: 'Study Buddy',
        description: 'Share a resource or note with your classmates.',
        category: 'community',
        icon: 'group',
        points: 80,
        target: 1,
    },
    {
        name: 'Helping Hand',
        description: 'Answer 5 questions from classmates.',
        category: 'community',
        icon: 'volunteer_activism',
        points: 120,
        target: 5,
    },
];

const REFRESH_TTL_MS = 30000;
const lastRefresh = new Map();
const inflightRefresh = new Map();

const num = (v) => Number(v) || 0;

function pruneLastRefresh(now) {
    if (lastRefresh.size <= 2000) return;
    for (const [key, ts] of lastRefresh.entries()) {
        if (now - ts > REFRESH_TTL_MS * 10) lastRefresh.delete(key);
    }
}

function dayString(d) {
    if (!d) return '';
    if (typeof d === 'string') return d.slice(0, 10);
    const dt = d instanceof Date ? d : new Date(d);
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString().slice(0, 10);
}

function longestRun(days) {
    const uniqueSorted = Array.from(new Set((days || []).map(dayString).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)))).sort();
    let best = 0;
    let run = 0;
    let prev = null;
    for (const d of uniqueSorted) {
        const t = Date.parse(d + 'T00:00:00Z');
        if (!Number.isFinite(t)) continue;
        run = prev !== null && t - prev === 86400000 ? run + 1 : 1;
        prev = t;
        if (run > best) best = run;
    }
    return best;
}

function currentPct(components) {
    const graded = (components || []).filter((x) => x.score != null && x.score !== '');
    const w = graded.reduce((s, x) => s + num(x.weight), 0);
    return w ? graded.reduce((s, x) => s + num(x.weight) * num(x.score), 0) / w : null;
}

async function runRefresh(uid) {
    await pool.query(
        `INSERT INTO student_badges (student_id, name, description, category, icon, points, current, target)
         SELECT $1::int, b->>'name', b->>'description', b->>'category', b->>'icon', (b->>'points')::int, 0, (b->>'target')::int
         FROM jsonb_array_elements($2::jsonb) b
         ON CONFLICT (student_id, name) DO UPDATE SET
           description = EXCLUDED.description, category = EXCLUDED.category, icon = EXCLUDED.icon,
           points = EXCLUDED.points, target = EXCLUDED.target`,
        [uid, JSON.stringify(CATALOG)],
    );

    const [tasks, days, exams, enr, focus, community] = await Promise.all([
        pool.query(
            `SELECT COUNT(*) FILTER (WHERE type = 'study') AS planned,
                           COUNT(*) FILTER (WHERE type = 'study' AND done) AS study_done,
                           COUNT(*) FILTER (WHERE type = 'deadline' AND done AND done_at::date <= date) AS deadlines_done
                    FROM planner_tasks WHERE student_id = $1`,
            [uid],
        ),
        pool.query('SELECT day FROM study_days WHERE student_id = $1 AND level > 0 ORDER BY day', [uid]),
        pool.query(
            `SELECT COUNT(*) AS n FROM assessments
                    WHERE student_id = $1 AND type = 'exam' AND status = 'done' AND score >= 90`,
            [uid],
        ),
        pool.query(`SELECT components, clos, trend FROM enrollments WHERE student_id = $1 AND status = 'active'`, [uid]),
        pool.query('SELECT COUNT(*) AS n FROM focus_sessions WHERE student_id = $1', [uid]),
        pool.query(
            `SELECT
            (SELECT COUNT(*) FROM community_posts WHERE author_id = $1 AND kind = 'share') AS shares,
            (SELECT COUNT(*) FROM community_posts a JOIN community_posts q ON q.id = a.parent_id
              WHERE a.author_id = $1 AND a.kind = 'answer' AND q.author_id <> $1) AS helped`,
            [uid],
        ),
    ]);

    const t = tasks.rows[0] || {};
    const run = longestRun((days.rows || []).map((r) => r.day));
    const focusCount = num(focus.rows[0] && focus.rows[0].n);
    const pcts = (enr.rows || []).map((e) => currentPct(e.components)).filter((p) => p != null);

    const values = {
        'First Steps': num(t.study_done) + focusCount > 0 ? 1 : 0,
        'Planner Pro': num(t.planned),
        'Week Warrior': run,
        'Top Scorer': num(exams.rows[0] && exams.rows[0].n) > 0 ? 1 : 0,
        'Early Bird': num(t.deadlines_done),
        'Month Master': run,
        'Straight A': pcts.filter((p) => p >= 90).length,
        'Focus Master': focusCount,
        'Comeback Kid': Math.max(0, ...(enr.rows || []).map((e) => Math.round(num(e.trend)))),
        'Outcome Hunter': (enr.rows || []).reduce((s, e) => s + (e.clos || []).filter((c) => num(c.pct) >= 80).length, 0),
        'Study Buddy': num(community.rows[0] && community.rows[0].shares) > 0 ? 1 : 0,
        'Helping Hand': num(community.rows[0] && community.rows[0].helped),
    };

    await pool.query(
        `UPDATE student_badges b SET
           current = CASE WHEN b.earned_at IS NOT NULL THEN b.target ELSE LEAST(v.val::int, b.target) END,
           earned_at = CASE WHEN b.earned_at IS NULL AND v.val::int >= b.target THEN NOW() ELSE b.earned_at END
         FROM jsonb_each_text($2::jsonb) AS v(key, val)
         WHERE b.student_id = $1 AND b.name = v.key`,
        [uid, JSON.stringify(values)],
    );
}

async function refreshBadges(uid, force) {
    const now = Date.now();
    pruneLastRefresh(now);

    if (!force && now - (lastRefresh.get(uid) || 0) < REFRESH_TTL_MS) return;
    if (inflightRefresh.has(uid)) return inflightRefresh.get(uid);

    const promise = runRefresh(uid)
        .then(() => {
            lastRefresh.set(uid, Date.now());
        })
        .finally(() => {
            inflightRefresh.delete(uid);
        });
    inflightRefresh.set(uid, promise);
    return promise;
}

module.exports = { refreshBadges, CATALOG, longestRun, currentPct };
