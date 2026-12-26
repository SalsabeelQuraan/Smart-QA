/* Smart QA - server/services/grading.js
    one grading scale for the whole app*/
const SCALE = Object.freeze([
    Object.freeze({ letter: 'A', min: 90, points: 4.0 }),
    Object.freeze({ letter: 'B+', min: 85, points: 3.5 }),
    Object.freeze({ letter: 'B', min: 80, points: 3.0 }),
    Object.freeze({ letter: 'C+', min: 75, points: 2.5 }),
    Object.freeze({ letter: 'C', min: 70, points: 2.0 }),
    Object.freeze({ letter: 'D', min: 60, points: 1.0 }),
    Object.freeze({ letter: 'F', min: 0, points: 0.0 }),
]);

function entryOf(pct) {
    if (pct == null || pct === '') return SCALE[SCALE.length - 1];
    const n = Number(pct);
    const clamped = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
    return SCALE.find((s) => clamped >= s.min) || SCALE[SCALE.length - 1];
}

const pointsOf = (pct) => entryOf(pct).points;
const letterOf = (pct) => entryOf(pct).letter;

module.exports = { SCALE, pointsOf, letterOf };
