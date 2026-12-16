/* Smart QA - server/services/professorInvite.js */
const config = require('../config');
const { sendMail } = require('./mailer');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getAllowedProfessorEmails() {
    const inviteCfg = config.invite || {};
    const raw = inviteCfg.professorEmails;
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];

    return list
        .map((entry) =>
            String(entry || '')
                .trim()
                .toLowerCase(),
        )
        .filter(Boolean);
}

async function sendProfessorInviteToEmail(email) {
    const code = config.invite && config.invite.professorCode;
    if (!code) {
        return { sent: false, reason: 'missing_code' };
    }

    const normalizedEmail = String(email || '')
        .trim()
        .toLowerCase();
    if (!EMAIL_RE.test(normalizedEmail)) {
        return { sent: false, reason: 'invalid_email' };
    }

    const allowed = getAllowedProfessorEmails();
    if (!allowed.length || !allowed.includes(normalizedEmail)) {
        return { sent: false, reason: 'not_authorized' };
    }

    await sendMail({
        to: normalizedEmail,
        subject: 'Your Smart QA professor invite code',
        text:
            'Hello,\n\n' +
            'Your professor invite code is: ' +
            code +
            '\n\n' +
            'Use it on the registration page.\n\n' +
            'If you did not request this, ignore this email.',
    });

    return { sent: true, email: normalizedEmail };
}

module.exports = { sendProfessorInviteToEmail };
