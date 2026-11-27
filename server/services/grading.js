/* Smart QA - server/services/grading.js
    one grading scale for the whole app*/
const SCALE = [
    { letter: 'A', min: 90, points: 4.0 },
    { letter: 'B+', min: 85, points: 3.5 },
    { letter: 'B', min: 80, points: 3.0 },
    { letter: 'C+', min: 75, points: 2.5 },
    { letter: 'C', min: 70, points: 2.0 },
    { letter: 'D', min: 60, points: 1.0 },
    { letter: 'F', min: 0, points: 0.0 },
];
const pointsOf = (pct) => SCALE.find((s) => pct >= s.min).points;

module.exports = { SCALE, pointsOf };
