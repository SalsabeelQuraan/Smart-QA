/* Smart QA - server/services/academicLoad.js
   Academic Load Index (ALI): one number 0-100 for a course, based on hours x difficulty,
   the peak week, the average active week and how much the assessments cluster together. */
const config = require('../config');
const { buildWeeks } = require('./courseLoad');

const A = config.ali || {};
const MS_PER_HOUR = A.msPerHour || 3600000;
const OVERLOAD_THRESHOLD = A.overloadThreshold != null ? A.overloadThreshold : 75;
const CLUSTER_OVERLOAD_WEIGHT = A.clusterOverloadWeight != null ? A.clusterOverloadWeight : 25;
const CLUSTER_PAIR_WEIGHT = A.clusterPairWeight != null ? A.clusterPairWeight : 15;
const DEFAULT_DIFFICULTY = A.defaultDifficulty || {};
const BANDS = A.bands || { low: 40, moderate: 65, high: 85 };
const WEIGHTS = A.weights || { peak: 0.45, mean: 0.35, cluster: 0.2 };

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const sum = (a) => a.reduce((s, v) => s + Number(v || 0), 0);

function levelOf(course) {
    const safeCourse = course || {};
    const explicit = parseInt(safeCourse.level, 10);
    if (explicit >= 1 && explicit <= 4) return explicit;
    const match = String(safeCourse.code || '').match(/\d/);
    return clamp(parseInt((match && match[0]) || '2', 10), 1, 4);
}

function difficultyOf(a) {
    const item = a || {};
    const raw = item.difficulty != null ? Number(item.difficulty) : Number(DEFAULT_DIFFICULTY[item.type]);
    const d = Number.isFinite(raw) ? raw : 3;
    return clamp(d, 1, 5);
}

const multiplier = (a) => (A.multiplierBase ?? 0.7) + (A.multiplierPerPoint ?? 0.15) * difficultyOf(a);

function bandOf(v) {
    if (v < BANDS.low) return 'low';
    if (v < BANDS.moderate) return 'moderate';
    if (v < BANDS.high) return 'high';
    return 'critical';
}

function countClosePairs(list) {
    const dated = list
        .map((a) => ({ item: a, ts: new Date(a.due_at).getTime() }))
        .filter((x) => Number.isFinite(x.ts))
        .sort((a, b) => a.ts - b.ts);
    const heavy = (a) => a.type === 'exam' || a.type === 'quiz' || Number(a.weight) >= 15;
    const closeHours = A.closeHours != null ? A.closeHours : 72;
    let n = 0;
    for (let i = 0; i < dated.length - 1; i++) {
        const gap = (dated[i + 1].ts - dated[i].ts) / MS_PER_HOUR;
        if (gap <= closeHours && (heavy(dated[i].item) || heavy(dated[i + 1].item))) n++;
    }
    return n;
}

function computeAli(list, termStart) {
    const safeList = Array.isArray(list) ? list : [];
    const { weekHours, index } = buildWeeks(safeList, termStart, multiplier);
    const safeIndex = Array.isArray(index) ? index.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) : [];
    const active = safeIndex.filter((v) => v > 0);
    const peak = Math.max(0, ...safeIndex);
    const meanActive = active.length ? sum(active) / active.length : 0;
    const overloadWeeks = safeIndex.filter((v) => v >= OVERLOAD_THRESHOLD).length;
    const closePairs = countClosePairs(safeList);
    const cluster = Math.min(100, overloadWeeks * CLUSTER_OVERLOAD_WEIGHT + closePairs * CLUSTER_PAIR_WEIGHT);

    const value = clamp(Math.round(WEIGHTS.peak * peak + WEIGHTS.mean * meanActive + WEIGHTS.cluster * cluster), 0, 100);

    const totalW = sum(safeList.map((a) => a && a.weight));
    const avgDifficulty = safeList.length
        ? Math.round(
              (totalW
                  ? sum(safeList.map((a) => difficultyOf(a) * Number((a && a.weight) || 0))) / totalW
                  : sum(safeList.map(difficultyOf)) / safeList.length) * 10,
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
        weeks: safeIndex,
        weekHours: weekHours,
    };
}

module.exports = { computeAli, levelOf, difficultyOf, bandOf };
