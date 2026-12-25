/* Smart QA - server/services/mailer.js
   With SMTP_HOST set, mail is sent for real. With MAIL_DRY_RUN=true (and no SMTP_HOST) it is only printed in the console. */
const nodemailer = require('nodemailer');
const config = require('../config');

let transport;

function getTransport() {
    if (transport !== undefined) return transport;
    const m = config.mail;
    if (m.dryRun) {
        transport = nodemailer.createTransport({ jsonTransport: true });
    } else if (m.host) {
        transport = nodemailer.createTransport({
            host: m.host,
            port: m.port,
            secure: m.port === 465,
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
    const info = await t.sendMail({
        from: config.mail.from,
        to: mailOpts.to,
        subject: mailOpts.subject,
        text: mailOpts.text,
    });
    if (config.mail.dryRun) console.log('[mail dry run]', info.message);
    return info;
}

module.exports = { sendMail };
