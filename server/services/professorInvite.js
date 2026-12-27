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

function splitList(val) {
    if (Array.isArray(val)) {
        return val
            .map((x) =>
                String(x || '')
                    .trim()
                    .toLowerCase(),
            )
            .filter(Boolean);
    }
    if (typeof val === 'string') {
        return val
            .split(/[\s,;]+/)
            .map((x) => x.trim().toLowerCase())
            .filter(Boolean);
    }
    return [];
}

function getInviteConfig() {
    const inviteCfg = (config && config.invite) || {};

    const rawEmails = [
        ...splitList(inviteCfg.professorEmails),
        ...splitList(process.env.PROFESSOR_EMAILS),
        ...splitList(process.env.INVITE_PROFESSOR_EMAILS),
    ];

    const rawDomains = [
        ...splitList(inviteCfg.professorDomains),
        ...splitList(process.env.PROFESSOR_DOMAINS),
        ...splitList(process.env.INVITE_PROFESSOR_DOMAINS),
    ].map((d) => d.replace(/^@+/, ''));

    const staticCode = String(inviteCfg.professorCode || process.env.PROFESSOR_INVITE_CODE || '').trim();

    return {
        professorEmails: Array.from(new Set(rawEmails)),
        professorDomains: Array.from(new Set(rawDomains)),
        professorCode: staticCode,
    };
}

function isProfessorEmailAllowed(email) {
    const clean = normalizeEmail(email);
    if (!clean || !clean.includes('@')) return false;

    const { professorEmails, professorDomains } = getInviteConfig();

    if (professorEmails.includes(clean)) return true;
    if (professorDomains.some((d) => clean.endsWith('@' + d))) return true;

    return false;
}

async function sendProfessorInviteToEmail(email) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
        console.warn('[professorInvite] invalid_email:', email);
        return { sent: false, reason: 'invalid_email' };
    }

    if (!isProfessorEmailAllowed(cleanEmail)) {
        const cfg = getInviteConfig();
        console.warn('[professorInvite] not_authorized:', cleanEmail, {
            emailsCount: cfg.professorEmails.length,
            domainsCount: cfg.professorDomains.length,
        });
        return { sent: false, reason: 'not_authorized' };
    }

    const code = String(crypto.randomInt(100000, 1000000));

    let saved;
    try {
        saved = await pool.query(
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
    } catch (dbErr) {
        console.error('[professorInvite] db_error:', dbErr && dbErr.message ? dbErr.message : dbErr);
        throw dbErr;
    }

    if (!saved.rowCount) {
        console.warn('[professorInvite] too_soon:', cleanEmail);
        return { sent: false, reason: 'too_soon' };
    }

    try {
        await sendMail({
            to: cleanEmail,
            subject: 'Your Smart QA professor invite code',
            text: 'Hello,\n\nYour invite code is: ' + code + '\nIt is valid for 15 minutes and works once.',
        });
    } catch (mailErr) {
        // Roll back the unused invite row so the user isn't locked out for 1 minute on mail failure
        await pool.query('DELETE FROM professor_invites WHERE email = $1 AND code_hash = $2', [cleanEmail, sha(code)]).catch(() => {});
        console.error('[professorInvite] mail_failed:', cleanEmail, mailErr && mailErr.message ? mailErr.message : mailErr);
        throw mailErr;
    }

    console.log('[professorInvite] sent:', cleanEmail);
    return { sent: true, email: cleanEmail };
}

async function useProfessorCode(email, code) {
    const cleanEmail = normalizeEmail(email);
    const cleanCode = String(code || '').trim();
    if (!cleanEmail || !cleanCode) return false;

    const { professorCode } = getInviteConfig();

    // 1) Optional static invite code from PROFESSOR_INVITE_CODE (for allowed professor emails/domains)
    if (professorCode && isProfessorEmailAllowed(cleanEmail)) {
        const expected = Buffer.from(sha(professorCode), 'utf8');
        const given = Buffer.from(sha(cleanCode), 'utf8');
        if (expected.length === given.length && crypto.timingSafeEqual(expected, given)) {
            return true;
        }
    }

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

module.exports = {
    sendProfessorInviteToEmail,
    useProfessorCode,
    isProfessorEmailAllowed,
};
