/* Smart QA - server/services/syllabusTopics.js
   Finds the weekly topics inside syllabus text.
   Claude first (understands any layout); if there is no API key or it fails, a simple line-pattern fallback. */
const config = require('../config');
const { extractTopics } = require('./aiReview');

const WEEK_LINE = /^\s*(?:weeks?|wk|(?:ال)?اسبوع)\s*(\d{1,2})(?:\s*[-–—]\s*\d{1,2})?\s*[:\-–—.)،]\s*(.{3,120}?)\s*$/i;
const MAX_SYLLABUS_CHARS = 40000;

function stripArabicMarks(str) {
    return String(str)
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه');
}

function normalizeKey(str) {
    return stripArabicMarks(str).trim().toLowerCase();
}

function ruleBasedTopics(text) {
    const seen = new Set();
    const out = [];
    const lines = String(text).slice(0, MAX_SYLLABUS_CHARS).split(/\r?\n/);

    for (const line of lines) {
        const cleanedLine = stripArabicMarks(line);
        const match = cleanedLine.match(WEEK_LINE);
        if (!match) continue;

        const week = parseInt(match[1], 10);
        const name = match[2].trim();
        const key = normalizeKey(name);

        if (week < 1 || week > config.lecture.weeks) continue;
        if (!key || key.length < 3 || seen.has(key)) continue;

        seen.add(key);
        out.push({ name, week, keywords: [] });
        if (out.length >= 40) break;
    }

    return out;
}

async function extractSyllabusTopics(text, professorId) {
    const ai = await extractTopics(String(text).slice(0, MAX_SYLLABUS_CHARS), professorId);
    if (ai && ai.length) return ai;
    return ruleBasedTopics(text);
}

module.exports = { extractSyllabusTopics, ruleBasedTopics };
