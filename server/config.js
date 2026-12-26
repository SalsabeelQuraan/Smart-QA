/* Smart QA - server/config.js
   Single place for all server settings. Loads .env, applies defaults, validates.

   Env (.env):
     NODE_ENV=development | production
     PORT=3000
     DATABASE_URL=postgres://user:pass@localhost:5432/smartqa
     PGSSL=true                         (only for hosted databases that require SSL)
     PGSSL_CA=/path/to/ca.pem           (optional: CA certificate of your database host)
     PGSSL_REJECT_UNAUTHORIZED=false    (last resort only, see warning below)
     JWT_SECRET=<long random string>    (required in production)
     CORS_ORIGIN=http://localhost:5173  (optional)
*/
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const rootEnvPath = path.join(__dirname, '..', '.env');
const localEnvPath = path.join(__dirname, '.env');
require('dotenv').config({ path: fs.existsSync(rootEnvPath) ? rootEnvPath : localEnvPath });

const isTest = process.env.NODE_ENV === 'test';
const env = process.env.NODE_ENV || 'development';
const isProd = env === 'production';

function int(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isNaN(n) ? fallback : n;
}

function splitCsvDomains(raw) {
    return String(raw || '')
        .split(',')
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean);
}

function sslOptions() {
    const isCloudEnv = Boolean(process.env.DATABASE_URL) && process.env.NODE_ENV === 'production';
    const sslEnabled = process.env.PGSSL === 'true' || isCloudEnv;

    if (!sslEnabled) return undefined;

    const rejectUnauthorized =
        process.env.PGSSL_REJECT_UNAUTHORIZED === 'true'
            ? true
            : process.env.PGSSL_REJECT_UNAUTHORIZED === 'false'
              ? false
              : !process.env.PGSSL_CA
                ? false
                : true;

    const opts = { rejectUnauthorized };

    if (process.env.PGSSL_CA) {
        opts.ca = fs.readFileSync(process.env.PGSSL_CA, 'utf8');
    }

    return opts;
}

function deepFreeze(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    for (const key of Object.keys(obj)) {
        deepFreeze(obj[key]);
    }
    return Object.freeze(obj);
}

const highAliBand = int(process.env.ALI_BAND_HIGH, 75);

