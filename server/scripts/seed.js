/* Smart QA - server/scripts/seed.js : runs db/seed.sql. Usage: npm run seed */
const fs = require('fs');
const path = require('path');

if (process.env.NODE_ENV === 'production' || process.env.ALLOW_SEED !== 'true') {
    console.error('Seeding needs ALLOW_SEED=true and a non-production NODE_ENV.');
    process.exit(1);
}

const pool = require('../db');

const file = path.join(__dirname, '..', 'db', 'seed.sql');

function printErrorContext(err, sqlText) {
    if (!err || !err.where) return;
    console.error('Where :', err.where);
    const m = /line (\d+)/.exec(err.where);
    if (!m) return;

    const lines = sqlText.split(/\r?\n/);
    const doIdx = lines.findIndex((l) => l.includes('DO $seed$'));
    const lineNum = doIdx >= 0 ? doIdx + 1 + Number(m[1]) - 1 : Number(m[1]);
    if (lineNum < 1 || lineNum > lines.length) return;

    console.error(`\nseed.sql, line ${lineNum} and the next ones:`);
    lines.slice(lineNum - 1, lineNum + 3).forEach((l, i) => {
        console.error(`  ${lineNum + i}: ${l.slice(0, 170)}`);
    });
}

(async () => {
    if (!fs.existsSync(file)) {
        throw new Error(`Seed file not found: ${file}`);
    }
    const sql = fs.readFileSync(file, 'utf8');
    try {
        await pool.query(sql);
        console.log('Seed done. prof@smartqa.test / student@smartqa.test  (Password123)');
    } catch (err) {
        console.error('Seed failed:', err.message);
        printErrorContext(err, sql);
        if (err.detail) console.error('Detail:', err.detail);
        if (err.hint) console.error('Hint  :', err.hint);
        process.exitCode = 1;
    } finally {
        await pool.end().catch(() => {});
    }
})();
