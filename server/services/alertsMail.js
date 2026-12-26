/* Smart QA - server/services/alertsMail.js */
const config = require('../config');
const pool = require('../db');
const { sendMail } = require('./mailer');

const HIGH_RISK = config.scoring.risk.highThreshold;
const MAIL_CONCURRENCY = 3;
const ALERT_LOCK_ID = 727009;

function sanitizeSubject(text) {
    return String(text || '')
        .replace(/[\r\n]+/g, ' ')
        .trim();
}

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
    const client = await pool.connect();
    let locked = false;
    try {
        const lockRes = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [ALERT_LOCK_ID]);
        locked = !!(lockRes.rows[0] && lockRes.rows[0].ok);
        if (!locked) return { sent: 0, skippedLocked: true };

        const { rows } = await client.query(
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

        if (!rows.length) return { sent: 0 };

        const sentSet = new Set();
        let mailOff = false;

        await runWithConcurrency(rows, MAIL_CONCURRENCY, async (r) => {
            if (mailOff) return;
            try {
                const recipientName = r.name && r.name.trim() ? r.name.trim() : 'Student';
                const courseLabel = sanitizeSubject(r.course_name) || 'your course';
                const gradeNum = Number(r.grade);
                const gradeLine =
                    r.grade != null && Number.isFinite(gradeNum)
                        ? `Your current grade in ${courseLabel} is ${Math.round(gradeNum)}%.`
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
                sentSet.add(r.rid);
            } catch (err) {
                if (err && err.code === 'MAIL_OFF') {
                    mailOff = true;
                    return;
                }
                console.error('[alerts]', err && err.message ? err.message : err);
            }
        });

        const sentIds = Array.from(sentSet);
        if (sentIds.length) {
            await client.query('UPDATE risk_students SET last_auto_alert_at = NOW() WHERE id = ANY($1::int[])', [sentIds]);
        }

        return { sent: sentIds.length, mailOff };
    } finally {
        if (locked) {
            await client.query('SELECT pg_advisory_unlock($1)', [ALERT_LOCK_ID]).catch(() => {});
        }
        client.release();
    }
}

module.exports = { sendEarlyWarningAlerts };
