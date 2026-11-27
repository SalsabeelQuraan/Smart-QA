/* Smart QA - server/routes/i18n.js
   GET  /api/i18n/dictionary   -> every cached Arabic translation
   POST /api/i18n/translate    body { strings: [...] } -> { translations: { english: arabic } } */
const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { translateBatch } = require('../services/translator');

const router = express.Router();

const translateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many translation requests, please try again later.' },
});

function looksLikePersonName(str) {
    if (/^(dr\.?|prof\.?|mr\.?|mrs\.?|ms\.?|eng\.?)\s+/i.test(str)) return true;
    const words = str.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Z][a-zA-Z.'’-]{1,25}$/.test(w))) {
        return true;
    }
    return false;
}

router.get('/dictionary', async (req, res) => {
    try {
        const { rows } = await pool.query('SELECT source, target FROM translations WHERE lang = $1', ['ar']);
        const dict = {};
        rows.forEach((r) => {
            if (r && r.source != null && r.target != null) {
                dict[r.source] = r.target;
            }
        });
        return res.json({ translations: dict });
    } catch (err) {
        console.error('[i18n] dictionary fallback:', err.message || err);
        return res.json({ translations: {} });
    }
});

router.post('/translate', translateLimiter, async (req, res) => {
    try {
        const raw = Array.isArray((req.body || {}).strings) ? req.body.strings : [];
        const strings = Array.from(
            new Set(
                raw
                    .map((s) => String(s == null ? '' : s).trim())
                    .filter(
                        (s) => s.length >= 2 && s.length <= 200 && /[A-Za-z]{3,}/.test(s) && s.indexOf('@') < 0 && !looksLikePersonName(s),
                    ),
            ),
        ).slice(0, 40);

        if (!strings.length) {
            return res.json({ translations: {} });
        }

        const userId = req.user && req.user.id != null ? req.user.id : null;
        try {
            const translations = await translateBatch(strings, userId);
            return res.json({
                translations: translations && typeof translations === 'object' ? translations : {},
            });
        } catch (batchErr) {
            console.error('[i18n] translateBatch fallback:', batchErr.message || batchErr);
            return res.json({ translations: {} });
        }
    } catch (err) {
        console.error('[i18n] translate error:', err.message || err);
        return res.status(500).json({ message: 'Server error.' });
    }
});

module.exports = router;
