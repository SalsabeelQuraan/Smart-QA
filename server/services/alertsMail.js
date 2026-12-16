/* Smart QA - server/services/alertsMail.js */
const config = require('../config');
const pool = require('../db');
const { sendMail } = require('./mailer');

const HIGH_RISK = config.scoring.risk.highThreshold;

async function sendEarlyWarningAlerts() {
    const { rows } = await pool.query(
        `
        SELECT u.email, u.name, r.id AS rid, r.risk, r.grade, c.name AS course_name
          FROM risk_students r
          JOIN users u ON u.id = r.user_id
          LEFT JOIN courses c ON c.id = r.course_id
         WHERE r.risk >= $1
           AND u.email IS NOT NULL
           AND u.email_verified_at IS NOT NULL
           AND COALESCE(u.preferences->'notifications'->>'alerts', 'false') = 'true'
           AND COALESCE(u.preferences->'notifications'->>'email', 'true') <> 'false'
           AND (r.last_auto_alert_at IS NULL OR r.last_auto_alert_at < NOW() - INTERVAL '7 days')
    `,
        [HIGH_RISK],
    );

    for (const r of rows) {
        try {
            const recipientName = r.name && r.name.trim() ? r.name.trim() : 'Student';
            const courseLabel = r.course_name || 'your course';
            const gradeLine =
                r.grade != null && !Number.isNaN(Number(r.grade))
                    ? `Your current grade in ${courseLabel} is ${Math.round(Number(r.grade))}%.`
                    : `You have an active academic risk alert in ${courseLabel}.`;

            await sendMail({
                to: r.email,
                subject: 'Early warning: ' + courseLabel,
                text:
                    'Hello ' +
                    recipientName +
                    ',\n\n' +
                    gradeLine +
                    '\n' +
                    'Please plan extra study time or talk to your professor.\n\nSmart QA',
            });
            await pool.query('UPDATE risk_students SET last_auto_alert_at = NOW() WHERE id = $1', [r.rid]);
        } catch (err) {
            if (err && err.code === 'MAIL_OFF') return;
            console.error('[alerts]', err.message);
        }
    }
}

module.exports = { sendEarlyWarningAlerts };
