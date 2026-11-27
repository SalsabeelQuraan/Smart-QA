# Smart QA — Academic Governance Platform

[![test](https://github.com/SalsabeelQuraan/Smart-QA/actions/workflows/test.yml/badge.svg)](https://github.com/SalsabeelQuraan/Smart-QA/actions/workflows/test.yml)

Smart QA helps **professors** audit course quality (workload, learning outcomes, exams, lecture content, at-risk students) and helps **students** manage their workload, deadlines, exams and grades. It is bilingual (English / Arabic with full RTL support) and supports light and dark themes.

> Course quality you can measure. Workload students can manage.

---

## Features

### For professors
- **Dashboard** – quality score, 16-week workload heatmap, stress curve, CLO alignment audit and early QA alerts.
- **Course management** – create courses with join codes, set CLOs and syllabus topics, add assessments (with an early-warning preview before saving), enter grades (manual or CSV), record attendance, send announcements, share resources and answer community questions.
- **Documents** – upload syllabi, lectures, exams and assignments (PDF / DOC / DOCX / PPT / PPTX) for automated analysis.
- **Lecture analysis** – syllabus topic coverage, content load per week, slide density, readability, Bloom balance and CLO alignment.
- **Exam analysis** – import results from CSV and get difficulty, discrimination, reliability (Cronbach's alpha), distractor analysis, Bloom balance and quality flags.
- **Student risk** – early-warning scores, interventions, email notifications and CSV export.
- **Smart recommendations** – rule-based engine with projected impact; apply, dismiss or undo actions.
- **Reports** – Course Quality, CLO Alignment, Exam Analysis, Student Risk and ABET summary; export as PDF / XLSX / CSV, with scheduling.

### For students
- **Dashboard** – workload heatmap, performance trend, deadlines, grades and achievements.
- **Courses** – join with a code, weekly schedule, learning-outcome progress and announcements.
- **Study planner** – week view, task list, auto-plan, focus timer (25/5).
- **Exams and grades** – countdown and readiness, conflict warnings, GPA trend, What-If calculator, `.ics` and CSV export.
- **Resources, community and achievements** – badges, XP levels, study streaks and an opt-in leaderboard.

### Platform
- English / Arabic UI with RTL layout; Arabic strings are translated at run time (dictionary + optional AI translation with a database cache).
- JWT session in an `httpOnly` cookie, token revocation, CSRF protection (same-origin check), rate limiting, strict Content-Security-Policy.
- Email verification, password reset and deadline reminders.
- Optional AI helpers (Claude) for document review and topic extraction; everything also works **without** an API key (rule-based fallback).

---

## Tech stack

| Layer     | Technology                                                                 |
| --------- | -------------------------------------------------------------------------- |
| Frontend  | Plain HTML + vanilla JavaScript, Tailwind CSS 3 (built file)               |
| Backend   | Node.js ≥ 22.12, Express 4                                                 |
| Database  | PostgreSQL 16 (`pg`)                                                       |
| Auth      | `jsonwebtoken`, `bcryptjs`, `httpOnly` cookie                              |
| Files     | `multer`, `mammoth`, `pdf-parse`, `jszip`                                  |
| Reports   | `pdfkit`, `exceljs`, optional `puppeteer` (Arabic PDFs)                    |
| Email     | `nodemailer` (SMTP or dry-run mode)                                        |
| Tests     | `node:test` (unit, frontend and API tests)                                 |
| CI        | GitHub Actions                                                             |

---

## Project structure

```
.
├── .github/workflows/test.yml   # CI: syntax check, formatting, migrate, seed, tests
├── public/                      # Static frontend (served by Express)
│   ├── index.html, login.html, register.html, reset.html, settings.html
│   ├── professor/               # Professor pages
│   ├── student/                 # Student pages
│   ├── css/                     # app.css + built tailwind.css
│   └── js/                      # api.js, common.js, layout.js, i18n-ar.js, modal.js, toast.js
│       └── pages/               # One script per page
└── server/
    ├── app.js                   # Express app, scheduler, reminders, cleanup
    ├── config.js                # All settings (reads .env)
    ├── db.js                    # PostgreSQL pool + tx() helper
    ├── db/seed.sql              # Demo data (development only)
    ├── migrations/              # NNN_*.sql, applied in order
    ├── middleware/auth.js       # Auth, roles, CSRF, audit log
    ├── routes/                  # auth, professor, student, i18n
    ├── services/                # analysis, recommender, mailer, AI helpers, ...
    ├── scripts/                 # migrate.js, seed.js
    └── test/                    # unit, frontend and api tests
```

---

## Getting started

### Prerequisites
- Node.js **22.12** or newer
- PostgreSQL 14+ (16 recommended)
- Optional: LibreOffice (to read old `.doc` / `.ppt` files) and Chrome/Chromium (Arabic PDF reports)

### 1. Clone and install

```bash
git clone https://github.com/<your-username>/smart-qa.git
cd smart-qa/server
npm install
```

### 2. Create the database

```bash
createdb smartqa
# or: psql -U postgres -c "CREATE DATABASE smartqa;"
```

### 3. Configure the environment

```bash
cp .env.example .env
```

Edit `server/.env` and set at least `DATABASE_URL` and `JWT_SECRET` (see [Environment variables](#environment-variables)). Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 4. Build the CSS

```bash
npm run build:css
```

### 5. Run migrations and seed demo data

```bash
npm run migrate
npm run seed
```

### 6. Start the server

```bash
npm start        # or: npm run dev (auto-restart)
```

Open <http://localhost:3000>.

### Demo accounts (after `npm run seed`)

| Role      | Email                  | Password      |
| --------- | ---------------------- | ------------- |
| Professor | `prof@smartqa.test`    | `Password123` |
| Student   | `student@smartqa.test` | `Password123` |

> ⚠️ The seed file uses known passwords. **Never run it on a production database** (the script refuses when `NODE_ENV=production`).

Tip: on `localhost`, add `?demo=1` to a page URL to enable the built-in sample-data mode when the API is unreachable.

---

## Environment variables

All variables live in `server/.env` (copy from `server/.env.example`).

| Variable                | Required | Description                                                                |
| ----------------------- | -------- | -------------------------------------------------------------------------- |
| `NODE_ENV`              | no       | `development` (default) or `production`                                    |
| `PORT`                  | no       | HTTP port (default `3000`)                                                 |
| `DATABASE_URL`          | **yes**  | `postgres://user:pass@host:5432/smartqa`                                   |
| `PGSSL`                 | no       | `true` for hosted databases that require SSL                               |
| `PGSSL_CA`              | no       | Path to the CA certificate of your database host                           |
| `PGSSL_REJECT_UNAUTHORIZED` | no   | `false` disables certificate checks (last resort)                          |
| `JWT_SECRET`            | prod     | Random string, at least 32 characters                                      |
| `PROFESSOR_INVITE_CODE` | prod     | Code a professor must enter to register                                    |
| `ALLOWED_EMAIL_DOMAIN`  | no       | Restrict registration to one domain, e.g. `university.edu`                 |
| `APP_URL`               | prod     | Public URL, used in verification / reset links                             |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | no | SMTP settings for real email |
| `MAIL_DRY_RUN`          | no       | `true` prints emails to the console instead of sending                     |
| `ANTHROPIC_API_KEY`     | no       | Enables AI helpers and AI translation                                      |
| `AI_REVIEW`             | no       | `true` to turn the AI helpers on                                           |
| `AI_DAILY_LIMIT`        | no       | AI calls per user per day (default `50`)                                   |
| `AI_MODEL`              | no       | Model name used for the AI helpers                                         |
| `PASS_MARK`             | no       | Passing grade in percent (default `60`)                                    |
| `CHROME_PATH`           | no       | Chrome/Chromium executable for Arabic PDF reports                          |
| `SOFFICE_PATH`          | no       | LibreOffice executable for `.doc` / `.ppt` conversion                      |
| `CSP_REPORT_ONLY`       | no       | `true` to run the CSP in report-only mode                                  |
| `TRUST_PROXY`           | no       | Set when running behind a reverse proxy                                    |
| `TZ`                    | no       | Time zone (default `Asia/Amman`)                                           |

---

## npm scripts (run inside `server/`)

| Script                | What it does                                              |
| --------------------- | --------------------------------------------------------- |
| `npm start`           | Runs pending migrations, then starts the server           |
| `npm run dev`         | Starts the server with `node --watch`                     |
| `npm run migrate`     | Applies new SQL files from `migrations/`                  |
| `npm run seed`        | Loads demo data (development only)                        |
| `npm run build:css`   | Builds `public/css/tailwind.css`                          |
| `npm run watch:css`   | Rebuilds the CSS on every change                          |
| `npm run format`      | Formats code with Prettier                                |
| `npm test`            | Runs all tests (the API tests need a running server)      |
| `npm run test:unit`   | Unit and frontend tests only (no server needed)           |
| `npm run test:api`    | API tests only (start the server first)                   |

---

## Testing

```bash
# Terminal 1
npm start

# Terminal 2
npm test
```

- **Unit tests** cover scoring, exam import, lecture analysis, recommendations helpers and middleware.
- **Frontend tests** run `api.js` and `common.js` in a fake browser and statically check every HTML page (script order, ids, translations, sidebar links).
- **API tests** exercise auth, access control, the full course life cycle and the planner against the seeded database.

The GitHub Actions workflow (`.github/workflows/test.yml`) runs on every push and pull request to `main` / `develop`: it starts PostgreSQL 16, runs migrations and seed, starts the server and runs the whole test suite.

---

## Security notes

- Sessions use an `httpOnly`, `sameSite=lax` cookie (`secure` in production); tokens can be revoked on logout.
- State-changing API calls from another origin are rejected (CSRF protection).
- Strict Content-Security-Policy via Helmet; all dynamic HTML is escaped.
- Rate limits on login, registration, password reset and course enrolment.
- Uploads are limited to 20 MB, restricted by extension and checked by file signature.
- CSV exports neutralise spreadsheet formula injection.
- **Never commit `.env`.** Set a strong `JWT_SECRET` and `PROFESSOR_INVITE_CODE` in production.

---

## Deployment checklist

1. Set `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `PROFESSOR_INVITE_CODE`, `APP_URL` and SMTP settings.
2. Run `npm ci && npm run build:css`.
3. Start with `npm start` (migrations run automatically).
4. Put the app behind HTTPS and set `TRUST_PROXY` when using a reverse proxy.
5. **Do not** run `npm run seed`.

---

## Contributing

1. Create a branch from `develop`.
2. Run `npm run format` and `npm test` before pushing.
3. Open a pull request; CI must pass.

## License

Add a license of your choice (for example MIT) in a `LICENSE` file.
