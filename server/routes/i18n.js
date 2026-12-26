/* Smart QA - server/routes/i18n.js
   GET  /api/i18n/dictionary   -> cached Arabic translations from DB (auth required)
   POST /api/i18n/translate    body { strings: [...] } -> { translations: { english: arabic } } (auth required) */
const express = require('express');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const config = require('../config');
const { aiLimit } = require('../limit');
const { requireAuth } = require('../middleware/auth');
const { translateBatch } = require('../services/translator');

const router = express.Router();

const MAX_RAW_STRINGS = 200;
const MAX_BATCH_STRINGS = 40;

const translateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: config.env === 'test' ? 1000 : 30,
    keyGenerator: (req) => (req.user && req.user.id ? `user:${req.user.id}` : req.ip),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many translation requests, please try again later.' },
});

function flattenStrings(obj, out = new Set()) {
    if (!obj || typeof obj !== 'object') return out;
    for (const val of Object.values(obj)) {
        if (typeof val === 'string') {
            const clean = val.replace(/\s+/g, ' ').trim();
            if (clean) out.add(clean);
        } else if (val && typeof val === 'object') {
            flattenStrings(val, out);
        }
    }
    return out;
}

function loadLocaleStrings(localeFile) {
    const publicDir = config.publicDir || path.join(__dirname, '..', '..', 'public');
    const fullPath = path.join(publicDir, 'i18n', localeFile);
    try {
        if (!fs.existsSync(fullPath)) return {};
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
        console.error(`[i18n] failed reading ${localeFile}:`, err.message || err);
        return {};
    }
}

const EN_LOCALE = loadLocaleStrings('en.json');
const EN_STRINGS = flattenStrings(EN_LOCALE);

function looksLikePersonName(str) {
    if (/^(dr\.?|prof\.?|mr\.?|mrs\.?|ms\.?|eng\.?)\s+/i.test(str)) return true;
    const words = str.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Z][a-zA-Z.'’-]{1,25}$/.test(w))) {
        return true;
    }
    return false;
}

function isAllowedDynamicString(s) {
    if (s.length < 2 || s.length > 200) return false;
    if (!/[A-Za-z]{3,}/.test(s) || s.indexOf('@') >= 0) return false;
    if (looksLikePersonName(s)) return false;
    return true;
}

router.get('/dictionary', requireAuth, async (req, res) => {
    try {
        const limit = Math.min(5000, Math.max(1, parseInt(req.query.limit, 10) || 5000));
        const { rows } = await pool.query('SELECT source, target FROM translations WHERE lang = $1 ORDER BY source LIMIT $2', [
            'ar',
            limit,
        ]);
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

router.post('/translate', requireAuth, translateLimiter, async (req, res) => {
    try {
        const raw = Array.isArray((req.body || {}).strings) ? req.body.strings.slice(0, MAX_RAW_STRINGS) : [];
        const strings = Array.from(
            new Set(
                raw
                    .map((s) =>
                        String(s == null ? '' : s)
                            .replace(/\s+/g, ' ')
                            .trim(),
                    )
                    .filter((s) => !EN_STRINGS.has(s) && isAllowedDynamicString(s)),
            ),
        ).slice(0, MAX_BATCH_STRINGS);

        if (!strings.length) {
            return res.json({ translations: {} });
        }

        const userId = req.user.id;
        try {
            const translations = await aiLimit(() => translateBatch(strings, userId));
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
