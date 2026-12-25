/* Smart QA - server/services/alertsMail.js */
const config = require('../config');
const pool = require('../db');
const { sendMail } = require('./mailer');

const HIGH_RISK = config.scoring.risk.highThreshold;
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
         ORDER BY r.risk DESC
         LIMIT 500
    `,
        [HIGH_RISK],
    );

    if (!rows.length) return;

    const sentIds = [];
    let mailOff = false;

    await runWithConcurrency(rows, MAIL_CONCURRENCY, async (r) => {
        if (mailOff) return;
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
            sentIds.push(r.rid);
        } catch (err) {
            if (err && err.code === 'MAIL_OFF') {
                mailOff = true;
                return;
            }
            console.error('[alerts]', err && err.message ? err.message : err);
        }
    });

    if (sentIds.length) {
        await pool.query('UPDATE risk_students SET last_auto_alert_at = NOW() WHERE id = ANY($1::int[])', [sentIds]);
    }
}

module.exports = { sendEarlyWarningAlerts };
