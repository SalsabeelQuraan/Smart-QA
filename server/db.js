/* Smart QA - server/db.js : shared PostgreSQL pool.
   Every route does:  const pool = require('../db');  pool.query(...)
   Extra helper:      await pool.tx(async (client) => { ... }) */
const { Pool, types } = require('pg');
const config = require('./config');

types.setTypeParser(1082, (v) => v);

const explicitHostSsl =
    process.env.DB_SSL === 'true' ? config.db.ssl || { rejectUnauthorized: false } : process.env.DB_SSL === 'false' ? false : false;

const poolConfig = process.env.DB_HOST
    ? {
          host: process.env.DB_HOST,
          port: Number(process.env.DB_PORT) || 5432,
          user: process.env.DB_USER,
          password: process.env.DB_PASSWORD,
          database: process.env.DB_NAME,
          ssl: explicitHostSsl,
      }
    : {
          connectionString: config.db.url,
          ssl: config.db.ssl,
      };

const pool = new Pool({
    ...poolConfig,
    options: '-c TimeZone=Asia/Amman',
    max: config.db.poolMax || 10,
    idleTimeoutMillis: config.db.idleTimeoutMillis || 30000,
    connectionTimeoutMillis: config.db.connectionTimeoutMillis || 5000,
    keepAlive: true,
});

pool.on('error', (err) => {
    const code = err && err.code ? ` (${err.code})` : '';
    console.error('[db] idle client error' + code + ':', err && err.message ? err.message : err);
});

pool.tx = async function (fn) {
    const client = await pool.connect();
    let released = false;
    const releaseOnce = () => {
        if (released) return;
        released = true;
        client.release();
    };
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        releaseOnce();
    }
};

module.exports = pool;
