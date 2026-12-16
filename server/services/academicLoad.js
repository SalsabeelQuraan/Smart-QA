/* Smart QA - server/services/academicLoad.js
   Academic Load Index (ALI): one number 0-100 for a course, based on hours x difficulty,
   the peak week, the average active week and how much the assessments cluster together. */
const config = require('../config');
const { buildWeeks } = require('./courseLoad');

const A = config.ali;
const MS_PER_HOUR = A.msPerHour || 3600000;
const OVERLOAD_THRESHOLD = A.overloadThreshold != null ? A.overloadThreshold : 75;
const CLUSTER_OVERLOAD_WEIGHT = A.clusterOverloadWeight != null ? A.clusterOverloadWeight : 25;
const CLUSTER_PAIR_WEIGHT = A.clusterPairWeight != null ? A.clusterPairWeight : 15;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const sum = (a) => a.reduce((s, v) => s + Number(v || 0), 0);

function levelOf(course) {
    const explicit = parseInt(course.level, 10);
    if (explicit >= 1 && explicit <= 4) return explicit;
    return clamp(parseInt((String(course.code).match(/\d/) || ['2'])[0], 10), 1, 4);
}

function difficultyOf(a) {
    const d = a.difficulty != null ? Number(a.difficulty) : A.defaultDifficulty[a.type] || 3;
    return clamp(d, 1, 5);
}

const multiplier = (a) => A.multiplierBase + A.multiplierPerPoint * difficultyOf(a);

function bandOf(v) {
    if (v < A.bands.low) return 'low';
    if (v < A.bands.moderate) return 'moderate';
    if (v < A.bands.high) return 'high';
    return 'critical';
}

function countClosePairs(list) {
    const sorted = list.slice().sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
    const heavy = (a) => a.type === 'exam' || a.type === 'quiz' || Number(a.weight) >= 15;
    let n = 0;
    for (let i = 0; i < sorted.length - 1; i++) {
        const gap = (new Date(sorted[i + 1].due_at) - new Date(sorted[i].due_at)) / MS_PER_HOUR;
        if (gap <= A.closeHours && (heavy(sorted[i]) || heavy(sorted[i + 1]))) n++;
    }
    return n;
}

function computeAli(list, termStart) {
    const { weekHours, index } = buildWeeks(list, termStart, multiplier);
    const active = index.filter((v) => v > 0);
    const peak = Math.max.apply(null, index.concat([0]));
    const meanActive = active.length ? sum(active) / active.length : 0;
    const overloadWeeks = index.filter((v) => v >= OVERLOAD_THRESHOLD).length;
    const closePairs = countClosePairs(list);
    const cluster = Math.min(100, overloadWeeks * CLUSTER_OVERLOAD_WEIGHT + closePairs * CLUSTER_PAIR_WEIGHT);

    const W = A.weights;
    const value = Math.round(W.peak * peak + W.mean * meanActive + W.cluster * cluster);

    // average difficulty, weighted by the grade weight of each assessment
    const totalW = sum(list.map((a) => a.weight));
    const avgDifficulty = list.length
        ? Math.round(
              (totalW
                  ? sum(list.map((a) => difficultyOf(a) * Number(a.weight || 0))) / totalW
                  : sum(list.map(difficultyOf)) / list.length) * 10,
          ) / 10
        : null;

    return {
        value: value,
        band: bandOf(value),
        peak: peak,
        meanActive: Math.round(meanActive),
        overloadWeeks: overloadWeeks,
        closePairs: closePairs,
        avgDifficulty: avgDifficulty,
        weeks: index,
        weekHours: weekHours,
    };
}

module.exports = { computeAli, levelOf, difficultyOf, bandOf };
