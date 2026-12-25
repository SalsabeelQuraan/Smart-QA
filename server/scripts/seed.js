/* Smart QA - server/scripts/seed.js : runs db/seed.sql. Usage: npm run seed */
const fs = require('fs');
const path = require('path');

if (process.env.NODE_ENV === 'production' || process.env.ALLOW_SEED !== 'true') {
    console.error('Seeding needs ALLOW_SEED=true and a non-production NODE_ENV.');
    process.exit(1);
}

const pool = require('../db');

const file = path.join(__dirname, '..', 'db', 'seed.sql');

(async () => {
    if (!fs.existsSync(file)) {
        throw new Error(`Seed file not found: ${file}`);
    }
    const sql = fs.readFileSync(file, 'utf8');
    await pool.query(sql);
    console.log('Seed done. prof@smartqa.test / student@smartqa.test  (Password123)');
})()
    .catch((err) => {
        console.error('Seed failed:', err.message);
        if (err.where) {
            console.error('Where :', err.where);
            const m = /line (\d+)/.exec(err.where);
            if (m) {
                const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
                const doLine = lines.findIndex((l) => l.includes('DO $seed$')) + 1;
                const n = doLine + Number(m[1]) - 1;
                console.error('\nseed.sql, line ' + n + ' and the next ones:');
                lines.slice(n - 1, n + 3).forEach((l, i) => console.error('  ' + (n + i) + ': ' + l.slice(0, 170)));
            }
        }
        if (err.detail) console.error('Detail:', err.detail);
        if (err.hint) console.error('Hint  :', err.hint);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end().catch(() => {});
        if (process.exitCode) process.exit(process.exitCode);
    });
