/* Smart QA - server/services/professorInvite.js : one-time professor invite codes */
const crypto = require('crypto');
const config = require('../config');
const pool = require('../db');
const { sendMail } = require('./mailer');

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function normalizeEmail(email) {
    return String(email || '')
        .trim()
        .toLowerCase();
}

function isProfessorEmailAllowed(email) {
    const clean = normalizeEmail(email);
    if (!clean || !clean.includes('@')) return false;

    const inviteCfg = (config && config.invite) || {};
    const professorEmails = Array.isArray(inviteCfg.professorEmails) ? inviteCfg.professorEmails : [];
    const professorDomains = Array.isArray(inviteCfg.professorDomains)
        ? inviteCfg.professorDomains
              .map((d) =>
                  String(d || '')
                      .trim()
                      .toLowerCase()
                      .replace(/^@+/, ''),
              )
              .filter(Boolean)
        : [];

    if (professorEmails.includes(clean)) return true;
    if (professorDomains.some((d) => clean.endsWith('@' + d))) return true;

    return false;
}

async function sendProfessorInviteToEmail(email) {
    const cleanEmail = normalizeEmail(email);
    if (!isProfessorEmailAllowed(cleanEmail)) {
        return { sent: false, reason: 'not_authorized' };
    }

    const code = String(crypto.randomInt(100000, 1000000));

    const saved = await pool.query(
        `INSERT INTO professor_invites (email, code_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '15 minutes')
         ON CONFLICT (email) DO UPDATE
            SET code_hash = EXCLUDED.code_hash,
                expires_at = EXCLUDED.expires_at,
                attempts = 0,
                created_at = NOW()
          WHERE professor_invites.created_at < NOW() - INTERVAL '1 minute'`,
        [cleanEmail, sha(code)],
    );
    if (!saved.rowCount) return { sent: false, reason: 'too_soon' };

    await sendMail({
        to: cleanEmail,
        subject: 'Your Smart QA professor invite code',
        text: 'Hello,\n\nYour invite code is: ' + code + '\nIt is valid for 15 minutes and works once.',
    });
    return { sent: true, email: cleanEmail };
}

async function useProfessorCode(email, code) {
    const cleanEmail = normalizeEmail(email);
    const cleanCode = String(code || '').trim();
    if (!cleanEmail || !cleanCode) return false;

    const inviteCfg = (config && config.invite) || {};

    // 1) Optional static invite code from PROFESSOR_INVITE_CODE (for allowed professor emails/domains)
    if (inviteCfg.professorCode && isProfessorEmailAllowed(cleanEmail)) {
        const expected = Buffer.from(sha(inviteCfg.professorCode), 'utf8');
        const given = Buffer.from(sha(cleanCode), 'utf8');
        if (expected.length === given.length && crypto.timingSafeEqual(expected, given)) {
            return true;
        }
    }

    // 2) One-time invite code sent by email
    const ok = await pool.query(
        `DELETE FROM professor_invites
          WHERE email = $1 AND code_hash = $2 AND expires_at > NOW() AND attempts < 5`,
        [cleanEmail, sha(cleanCode)],
    );
    if (ok.rowCount) return true;

    await pool.query(
        `UPDATE professor_invites
            SET attempts = attempts + 1
          WHERE email = $1 AND expires_at > NOW() AND attempts < 5`,
        [cleanEmail],
    );
    return false;
}

module.exports = { sendProfessorInviteToEmail, useProfessorCode, isProfessorEmailAllowed };
