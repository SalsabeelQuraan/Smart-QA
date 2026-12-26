/* Smart QA - server/services/mailer.js
   With SMTP_HOST set, mail is sent for real. With MAIL_DRY_RUN=true (and no SMTP_HOST) it is only printed in the console. */
const nodemailer = require('nodemailer');
const config = require('../config');

let transport;

function sanitizeHeader(value) {
    return String(value || '')
        .replace(/[\r\n]+/g, ' ')
        .trim();
}

function getTransport() {
    if (transport !== undefined) return transport;
    const m = config.mail || {};
    const port = Number(m.port) || 587;

    if (m.dryRun) {
        transport = nodemailer.createTransport({ jsonTransport: true });
    } else if (m.host) {
        transport = nodemailer.createTransport({
            host: m.host,
            port,
            secure: port === 465,
            connectionTimeout: 10000,
            socketTimeout: 15000,
            auth: m.user ? { user: m.user, pass: m.pass } : undefined,
        });
    } else {
        transport = null;
    }
    return transport;
}

async function sendMail(opts) {
    const mailOpts = opts || {};
    const t = getTransport();
    if (!t) {
        const err = new Error('Email is not configured on the server. Set SMTP_HOST in .env, or MAIL_DRY_RUN=true to test.');
        err.code = 'MAIL_OFF';
        throw err;
    }

    const to = sanitizeHeader(mailOpts.to);
    if (!to) {
        throw new Error('Recipient email ("to") is required.');
    }

    const from = sanitizeHeader((config.mail && config.mail.from) || '');
    const subject = sanitizeHeader(mailOpts.subject);

    const info = await t.sendMail({
        from: from || undefined,
        to,
        subject,
        text: String(mailOpts.text == null ? '' : mailOpts.text),
    });

    if (config.mail && config.mail.dryRun) {
        console.log('[mail dry run]', info.message);
    }
    return info;
}

module.exports = { sendMail };
