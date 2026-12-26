// Smart QA - server/services/reminders.js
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

async function sendDeadlineReminders() {
    const { rows } = await pool.query(`
        SELECT u.email, u.name, a.id AS aid, a.title, a.due_at, e.code
          FROM assessments a
          JOIN enrollments e ON e.id = a.enrollment_id
          JOIN users u ON u.id = a.student_id
         WHERE a.status = 'upcoming'
           AND a.due_at BETWEEN NOW() AND NOW() + INTERVAL '48 hours'
           AND u.email IS NOT NULL
           AND u.email_verified_at IS NOT NULL
           AND COALESCE(u.preferences->'notifications'->>'email', 'true') <> 'false'
           AND COALESCE(u.preferences->'notifications'->>'deadlines', 'true') <> 'false'
           AND NOT EXISTS (SELECT 1 FROM reminders_sent r WHERE r.assessment_id = a.id)
         ORDER BY a.due_at ASC
         LIMIT 500`);

    if (!rows.length) return;

    const sentIds = [];
    let mailOff = false;

    await runWithConcurrency(rows, MAIL_CONCURRENCY, async (r) => {
        if (mailOff) return;
        try {
            const recipientName = r.name && r.name.trim() ? r.name.trim() : 'Student';
            const dueLabel = formatDueDate(r.due_at);
            await sendMail({
                to: r.email,
                subject: r.code + ': ' + r.title + ' is due soon',
                text: 'Hello ' + recipientName + ',\n\n' + r.title + ' (' + r.code + ') is due on ' + dueLabel + '.',
            });
            sentIds.push(r.aid);
        } catch (err) {
            if (err && err.code === 'MAIL_OFF') {
                mailOff = true;
                return;
            }
            console.error('[reminders]', r.email, err && err.message ? err.message : err);
        }
    });

    if (sentIds.length) {
        const uniqueIds = Array.from(new Set(sentIds));
        await pool.query('INSERT INTO reminders_sent (assessment_id) SELECT UNNEST($1::int[]) ON CONFLICT DO NOTHING', [uniqueIds]);
    }
}

module.exports = { sendDeadlineReminders };
