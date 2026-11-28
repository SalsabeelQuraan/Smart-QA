<div align="center">

# 🎓 Smart QA

### Academic Governance Platform

**Course quality you can measure. Workload students can manage.**

[![test](https://github.com/SalsabeelQuraan/Smart-QA/actions/workflows/test.yml/badge.svg)](https://github.com/SalsabeelQuraan/Smart-QA/actions/workflows/test.yml)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.12-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white)
![i18n](https://img.shields.io/badge/EN%20%7C%20AR-RTL%20ready-orange)

[Features](#-features) • [Quick start](#-quick-start) • [Tech stack](#-tech-stack) • [Configuration](#%EF%B8%8F-configuration) • [Testing](#-testing) • [Security](#-security) • [Deployment](#-deployment-checklist)

</div>

---

## ✨ What is Smart QA?

Smart QA connects two sides of the same classroom:

| 👩‍🏫 Professors | 🎒 Students |
| --- | --- |
| Audit course quality: workload, learning outcomes, exams, lecture content and at-risk students. | Manage workload, deadlines, exams and grades in one place. |

It is **bilingual (English / Arabic with full RTL support)**, supports **light and dark themes**, and works with or without an AI key.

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
| 📊 | **Dashboard** | Quality score, 16-week workload heatmap, stress curve, CLO alignment audit, early QA alerts |
| 📚 | **Course management** | Join codes, CLOs and syllabus topics, assessments (with an early-warning preview), grades (manual or CSV), attendance, announcements, resources, community Q&A |
| 📄 | **Documents** | Upload syllabi, lectures, exams and assignments (PDF / DOC / DOCX / PPT / PPTX) for automated analysis |
| 🎞️ | **Lecture analysis** | Syllabus topic coverage, content load per week, slide density, readability, Bloom balance, CLO alignment |
| 📝 | **Exam analysis** | CSV import, difficulty, discrimination, reliability (Cronbach's alpha), distractor analysis, Bloom balance, quality flags |
| 🚨 | **Student risk** | Early-warning scores, interventions, email notifications, CSV export |
| 💡 | **Smart recommendations** | Rule-based engine with projected impact; apply, dismiss or undo actions |
| 📈 | **Reports** | Course Quality, CLO Alignment, Exam Analysis, Student Risk and ABET summary; export as PDF / XLSX / CSV, with scheduling |

### 🎒 For students

| | Feature | What you get |
| --- | --- | --- |
| 🏠 | **Dashboard** | Workload heatmap, performance trend, deadlines, grades, achievements |
| 📖 | **Courses** | Join with a code, weekly schedule, learning-outcome progress, announcements |
| 🗓️ | **Study planner** | Week view, task list, auto-plan, focus timer (25/5) |
| 🎯 | **Exams and grades** | Countdown and readiness, conflict warnings, GPA trend, What-If calculator, `.ics` and CSV export |
| 🏆 | **Community and achievements** | Resources, badges, XP levels, study streaks, opt-in leaderboard |

### 🧰 Platform

- 🌍 **English / Arabic UI** with RTL layout. Arabic strings are translated at run time (dictionary + optional AI translation with a database cache).
- 🔐 **Secure by default:** JWT in an `httpOnly` cookie, token revocation, CSRF protection (same-origin check), rate limiting, strict Content-Security-Policy.
- ✉️ **Email:** verification, password reset and deadline reminders.
- 🤖 **Optional AI helpers (Claude)** for document review and topic extraction. Everything also works **without an API key** (rule-based fallback).

---

## 🧱 Tech stack

| Layer | Technology |
| --- | --- |
| 🎨 Frontend | Plain HTML + vanilla JavaScript, Tailwind CSS 3 (built file) |
| ⚙️ Backend | Node.js ≥ 22.12, Express 4 |
| 🗄️ Database | PostgreSQL 16 (`pg`) |
| 🔑 Auth | `jsonwebtoken`, `bcryptjs`, `httpOnly` cookie |
| 📎 Files | `multer`, `mammoth`, `pdf-parse`, `jszip` |
| 📑 Reports | `pdfkit`, `exceljs`, optional `puppeteer` (Arabic PDFs) |
| 📬 Email | `nodemailer` (SMTP or dry-run mode) |
| 🧪 Tests | `node:test` (unit, frontend and API tests) |
| 🔁 CI | GitHub Actions |

### 🗺️ How it fits together

```mermaid
flowchart LR
    B["🌐 Browser<br/>HTML + vanilla JS"] -->|REST + httpOnly cookie| E["⚙️ Express API<br/>routes · services"]
    E --> P[("🗄️ PostgreSQL")]
    E -.optional.-> A["🤖 Claude API"]
    E -.optional.-> M["✉️ SMTP"]
```

---

## ⚡ Quick start

> **Prerequisites:** Node.js **22.12+** and PostgreSQL 14+ (16 recommended).
> Optional: LibreOffice (old `.doc` / `.ppt` files) and Chrome/Chromium (Arabic PDF reports).

```bash
# 1. Clone and install
git clone https://github.com/<your-username>/smart-qa.git
cd smart-qa/server
npm install

# 2. Create the database
createdb smartqa
# or: psql -U postgres -c "CREATE DATABASE smartqa;"

# 3. Configure the environment
cp .env.example .env
# edit server/.env and set at least DATABASE_URL and JWT_SECRET

# 4. Build the CSS
npm run build:css

# 5. Run migrations and seed demo data
npm run migrate
npm run seed

# 6. Start the server
npm start        # or: npm run dev (auto-restart)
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

> ⚠️ The seed file uses known passwords. **Never run it on a production database** (the script refuses when `NODE_ENV=production`).

> 💡 **Tip:** on `localhost`, add `?demo=1` to a page URL to enable the built-in sample-data mode when the API is unreachable.

---

## ⚙️ Configuration

All variables live in `server/.env` (copy from `server/.env.example`).

<details>
<summary><b>📋 Click to see all environment variables</b></summary>

<br>

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | no | `development` (default) or `production` |
| `PORT` | no | HTTP port (default `3000`) |
| `DATABASE_URL` | **yes** | `postgres://user:pass@host:5432/smartqa` |
| `PGSSL` | no | `true` for hosted databases that require SSL |
| `PGSSL_CA` | no | Path to the CA certificate of your database host |
| `PGSSL_REJECT_UNAUTHORIZED` | no | `false` disables certificate checks (last resort) |
| `JWT_SECRET` | prod | Random string, at least 32 characters |
| `PROFESSOR_INVITE_CODE` | prod | Code a professor must enter to register |
| `ALLOWED_EMAIL_DOMAIN` | no | Restrict registration to one domain, e.g. `university.edu` |
| `APP_URL` | prod | Public URL, used in verification / reset links |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | no | SMTP settings for real email |
| `MAIL_DRY_RUN` | no | `true` prints emails to the console instead of sending |
| `ANTHROPIC_API_KEY` | no | Enables AI helpers and AI translation |
| `AI_REVIEW` | no | `true` to turn the AI helpers on |
| `AI_DAILY_LIMIT` | no | AI calls per user per day (default `50`) |
| `AI_MODEL` | no | Model name used for the AI helpers |
| `PASS_MARK` | no | Passing grade in percent (default `60`) |
| `CHROME_PATH` | no | Chrome/Chromium executable for Arabic PDF reports |
| `SOFFICE_PATH` | no | LibreOffice executable for `.doc` / `.ppt` conversion |
| `CSP_REPORT_ONLY` | no | `true` to run the CSP in report-only mode |
| `TRUST_PROXY` | no | Set when running behind a reverse proxy |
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

🔁 The GitHub Actions workflow (`.github/workflows/test.yml`) runs on every push and pull request to `main` / `develop`: it starts PostgreSQL 16, runs migrations and seed, starts the server and runs the whole test suite.

---

## 🔒 Security

- 🍪 Sessions use an `httpOnly`, `sameSite=lax` cookie (`secure` in production); tokens can be revoked on logout.
- 🛡️ State-changing API calls from another origin are rejected (CSRF protection).
- 🧱 Strict Content-Security-Policy via Helmet; all dynamic HTML is escaped.
- ⏱️ Rate limits on login, registration, password reset and course enrolment.
- 📤 Uploads are limited to 20 MB, restricted by extension and checked by file signature.
- 📊 CSV exports neutralise spreadsheet formula injection.
- 🚫 **Never commit `.env`.** Set a strong `JWT_SECRET` and `PROFESSOR_INVITE_CODE` in production.

---

## 🚢 Deployment checklist

- [ ] Set `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `PROFESSOR_INVITE_CODE`, `APP_URL` and SMTP settings
- [ ] Run `npm ci && npm run build:css`
- [ ] Start with `npm start` (migrations run automatically)
- [ ] Put the app behind HTTPS and set `TRUST_PROXY` when using a reverse proxy
- [ ] **Do not** run `npm run seed`

---

## 🤝 Contributing

1. Create a branch from `develop`.
2. Run `npm run format` and `npm test` before pushing.
3. Open a pull request; CI must pass.

## 📜 License

Add a license of your choice (for example MIT) in a `LICENSE` file.

---

<div align="center">

Built with ❤️ in Amman, Jordan

</div>
