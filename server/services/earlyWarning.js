/* Smart QA - server/services/earlyWarning.js
   Simulates a NEW assessment before it is saved and returns warnings + a better date. */
const config = require('../config');
const { computeAli } = require('./academicLoad');
const { predictFailRisk } = require('./riskPrediction');

const WEEKS = 16;
const DAY = 86400000;
const CLOSE_HOURS = (config.ali && config.ali.closeHours) || 48;
const WINDOW_MS = CLOSE_HOURS * 3600000;
const OVERLOAD_THRESHOLD = (config.ali && config.ali.overloadThreshold) || 75;

function previewAssessment(o) {
    const opts = o || {};
    const course = opts.course || {};
    const list = Array.isArray(opts.list) ? opts.list : [];
    const cross = Array.isArray(opts.cross) ? opts.cross : [];
    const draft = opts.draft || {};

    const start = new Date(course.term_start);
    const dueTime = new Date(draft.due_at).getTime();
    const hasValidDue = Number.isFinite(dueTime) && Number.isFinite(start.getTime());

    const before = computeAli(list, course.term_start);
    const after = computeAli([...list, draft], course.term_start);

    const rawWeek = hasValidDue ? Math.floor((dueTime - start.getTime()) / (7 * DAY)) : -1;
    const hasWeek = rawWeek >= 0 && rawWeek < WEEKS;
    const week = hasWeek ? rawWeek : -1;
    const warnings = [];

    if (hasWeek && after.weeks[week] >= OVERLOAD_THRESHOLD) {
        warnings.push({
            severity: 'high',
            title: 'Week ' + (week + 1) + ' would be overloaded',
            text: 'Workload in that week reaches ' + after.weeks[week] + '/100 (now ' + before.weeks[week] + ').',
        });
    } else if (hasWeek && after.weeks[week] >= 50 && after.weeks[week] - before.weeks[week] >= 20) {
        warnings.push({
            severity: 'medium',
            title: 'Big jump in Week ' + (week + 1),
            text: 'Workload goes from ' + before.weeks[week] + ' to ' + after.weeks[week] + '/100.',
        });
    }

    if (after.closePairs > before.closePairs) {
        const near = hasValidDue
            ? list
                  .filter((x) => {
                      const t = new Date(x && x.due_at).getTime();
                      return Number.isFinite(t) && Math.abs(t - dueTime) <= WINDOW_MS;
                  })
                  .map((x) => x.title)
                  .filter(Boolean)
            : [];
        warnings.push({
            severity: 'high',
            title: 'Less than ' + CLOSE_HOURS + ' hours from another assessment',
            text: near.join(', ') || 'Another assessment in this course.',
        });
    }

    if (cross.length) {
        warnings.push({
            severity: cross.length >= 2 ? 'high' : 'medium',
            title: 'Your students also have ' + cross.length + ' assessment(s) in other courses',
            text: cross.map((x) => x.code + ' ' + x.type).join(', ') + ' within ' + CLOSE_HOURS + ' hours.',
        });
    }

    if (after.band !== before.band && (after.band === 'high' || after.band === 'critical')) {
        warnings.push({
            severity: 'high',
            title: 'Academic Load Index becomes "' + after.band + '"',
            text: 'ALI ' + before.value + ' to ' + after.value + '.',
        });
    }

    const inputs = opts.inputs || {};
    const rBefore = predictFailRisk(Object.assign({}, inputs, { ali: before.value, avgDifficulty: before.avgDifficulty }));
    const rAfter = predictFailRisk(Object.assign({}, inputs, { ali: after.value, avgDifficulty: after.avgDifficulty }));
    if (rAfter.pct >= 30 && rAfter.pct - rBefore.pct >= 3) {
        warnings.push({
            severity: 'medium',
            title: 'Estimated failure risk rises (~' + rBefore.pct + '% to ~' + rAfter.pct + '%)',
            text: '~' + rBefore.pct + '% to ~' + rAfter.pct + '% (Estimated fail risk — rule-based estimate, not a trained model).',
        });
    }

    let suggestion = null;
    if (warnings.length && hasValidDue) {
        for (const d of [-14, -7, 7, 14]) {
            const t = new Date(dueTime + d * DAY);
            const wk = Math.floor((t.getTime() - start.getTime()) / (7 * DAY));
            if (wk < 0 || wk >= WEEKS) continue;
            const a = computeAli([...list, Object.assign({}, draft, { due_at: t })], course.term_start);
            if (a.value < after.value && (!suggestion || a.value < suggestion.ali)) {
                suggestion = { dueAt: t.toISOString().slice(0, 10), week: wk + 1, ali: a.value, peak: a.peak };
            }
        }
    }

    return {
        warnings: warnings,
        before: { value: before.value, band: before.band, peak: before.peak },
        after: { value: after.value, band: after.band, peak: after.peak },
        risk: {
            before: rBefore.pct,
            after: rAfter.pct,
            label: 'Estimated fail risk',
            basis: 'rule-based',
            note: 'estimate, not a trained model',
        },
        suggestion: suggestion,
    };
}

module.exports = { previewAssessment };
