<div align="center">

# 🎓 Smart QA

### Academic Governance Platform

**Course quality you can measure. Workload students can manage.**

🔗 **Live demo:** [smart-qa-uinw.onrender.com](https://smart-qa-uinw.onrender.com/)

[![Tests](https://github.com/SalsabeelQuraan/Smart-QA/actions/workflows/test.yml/badge.svg)](https://github.com/SalsabeelQuraan/Smart-QA/actions/workflows/test.yml)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.12-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)
![Neon](https://img.shields.io/badge/Database-Neon-00E599?logo=postgresql&logoColor=white)
![Render](https://img.shields.io/badge/Deployed_on-Render-46E3B7?logo=render&logoColor=white)
![i18n](https://img.shields.io/badge/EN%20%7C%20AR-RTL%20Ready-orange)

[Features](#-features) • [Quick start](#-quick-start) • [Docker](#-run-with-docker) • [Deployment](#-deployment-render--neon) • [Configuration](#%EF%B8%8F-configuration) • [Testing](#-testing) • [Security](#-security)

</div>

---

## ✨ What is Smart QA?

Smart QA connects two sides of the same classroom:

| 👩‍🏫 Professors | 🎒 Students |
| --- | --- |
| Audit course quality: workload, learning outcomes, exams, lecture content and at-risk students. | Manage workload, deadlines, exams and grades in one place. |

It is **bilingual (English / Arabic with full RTL support)**, supports **light and dark themes**, and works with or without an AI key.

> ℹ️ The live demo runs on Render's free tier, so the first request after a period of inactivity can take up to a minute while the service wakes up.

<!--
📸 Add screenshots here (recommended!). Example:

<p align="center">
  <img src="docs/screenshots/professor-dashboard.png" width="48%" alt="Professor dashboard">
  <img src="docs/screenshots/student-dashboard.png" width="48%" alt="Student dashboard">
</p>
-->

---

## 🚀 Features

### 👩‍🏫 For professors

| | Feature | What you get |
| --- | --- | --- |
| 📊 | **Dashboard** | Quality score, 16-week workload heatmap, stress curve, CLO alignment audit, early QA alerts, Academic Load Index (ALI) and a rule-based estimated fail risk per course |
| 📚 | **Course management** | Join codes (rotate / disable), CLOs and syllabus topics, assessments with an **early-warning preview** and a suggested better date, grades (manual or CSV), attendance with summary, announcements, resources, community Q&A |
| 📄 | **Documents** | Upload syllabi, lectures, exams and assignments (PDF / DOC / DOCX / PPT / PPTX) for automated analysis |
| 🎞️ | **Lecture analysis** | Syllabus topic coverage, content load per week, slide density, readability, design checks (`.pptx`), Bloom balance, CLO alignment |
| 📝 | **Exam analysis** | CSV import (with optional grade sync), difficulty, discrimination, reliability (Cronbach's alpha), distractor analysis, Bloom balance, quality flags, plus an **exam draft pre-check** before the exam is sat |
| 🚨 | **Student risk** | Early-warning scores, interventions, email notifications, CSV export |
| 💡 | **Smart recommendations** | Rule-based engine with projected impact; apply, dismiss or undo actions |
| 📈 | **Reports** | Course Quality, CLO Alignment, Exam Analysis, Student Risk and ABET summary; export as PDF / XLSX / CSV, with scheduling |

### 🎒 For students

| | Feature | What you get |
| --- | --- | --- |
| 🏠 | **Dashboard** | Workload heatmap, performance trend, deadlines, grades, achievements |
| 📖 | **Courses** | Join with a code, weekly schedule, learning-outcome progress, announcements, custom grading components for standalone courses |
| 🗓️ | **Study planner** | Week view, task list, auto-plan, focus timer (25/5) |
| 🎯 | **Exams and grades** | Countdown and readiness, conflict warnings, GPA trend, What-If calculator, `.ics` and CSV export |
| 🏆 | **Community and achievements** | Resources, badges, XP levels, study streaks, opt-in leaderboard |

### 🧰 Platform

- 🌍 **English / Arabic UI** with RTL layout. Strings come from `public/i18n/en.json` and `ar.json`; anything missing is translated at run time (optional AI translation, cached in the database).
- 🔐 **Secure by default:** JWT in an `httpOnly` cookie, token revocation, CSRF protection (same-origin check), rate limiting, strict Content-Security-Policy.
- ✉️ **Email:** verification, password reset, deadline reminders, early-warning alerts and a weekly digest (each controlled by user notification settings).
- 🤖 **Optional AI helpers (Claude)** for document review, topic extraction and translation. Everything also works **without an API key** (rule-based fallback).

---

## 🧱 Tech stack

| Layer | Technology |
| --- | --- |
| 🎨 Frontend | Plain HTML + vanilla JavaScript, Tailwind CSS 3 (built file) |
| ⚙️ Backend | Node.js ≥ 22.12, Express 4 |
| 🗄️ Database | PostgreSQL 16 (`pg`), hosted on **Neon** in production |
| 🐳 Containers | **Docker** |
| ☁️ Hosting | **Render** (web service) |
| 🔑 Auth | `jsonwebtoken`, `bcryptjs`, `httpOnly` cookie |
| 📎 Files | `multer`, `mammoth`, `pdf-parse`, `jszip` |
| 📑 Reports | `pdfkit`, `exceljs`, optional `puppeteer` (Arabic PDFs) |
| 📬 Email | `nodemailer` (SMTP or dry-run mode) |
| 🧪 Tests | `node:test` (unit, frontend and API tests) |
| 🔁 CI | GitHub Actions |

### 🗺️ How it fits together

```mermaid
flowchart LR
    B["🌐 Browser<br/>HTML + vanilla JS"] -->|REST + httpOnly cookie| E["⚙️ Express API<br/>(Docker on Render)"]
    E --> P[("🗄️ PostgreSQL<br/>Neon")]
    E -.optional.-> A["🤖 Claude API"]
    E -.optional.-> M["✉️ SMTP"]
```

---

## ⚡ Quick start

> **Prerequisites:** Node.js **22.12+** and PostgreSQL 14+ (16 recommended). Optional: LibreOffice (old `.doc` / `.ppt` files) and Chrome/Chromium (Arabic PDF reports).
> No local Postgres? Use [Docker](#-run-with-docker) or a free [Neon](https://neon.tech) database.

```bash
# 1. Clone and install
git clone https://github.com/SalsabeelQuraan/Smart-QA.git
cd Smart-QA/server
npm install

# 2. Create the database (skip if you use Docker or Neon)
createdb smartqa

# 3. Configure the environment
cp .env.example .env
# edit server/.env and set at least DATABASE_URL and JWT_SECRET

# 4. Build the CSS
npm run build:css

# 5. Run migrations and seed demo data
npm run migrate
npm run seed        # needs ALLOW_SEED=true in .env

# 6. Start the server
npm start           # or: npm run dev (auto-restart)
```

Open **<http://localhost:3000>** 🎉

Need a `JWT_SECRET`? Generate one:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 🔑 Demo accounts (after `npm run seed`)

| Role | Email | Password |
| --- | --- | --- |
| 👩‍🏫 Professor | `prof@smartqa.test` | `Password123` |
| 🎒 Student | `student@smartqa.test` | `Password123` |

> ⚠️ The seed file uses known passwords. **Never run it on a production database.** The script refuses to run when `NODE_ENV=production` or when `ALLOW_SEED` is not `true`.

> 💡 **Tip:** on `localhost`, add `?demo=1` to a page URL to enable the built-in sample-data mode when the API is unreachable.

---

## 🐳 Run with Docker

Docker lets you run the app (and optionally a local PostgreSQL) without installing Node or Postgres.

```bash
# Build the image
docker build -t smart-qa .

# Run it against a database (Neon or any PostgreSQL)
docker run --rm -p 3000:3000 --env-file server/.env smart-qa
```

If the repo includes a `docker-compose.yml`, the quickest way to start everything is:

```bash
docker compose up --build
```

Then, in another terminal, apply the schema and demo data inside the container:

```bash
docker compose exec app npm run migrate
docker compose exec app npm run seed      # development only, needs ALLOW_SEED=true
```

Notes:

- Inside Docker, `DATABASE_URL` must point to the database **host reachable from the container** (the compose service name, for example `postgres`, not `localhost`).
- `npm start` runs pending migrations automatically, so a fresh deployment creates its schema on first boot.
- Uploaded files are stored in `server/uploads`. Mount it as a volume if you need them to survive container restarts.

---

## ☁️ Deployment (Render + Neon)

The production setup is: **Render** runs the app container, **Neon** hosts PostgreSQL.

### 1. Database on Neon

1. Create a project and database at [neon.tech](https://neon.tech).
2. Copy the connection string (it looks like `postgres://user:pass@ep-xxxx.neon.tech/smartqa?sslmode=require`).
3. Neon requires SSL, so set `PGSSL=true` together with the connection string. For strict certificate checking, also set `PGSSL_CA`.

### 2. Web service on Render

1. Create a new **Web Service** from this GitHub repo. Choose the **Docker** runtime (Render builds the `Dockerfile`), or the Node runtime with the commands below.
2. If you use the Node runtime:
   - **Build command:** `cd server && npm ci && npm run build:css`
   - **Start command:** `cd server && npm start`
3. Add the environment variables:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | Your Neon connection string |
   | `PGSSL` | `true` |
   | `JWT_SECRET` | A random string of 32+ characters |
   | `PROFESSOR_INVITE_CODE` | The code professors use to register |
   | `APP_URL` | `https://smart-qa-uinw.onrender.com` |
   | `TRUST_PROXY` | `1` (Render sits behind a proxy) |
   | `TZ` | `Asia/Amman` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Your SMTP provider |

4. Set the health check path to `/api/health` (it also verifies the database connection).
5. Deploy. Migrations run automatically on start.

> ⚠️ Without SMTP in production, verification emails are not sent and students will not be able to join courses (enrolment requires a verified email).
> ⚠️ Render's filesystem is ephemeral: files uploaded by professors are lost on redeploy unless you attach a persistent disk.

---

## ⚙️ Configuration

All variables live in `server/.env` (copy from `server/.env.example`). On Render, set them in the service's **Environment** tab.

<details>
<summary><b>📋 Click to see all environment variables</b></summary>

<br>

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | no | `development` (default), `production` or `test` |
| `PORT` | no | HTTP port (default `3000`) |
| `DATABASE_URL` | **yes** | `postgres://user:pass@host:5432/smartqa` (Neon string in production) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | no | Alternative to `DATABASE_URL` (used when `DB_HOST` is set; SSL is off) |
| `PGSSL` | no | `true` for hosted databases that require SSL (Neon) |
| `PGSSL_CA` | no | Path to the CA certificate of your database host |
| `PGSSL_REJECT_UNAUTHORIZED` | no | `false` disables certificate checks (last resort) |
| `JWT_SECRET` | prod | Random string, at least 32 characters |
| `PROFESSOR_INVITE_CODE` | prod | Code a professor must enter to register |
| `PROFESSOR_EMAILS` | no | Comma-separated list of emails allowed to register as professors / request the invite code |
| `PROFESSOR_EMAIL_DOMAINS` | no | Comma-separated professor email domains |
| `ALLOWED_EMAIL_DOMAIN` | no | Restrict registration to one domain, e.g. `university.edu` |
| `APP_URL` | prod | Public URL, used in verification / reset links and report emails |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | no | SMTP settings for real email |
| `MAIL_DRY_RUN` | no | `true` prints emails to the console instead of sending |
| `ANTHROPIC_API_KEY` | no | Enables AI helpers and AI translation |
| `AI_REVIEW` | no | `true` to turn the AI helpers on |
| `AI_DAILY_LIMIT` | no | AI calls per user per day (default `50`) |
| `AI_MODEL` | no | Model name used for the AI helpers |
| `PASS_MARK` | no | Passing grade in percent (default `60`) |
| `MIN_GROUP` | no | Minimum number of students before class averages are shown (default `5`) |
| `HIGH_RISK_THRESHOLD` | no | Risk score treated as "high risk" (default `70`) |
| `WORKLOAD_HOURS_THRESHOLD` | no | Weekly hours treated as heavy workload (default `24`) |
| `OVERLOAD_THRESHOLD`, `ALI_BAND_HIGH` | no | Workload index thresholds (default `75`) |
| `CHROME_PATH` | no | Chrome/Chromium executable for Arabic PDF reports |
| `SOFFICE_PATH` | no | LibreOffice executable for `.doc` / `.ppt` conversion |
| `CSP_REPORT_ONLY` | no | `true` to run the CSP in report-only mode |
| `TRUST_PROXY` | no | Set when running behind a reverse proxy (Render, nginx) |
| `ALLOW_SEED` | dev | Must be `true` for `npm run seed` to run (never in production) |
| `TZ` | no | Time zone (default `Asia/Amman`) |

</details>

<details>
<summary><b>📦 npm scripts (run inside <code>server/</code>)</b></summary>

<br>

| Script | What it does |
| --- | --- |
| `npm start` | Runs pending migrations, then starts the server |
| `npm run dev` | Starts the server with `node --watch` |
| `npm run migrate` | Applies new SQL files from `migrations/` |
| `npm run seed` | Loads demo data (development only) |
| `npm run build:css` | Builds `public/css/tailwind.css` |
| `npm run watch:css` | Rebuilds the CSS on every change |
| `npm run format` | Formats code with Prettier |
| `npm test` | Runs all tests (the API tests need a running server) |
| `npm run test:unit` | Unit and frontend tests only (no server needed) |
| `npm run test:api` | API tests only (start the server first) |

</details>

<details>
<summary><b>📁 Project structure</b></summary>

<br>

```
.
├── .github/workflows/test.yml   # CI: syntax check, formatting, migrate, seed, tests
├── Dockerfile                   # Container image (used locally and on Render)
├── public/                      # Static frontend (served by Express)
│   ├── index.html, login.html, register.html, reset.html, settings.html
│   ├── professor/               # Professor pages
│   ├── student/                 # Student pages
│   ├── css/                     # app.css + built tailwind.css
│   ├── i18n/                    # en.json + ar.json (UI strings)
│   └── js/                      # api.js, common.js, layout.js, i18n-ar.js, modal.js, toast.js
│       └── pages/               # One script per page
└── server/
    ├── app.js                   # Express app, scheduler, reminders, cleanup
    ├── config.js                # All settings (reads .env)
    ├── db.js                    # PostgreSQL pool + tx() helper
    ├── db/seed.sql              # Demo data (development only)
    ├── migrations/              # NNN_*.sql, applied in order
    ├── middleware/auth.js       # Auth, roles, CSRF, audit log
    ├── routes/                  # auth, professor (split into courses/documents/reports/risk), student, i18n
    ├── services/                # analysis, recommender, mailer, AI helpers, ...
    ├── scripts/                 # migrate.js, seed.js
    └── test/                    # unit, frontend and api tests
```

</details>

---

## 🧪 Testing

```bash
# Terminal 1
npm start

# Terminal 2
npm test
```

- **Unit tests:** scoring, exam import, lecture analysis, recommendation helpers and middleware.
- **Frontend tests:** run `api.js` and `common.js` in a fake browser and statically check every HTML page (script order, ids, translations, sidebar links).
- **API tests:** exercise auth, access control, the full course life cycle and the planner against the seeded database.

🔁 The GitHub Actions workflow (`.github/workflows/test.yml`) runs on every push and pull request to `main` / `develop` (Node 22.12.0, PostgreSQL 16 service). It runs a syntax check, a Prettier formatting check, migrations and seed, starts the server and runs the whole test suite. Redundant runs on the same branch are cancelled automatically.

---

## 🔒 Security

- 🍪 Sessions use an `httpOnly`, `sameSite=lax` cookie (`secure` in production); tokens can be revoked on logout and are invalidated after a password change.
- 🛡️ State-changing API calls from another origin are rejected (CSRF protection).
- 🧱 Strict Content-Security-Policy via Helmet; all dynamic HTML is escaped.
- ⏱️ Rate limits on login (per IP and per email), registration, password reset and course enrolment.
- 🔑 Password policy: 10+ characters with letters and numbers (bcrypt, max 72 bytes).
- 📤 Uploads are limited to 20 MB, restricted by extension and checked by file signature; documents are parsed in a sandboxed child process with a memory cap and timeout.
- 📊 CSV exports neutralise spreadsheet formula injection.
- 🚫 **Never commit `.env`** or your Neon connection string. Set a strong `JWT_SECRET` and `PROFESSOR_INVITE_CODE` in production.

---

## 🚢 Deployment checklist

- [ ] Neon database created, `DATABASE_URL` copied, `PGSSL=true`
- [ ] Set `NODE_ENV=production`, `JWT_SECRET`, `PROFESSOR_INVITE_CODE`, `APP_URL`, `TRUST_PROXY` and SMTP settings on Render
- [ ] Docker image builds (`docker build -t smart-qa .`) or build command is `npm ci && npm run build:css`
- [ ] Health check path set to `/api/health`
- [ ] Deployed over HTTPS (Render provides it)
- [ ] **Did not** run `npm run seed` against production

---

## 🤝 Contributing

1. Create a branch from `develop`.
2. Run `npm run format` and `npm test` before pushing.
3. Open a pull request; CI must pass.

## 📜 License

Add a license of your choice (for example MIT) in a `LICENSE` file.
