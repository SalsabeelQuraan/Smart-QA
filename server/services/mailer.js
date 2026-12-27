/* Smart QA - server/services/mailer.js
   Priority:
     1. MAIL_DRY_RUN=true        -> logs email to console only
     2. BREVO_API_KEY            -> sends via Brevo HTTPS API (recommended on Render)
     3. RESEND_API_KEY           -> sends via Resend HTTPS API
     4. SMTP_HOST                -> fallback via Nodemailer SMTP
*/
const nodemailer = require('nodemailer');
const config = require('../config');

let transport;

function sanitizeHeader(value) {
    return String(value || '')
        .replace(/[\r\n]+/g, ' ')
        .trim();
}

function parseSender(rawFrom) {
    const clean = sanitizeHeader(rawFrom);
    const match = clean.match(/^(.+?)\s*<([^>]+)>$/);
    if (match) {
        return {
            name: match[1].replace(/^["']|["']$/g, '').trim(),
            email: match[2].trim(),
        };
    }
    return { email: clean };
}

function resolveFrom() {
    const m = config.mail || {};
    return sanitizeHeader(m.from || process.env.MAIL_FROM || process.env.SMTP_FROM || m.user || process.env.SMTP_USER || '');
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
            requireTLS: port === 587,
            family: 4, // avoids IPv6 timeout issues on Render
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
            auth: m.user ? { user: m.user, pass: m.pass } : undefined,
        });
    } else {
        transport = null;
    }
    return transport;
}

async function sendViaBrevo({ apiKey, from, to, subject, text, html }) {
    const sender = parseSender(from);
    if (!sender.email) {
        throw new Error('Sender email (MAIL_FROM or SMTP_FROM) is required for Brevo.');
    }

    const payload = {
        sender: sender.name ? { name: sender.name, email: sender.email } : { email: sender.email },
        to: [{ email: to }],
        subject,
        textContent: text,
    };
    if (html) payload.htmlContent = html;

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Brevo API error (${res.status}): ${body}`);
    }

    const data = await res.json().catch(() => ({}));
    console.log('[mail] sent via Brevo to', to, data.messageId || '');
    return data;
}

async function sendViaResend({ apiKey, from, to, subject, text, html }) {
    if (!from) {
        throw new Error('Sender email (MAIL_FROM or SMTP_FROM) is required for Resend.');
    }

    const payload = {
        from,
        to: [to],
        subject,
        text,
    };
    if (html) payload.html = html;

    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Resend API error (${res.status}): ${body}`);
    }

    const data = await res.json().catch(() => ({}));
    console.log('[mail] sent via Resend to', to, data.id || '');
    return data;
}

async function sendMail(opts) {
    const mailOpts = opts || {};
    const m = config.mail || {};

    const to = sanitizeHeader(mailOpts.to);
    if (!to) {
        throw new Error('Recipient email ("to") is required.');
    }

    const from = resolveFrom();
    const subject = sanitizeHeader(mailOpts.subject);
    const text = String(mailOpts.text == null ? '' : mailOpts.text);
    const html = mailOpts.html ? String(mailOpts.html) : undefined;

    // 1) Dry run (local testing)
    if (m.dryRun) {
        const t = getTransport();
        const info = await t.sendMail({ from: from || undefined, to, subject, text, html });
        console.log('[mail dry run]', info.message);
        return info;
    }

    // 2) Brevo HTTPS API
    const brevoKey = (process.env.BREVO_API_KEY || '').trim();
    if (brevoKey) {
        return sendViaBrevo({ apiKey: brevoKey, from, to, subject, text, html });
    }

    // 3) Resend HTTPS API
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey) {
        return sendViaResend({ apiKey: resendKey, from, to, subject, text, html });
    }

    // 4) Nodemailer SMTP fallback
    const t = getTransport();
    if (!t) {
        const err = new Error('Email is not configured on the server. Set BREVO_API_KEY, RESEND_API_KEY, SMTP_HOST, or MAIL_DRY_RUN=true.');
        err.code = 'MAIL_OFF';
        throw err;
    }

    const info = await t.sendMail({
        from: from || undefined,
        to,
        subject,
        text,
        html,
    });
    console.log('[mail] sent via SMTP to', to, info.messageId || '');
    return info;
}

module.exports = { sendMail };
