/* Smart QA - server/services/earlyWarning.js
   Simulates a NEW assessment before it is saved and returns warnings + a better date. */
const { computeAli } = require('./academicLoad');
const { predictFailRisk } = require('./riskPrediction');

const WEEKS = 16;
const DAY = 86400000;

function previewAssessment(o) {
    const course = o.course;
    const start = new Date(course.term_start);
    const draft = o.draft;
    const before = computeAli(o.list, course.term_start);
    const after = computeAli(o.list.concat([draft]), course.term_start);
    const rawWeek = Math.floor((new Date(draft.due_at) - start) / (7 * DAY));
    const hasWeek = rawWeek >= 0 && rawWeek < WEEKS;
    const week = hasWeek ? rawWeek : -1;
    const warnings = [];

    if (hasWeek && after.weeks[week] >= 75) {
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
        const near = o.list.filter((x) => Math.abs(new Date(x.due_at) - new Date(draft.due_at)) <= 48 * 3600000).map((x) => x.title);
        warnings.push({
            severity: 'high',
            title: 'Less than 48 hours from another assessment',
            text: near.join(', ') || 'Another assessment in this course.',
        });
    }

    if (o.cross.length) {
        warnings.push({
            severity: o.cross.length >= 2 ? 'high' : 'medium',
            title: 'Your students also have ' + o.cross.length + ' assessment(s) in other courses',
            text: o.cross.map((x) => x.code + ' ' + x.type).join(', ') + ' within 48 hours.',
        });
    }

    if (after.band !== before.band && (after.band === 'high' || after.band === 'critical')) {
        warnings.push({
            severity: 'high',
            title: 'Academic Load Index becomes "' + after.band + '"',
            text: 'ALI ' + before.value + ' to ' + after.value + '.',
        });
    }

    const inputs = o.inputs;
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
    if (warnings.length) {
        [-14, -7, 7, 14].forEach((d) => {
            const t = new Date(new Date(draft.due_at).getTime() + d * DAY);
            const wk = Math.floor((t - start) / (7 * DAY));
            if (wk < 0 || wk >= WEEKS) return;
            const a = computeAli(o.list.concat([Object.assign({}, draft, { due_at: t })]), course.term_start);
            if (!suggestion || a.value < suggestion.ali)
                suggestion = { dueAt: t.toISOString().slice(0, 10), week: wk + 1, ali: a.value, peak: a.peak };
        });
        if (suggestion && suggestion.ali >= after.value) suggestion = null;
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
