/* Smart QA - server/db.js : shared PostgreSQL pool.
   Every route does:  const pool = require('../db');  pool.query(...)
   Extra helper:      await pool.tx(async (client) => { ... }) */
const { Pool } = require('pg');
const config = require('./config');
const { types } = require('pg');

types.setTypeParser(1082, (v) => v);

const pool = new Pool({
    connectionString: config.db.url,
    ssl: config.db.ssl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    keepAlive: true,
});

pool.on('connect', (client) => {
    client.query("SET TIME ZONE 'Asia/Amman'").catch((err) => {
        console.error('[db] failed to set time zone:', err.message);
    });
});

pool.on('error', (err) => console.error('[db] idle client error:', err.message));

pool.tx = async function (fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
};

module.exports = pool;
