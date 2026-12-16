/* Smart QA - server/services/weeklyDigest.js */
const pool = require('../db');
const { sendMail } = require('./mailer');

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

    for (const s of students) {
        try {
            const { rows: due } = await pool.query(
                `SELECT a.title, a.due_at, e.code
                   FROM assessments a
                   JOIN enrollments e ON e.id = a.enrollment_id
                  WHERE a.student_id = $1
                    AND a.status = 'upcoming'
                    AND a.due_at >= NOW()
                    AND a.due_at <= NOW() + INTERVAL '7 days'
                  ORDER BY a.due_at ASC`,
                [s.id],
            );

            const lines = due.length
                ? due.map((d) => `- ${d.code}: ${d.title} (${new Date(d.due_at).toDateString()})`).join('\n')
                : 'No deadlines this week.';

            const greetingName = s.name && s.name.trim() ? s.name.trim() : 'Student';

            await sendMail({
                to: s.email,
                subject: 'Your weekly Smart QA summary',
                text: `Hello ${greetingName},\n\nDue in the next 7 days:\n${lines}\n\nSmart QA`,
            });

            await pool.query('UPDATE users SET last_digest_at = NOW() WHERE id = $1', [s.id]);
        } catch (err) {
            if (err && err.code === 'MAIL_OFF') return;
            console.error(`[weekly] failed for student ${s.id}:`, err.message);
        }
    }
}

module.exports = { sendWeeklyDigests };
