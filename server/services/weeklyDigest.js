/* Smart QA - server/services/weeklyDigest.js */
const pool = require('../db');
const { sendMail } = require('./mailer');

const MAIL_CONCURRENCY = 3;

async function runWithConcurrency(items, limit, fn) {
    let cursor = 0;
    const workerCount = Math.min(limit, items.length);
    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            await fn(items[idx]);
        }
    });
    await Promise.all(workers);
}

function formatDueDate(dueAt) {
    const dt = dueAt instanceof Date ? dueAt : new Date(dueAt);
    return Number.isFinite(dt.getTime()) ? dt.toDateString() : String(dueAt || '');
}

async function sendWeeklyDigests({ force = false } = {}) {
    if (!force && new Date().getDay() !== 0) return;

    let students;
    try {
        const res = await pool.query(
            `SELECT id, name, email
               FROM users
              WHERE role = 'student'
                AND email IS NOT NULL
                AND email_verified_at IS NOT NULL
                AND COALESCE(preferences->'notifications'->>'weekly', 'false') = 'true'
                AND COALESCE(preferences->'notifications'->>'email', 'true') <> 'false'
                AND (last_digest_at IS NULL OR last_digest_at < NOW() - INTERVAL '6 days 12 hours')`,
        );
        students = res.rows;
    } catch (err) {
        console.error('[weekly] failed querying eligible students:', err.message);
        return;
    }

    if (!students.length) return;

    const studentIds = students.map((s) => s.id);
    const dueByStudent = new Map();

    try {
        const { rows: dueRows } = await pool.query(
            `SELECT a.student_id, a.title, a.due_at, e.code
               FROM assessments a
               JOIN enrollments e ON e.id = a.enrollment_id
              WHERE a.student_id = ANY($1::int[])
                AND a.status = 'upcoming'
                AND a.due_at >= NOW()
                AND a.due_at <= NOW() + INTERVAL '7 days'
              ORDER BY a.due_at ASC`,
            [studentIds],
        );
        for (const row of dueRows) {
            const list = dueByStudent.get(row.student_id);
            if (list) list.push(row);
            else dueByStudent.set(row.student_id, [row]);
        }
    } catch (err) {
        console.error('[weekly] failed querying due assessments:', err.message);
        return;
    }

    const updatedIds = [];
    let mailOff = false;

    await runWithConcurrency(students, MAIL_CONCURRENCY, async (s) => {
        if (mailOff) return;
        try {
            const due = dueByStudent.get(s.id) || [];
            const lines = due.length
                ? due.map((d) => `- ${d.code}: ${d.title} (${formatDueDate(d.due_at)})`).join('\n')
                : 'No deadlines this week.';

            const greetingName = s.name && s.name.trim() ? s.name.trim() : 'Student';

            await sendMail({
                to: s.email,
                subject: 'Your weekly Smart QA summary',
                text: `Hello ${greetingName},\n\nDue in the next 7 days:\n${lines}\n\nSmart QA`,
            });

            updatedIds.push(s.id);
        } catch (err) {
            if (err && err.code === 'MAIL_OFF') {
                mailOff = true;
                return;
            }
            console.error(`[weekly] failed for student ${s.id}:`, err.message);
        }
    });

    if (updatedIds.length) {
        const uniqueIds = Array.from(new Set(updatedIds));
        await pool.query('UPDATE users SET last_digest_at = NOW() WHERE id = ANY($1::int[])', [uniqueIds]);
    }
}

module.exports = { sendWeeklyDigests };
