/* Smart QA - server/services/syllabusTopics.js
   Finds the weekly topics inside syllabus text.
   Claude first (understands any layout); if there is no API key or it fails, a simple line-pattern fallback. */
const config = require('../config');
const { extractTopics } = require('./aiReview');

const WEEK_LINE = /^\s*(?:weeks?|wk|(?:ال)?اسبوع)\s*(\d{1,2})(?:\s*[-–—]\s*\d{1,2})?\s*[:\-–—.)،]\s*(.{3,120}?)\s*$/i;
const MAX_SYLLABUS_CHARS = 40000;
const MAX_TOPICS = 40;

function stripArabicMarks(str) {
    return String(str || '')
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
    const maxWeeks = (config.lecture && Number(config.lecture.weeks)) || 16;
    const lines = String(text || '')
        .slice(0, MAX_SYLLABUS_CHARS)
        .split(/\r?\n/);

    for (const line of lines) {
        const cleanedLine = stripArabicMarks(line);
        const match = cleanedLine.match(WEEK_LINE);
        if (!match) continue;

        const week = parseInt(match[1], 10);
        const name = match[2]
            .trim()
            .replace(/[.،,;]+$/g, '')
            .trim();
        const key = normalizeKey(name);

        if (!Number.isInteger(week) || week < 1 || week > maxWeeks) continue;
        if (!key || key.length < 3 || seen.has(key)) continue;

        seen.add(key);
        out.push({ name, week, keywords: [] });
        if (out.length >= MAX_TOPICS) break;
    }

    return out;
}

async function extractSyllabusTopics(text, professorId) {
    const slice = String(text || '')
        .slice(0, MAX_SYLLABUS_CHARS)
        .trim();
    if (!slice) return [];

    const ai = await extractTopics(slice, professorId);
    if (Array.isArray(ai) && ai.length) return ai;
    return ruleBasedTopics(slice);
}

module.exports = { extractSyllabusTopics, ruleBasedTopics };
