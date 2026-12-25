// Smart QA - server/services/reminders.js
const pool = require('../db');
const { sendMail } = require('./mailer');

const MAIL_CONCURRENCY = 3;

async function runWithConcurrency(items, limit, fn) {
    const queue = items.slice();
    const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
        while (queue.length) {
            const item = queue.shift();
            await fn(item);
        }
    });
    await Promise.all(workers);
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
            await sendMail({
                to: r.email,
                subject: r.code + ': ' + r.title + ' is due soon',
                text:
                    'Hello ' + recipientName + ',\n\n' + r.title + ' (' + r.code + ') is due on ' + new Date(r.due_at).toDateString() + '.',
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
        await pool.query('INSERT INTO reminders_sent (assessment_id) SELECT UNNEST($1::int[]) ON CONFLICT DO NOTHING', [sentIds]);
    }
}

module.exports = { sendDeadlineReminders };
