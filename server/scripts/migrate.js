/* Smart QA - server/scripts/migrate.js
   Runs every migrations/NNN_*.sql file that has not run yet, in order.
   An advisory lock makes sure two servers never migrate at the same time. */
const fs = require('fs');
const path = require('path');
const pool = require('../db');

const LOCK_ID = 727001;

function compareMigrationNames(a, b) {
    const numA = parseInt((a.match(/^(\d+)/) || [])[1] || '0', 10);
    const numB = parseInt((b.match(/^(\d+)/) || [])[1] || '0', 10);
    if (numA !== numB) return numA - numB;
    return a.localeCompare(b);
}

async function runMigrations() {
    const client = await pool.connect();
    let locked = false;
    try {
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
        locked = true;

        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);

        const dir = path.join(__dirname, '..', 'migrations');
        const files = fs.existsSync(dir)
            ? fs
                  .readdirSync(dir)
                  .filter((f) => /^\d+.*\.sql$/.test(f))
                  .sort(compareMigrationNames)
            : [];

        const { rows } = await client.query('SELECT name FROM schema_migrations');
        const done = new Set(rows.map((r) => r.name));

        let count = 0;
        for (const f of files) {
            if (done.has(f)) continue;
            const sql = fs.readFileSync(path.join(dir, f), 'utf8');
            try {
                await client.query('BEGIN');
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK').catch(() => {});
                throw err;
            }
            console.log('applied ' + f);
            count++;
        }
        console.log(count ? 'Done.' : 'Database is up to date.');
    } finally {
        if (locked) {
            await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
        }
        client.release();
        await pool.end().catch(() => {});
    }
}

runMigrations().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
});
