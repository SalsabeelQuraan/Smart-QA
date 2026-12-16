// Smart QA - server/services/reminders.js
const pool = require('../db');
const { sendMail } = require('./mailer');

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
           AND NOT EXISTS (SELECT 1 FROM reminders_sent r WHERE r.assessment_id = a.id)`);

    for (const r of rows) {
        try {
            const recipientName = r.name && r.name.trim() ? r.name.trim() : 'Student';
            await sendMail({
                to: r.email,
                subject: r.code + ': ' + r.title + ' is due soon',
                text:
                    'Hello ' + recipientName + ',\n\n' + r.title + ' (' + r.code + ') is due on ' + new Date(r.due_at).toDateString() + '.',
            });
            await pool.query('INSERT INTO reminders_sent (assessment_id) VALUES ($1) ON CONFLICT DO NOTHING', [r.aid]);
        } catch (err) {
            if (err && err.code === 'MAIL_OFF') return;
            console.error('[reminders]', r.email, err && err.message ? err.message : err);
        }
    }
}

module.exports = { sendDeadlineReminders };
