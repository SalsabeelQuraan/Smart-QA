// Smart QA - server/test/unit/riskPrediction.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { predictFailRisk } = require('../../services/riskPrediction');

const base = { level: 2, avgDifficulty: 3, ali: 50, meanGrade: null, atRiskShare: null, passRate: null };

test('the result is a percentage between 0 and 100', () => {
    const cases = [
        base,
        { ...base, level: 4, avgDifficulty: 5, ali: 100 },
        { ...base, level: 1, avgDifficulty: 1, ali: 0 },
        { ...base, level: 4, avgDifficulty: 5, ali: 100, meanGrade: 0, atRiskShare: 1, passRate: 0 },
    ];
    assert.ok(
        cases.every((input) => {
            const r = predictFailRisk(input);
            return Number.isFinite(r.pct) && r.pct >= 0 && r.pct <= 100;
        }),
    );
});

test('bands: low and high', () => {
    const low = predictFailRisk({ level: 1, avgDifficulty: 1, ali: 0, meanGrade: null, atRiskShare: null, passRate: null });
    assert.equal(low.pct, 1);
    assert.equal(low.band, 'low');
    assert.deepEqual(low.factors, []);

    const high = predictFailRisk({ level: 2, avgDifficulty: 5, ali: 50, meanGrade: null, atRiskShare: null, passRate: null });
    assert.equal(high.pct, 33);
    assert.equal(high.band, 'high');
    assert.deepEqual(high.factors, ['Assessment difficulty 5/5']);
});

test('real student data changes the result in the right direction', () => {
    const risk = (extra) => predictFailRisk({ ...base, ...extra }).pct;
    assert.ok(risk({ meanGrade: 40 }) > risk({ meanGrade: 95 }));
    assert.ok(risk({ atRiskShare: 0.6 }) > risk({ atRiskShare: 0 }));
    assert.ok(risk({ passRate: 30 }) > risk({ passRate: 95 }));
});

test('basis says whether student data was used', () => {
    assert.equal(predictFailRisk(base).basis, 'plan only');
    assert.equal(predictFailRisk({ ...base, meanGrade: 60 }).basis, 'plan + student data');
    assert.equal(predictFailRisk({ ...base, atRiskShare: 0.2 }).basis, 'plan + student data');
    assert.equal(predictFailRisk({ ...base, passRate: 80 }).basis, 'plan + student data');
});

test('at most 3 factors are returned', () => {
    const r = predictFailRisk({ level: 4, avgDifficulty: 5, ali: 100, meanGrade: 30, atRiskShare: 0.8, passRate: 20 });
    assert.ok(Array.isArray(r.factors));
    assert.ok(r.factors.length <= 3);
});
