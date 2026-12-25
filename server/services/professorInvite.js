/* Smart QA - server/services/professorInvite.js : one-time professor invite codes */
const crypto = require('crypto');
const config = require('../config');
const pool = require('../db');
const { sendMail } = require('./mailer');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function sendProfessorInviteToEmail(email) {
    if (!config.invite.professorEmails.includes(email)) {
        return { sent: false, reason: 'not_authorized' };
    }

    const code = String(crypto.randomInt(100000, 1000000));

    const saved = await pool.query(
        `INSERT INTO professor_invites (email, code_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '15 minutes')
         ON CONFLICT (email) DO UPDATE
            SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
                attempts = 0, created_at = NOW()
          WHERE professor_invites.created_at < NOW() - INTERVAL '1 minute'`,
        [email, sha(code)],
    );
    if (!saved.rowCount) return { sent: false, reason: 'too_soon' };

    await sendMail({
        to: email,
        subject: 'Your Smart QA professor invite code',
        text: 'Hello,\n\nYour invite code is: ' + code + '\nIt is valid for 15 minutes and works once.',
    });
    return { sent: true, email };
}

async function useProfessorCode(email, code) {
    const ok = await pool.query(
        `DELETE FROM professor_invites
          WHERE email = $1 AND code_hash = $2 AND expires_at > NOW() AND attempts < 5`,
        [email, sha(String(code || '').trim())],
    );
    if (ok.rowCount) return true;
    await pool.query('UPDATE professor_invites SET attempts = attempts + 1 WHERE email = $1', [email]);
    return false;
}

module.exports = { sendProfessorInviteToEmail, useProfessorCode };