const config = {
    env,
    isProd,
    port: int(process.env.PORT, 3000),

    db: {
        url: process.env.DATABASE_URL,
        ssl: sslOptions(),
        poolMax: Math.max(1, int(process.env.PG_POOL_MAX, 10)),
        idleTimeoutMillis: Math.max(1000, int(process.env.PG_IDLE_TIMEOUT_MS, 30000)),
        connectionTimeoutMillis: Math.max(1000, int(process.env.PG_CONN_TIMEOUT_MS, 10000)),
    },

    jwt: {
        secret: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
        expiresIn: '1d',
        rememberExpiresIn: '30d',
    },

    grading: {
        passMark: int(process.env.PASS_MARK, 60),
        minGroup: Math.max(1, int(process.env.MIN_GROUP, 5)),
    },

    scoring: {
        hours: { assignment: 4, quiz: 1.5, exam: 8 },
        examRevisionShare: 0.4,
        workloadBase: 10,
        workloadPerHour: 7,
        workloadHoursThreshold: int(process.env.WORKLOAD_HOURS_THRESHOLD, 24),
        risk: {
            grade: 1.5,
            drop: 1.5,
            attendance: 0.5,
            attendanceTarget: 85,
            highThreshold: int(process.env.HIGH_RISK_THRESHOLD, 70),
        },
    },

    lecture: {
        weeks: 16,
        sessionsPerWeek: 2,
        slidesPerSession: { min: 15, max: 40 },
        wordsPerSession: 3000,
        missingBelow: 40,
        partialBelow: 80,
        overShare: 2,
        bloomLowMax: 0.6,
        bloomApplyMin: 0.15,
        examplesMin: 10,
        extraShare: 0.7,
        lateWeeks: 2,
        levels: {
            1: { maxWords: 70, minRead: 65 },
            2: { maxWords: 80, minRead: 60 },
            3: { maxWords: 95, minRead: 55 },
            4: { maxWords: 110, minRead: 50 },
        },
    },

    ali: {
        weights: { peak: 0.45, mean: 0.35, cluster: 0.2 },
        multiplierBase: 0.5,
        multiplierPerPoint: 0.25,
        defaultDifficulty: { assignment: 2.5, quiz: 2.5, exam: 3.5 },
        closeHours: 48,
        bands: { low: 35, moderate: 55, high: highAliBand },
        overloadThreshold: int(process.env.OVERLOAD_THRESHOLD, highAliBand),
    },

    prediction: { intercept: -1.6, level: 0.25, difficulty: 0.45, ali: 0.03, grade: 0.05, atRisk: 2.0, history: 0.03 },

    rateLimit: {
        windowMs: 15 * 60 * 1000,
        max: isTest ? 1000 : 30,
        forgotMax: isTest ? 1000 : 5,
        resetMax: isTest ? 1000 : 10,
        enrollMax: isTest ? 1000 : 10,
    },

    limits: {
        officeConcurrency: Math.max(1, int(process.env.OFFICE_LIMIT, 2)),
        aiConcurrency: Math.max(1, int(process.env.AI_LIMIT, 3)),
    },

    uploads: {
        dir: path.join(__dirname, 'uploads'),
        maxBytes: 20 * 1024 * 1024,
        allowedExt: ['.pdf', '.doc', '.docx', '.ppt', '.pptx'],
    },

    invite: {
        professorCode: process.env.PROFESSOR_INVITE_CODE || '',
        professorEmails: (process.env.PROFESSOR_EMAILS || '')
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean),
        professorDomains: splitCsvDomains(process.env.PROFESSOR_EMAIL_DOMAINS),
        emailDomains: splitCsvDomains(process.env.ALLOWED_EMAIL_DOMAIN),
    },

    appUrl: process.env.APP_URL || '',

    mail: {
        host: process.env.SMTP_HOST || '',
        port: int(process.env.SMTP_PORT, 587),
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
        from: process.env.MAIL_FROM || 'Smart QA <no-reply@smartqa.local>',
        dryRun: process.env.MAIL_DRY_RUN === 'true',
    },

    cspReportOnly: process.env.CSP_REPORT_ONLY === 'true',
    chromePath: process.env.CHROME_PATH || '',
    soffice: process.env.SOFFICE_PATH || 'soffice',
    ai: {
        key: process.env.ANTHROPIC_API_KEY || '',
        enabled: process.env.AI_REVIEW === 'true',
        dailyLimit: Math.max(1, int(process.env.AI_DAILY_LIMIT, 50)),
        model: process.env.AI_MODEL || 'claude-sonnet-5-5',
    },
    publicDir: path.join(__dirname, '..', 'public'),
};

const problems = [];
const warnings = [];

if (!config.db.url) problems.push('DATABASE_URL is not set.');
if (isProd && !process.env.JWT_SECRET) problems.push('JWT_SECRET must be set in production.');
if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) {
    (isProd ? problems : warnings).push('JWT_SECRET should be at least 32 characters.');
}
if (!isProd && !process.env.JWT_SECRET) {
    warnings.push('JWT_SECRET is not set. Using a random secret: everyone is logged out on each restart.');
}
if (config.db.ssl && config.db.ssl.rejectUnauthorized === false) {
    warnings.push('Database SSL certificate checking is OFF. Set PGSSL_CA instead of disabling it.');
}
if (isProd && !config.mail.host && !config.mail.dryRun) {
    warnings.push('SMTP_HOST is not set in production. Verification emails will not be sent and students will not be able to enroll.');
}
if (isProd && (!config.appUrl || /localhost|127\.0\.0\.1/i.test(config.appUrl))) {
    warnings.push('APP_URL is missing or points to localhost in production.');
}

if (problems.length && isProd) {
    throw new Error('Configuration error:\n - ' + problems.join('\n - '));
}
if (problems.length || warnings.length) {
    console.warn('[config] Warning:\n - ' + problems.concat(warnings).join('\n - '));
}

module.exports = deepFreeze(config);
