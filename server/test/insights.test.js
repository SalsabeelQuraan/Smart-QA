const test = require('node:test');
const assert = require('node:assert/strict');
const { computeAli } = require('../services/academicLoad');
const { predictFailRisk } = require('../services/riskPrediction');

const start = '2026-09-01';

test('ALI is higher when assessments cluster', () => {
    const spread = [
        { id: 1, type: 'exam', due_at: '2026-09-20', weight: 30 },
        { id: 2, type: 'assignment', due_at: '2026-10-20', weight: 10 },
    ];
    const clustered = [
        { id: 1, type: 'exam', due_at: '2026-09-20', weight: 30 },
        { id: 2, type: 'assignment', due_at: '2026-09-21', weight: 10 },
    ];
    assert.ok(computeAli(clustered, start).value > computeAli(spread, start).value);
});

test('harder assessments raise the index', () => {
    const easy = [{ id: 1, type: 'exam', due_at: '2026-09-20', weight: 30, difficulty: 1 }];
    const hard = [{ id: 1, type: 'exam', due_at: '2026-09-20', weight: 30, difficulty: 5 }];
    assert.ok(computeAli(hard, start).value > computeAli(easy, start).value);
});

test('fail risk grows with load and level', () => {
    const base = { level: 2, avgDifficulty: 3, ali: 40, meanGrade: null, atRiskShare: null, passRate: null };
    assert.ok(predictFailRisk(Object.assign({}, base, { ali: 80 })).pct > predictFailRisk(base).pct);
    assert.ok(predictFailRisk(Object.assign({}, base, { level: 4 })).pct > predictFailRisk(base).pct);
});
