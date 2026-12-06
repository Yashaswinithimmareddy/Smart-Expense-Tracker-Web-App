# Smart Expense Tracker Web App

A full-stack **Smart Expense Tracker** built with **React (Vite) + Tailwind CSS + Recharts**, **Node.js (Express) + Prisma + PostgreSQL**, **JWT Authentication**, **Zod Validation**, **Multi-Currency FX Conversion**, **CSV/OCR Import**, **Auto-Categorization**, **Recurring Cron Worker**, **PWA Support**, and **Docker Compose**.

Also includes a **zero-dependency Local Execution Runner** (`local-runner/`) powered by Node.js 22 built-in `node:sqlite` so you can run tests and execute the entire API end-to-end immediately without Docker or PostgreSQL.

---

## Repository Layout

```text
├── apps/
│   ├── api/            # Express + Prisma (PostgreSQL) + JWT + Zod + Multer + Cron Worker + Jest
│   └── web/            # React (Vite) + Tailwind CSS + Recharts + PWA + Vitest
├── packages/
│   └── ui/             # Shared React UI components (Card, KpiCard, Badge, Button)
├── local-runner/       # Zero-dependency Node.js 22 + node:sqlite runtime, tests, and E2E runner
├── data/               # Sample bank CSV statement, sample receipt, and local SQLite DB
├── outputs/            # Generated execution artifacts, reports, and verification logs
├── docker-compose.yml  # PostgreSQL 16 + API + Web multi-container stack
├── .env.example
└── package.json
```

---

## Features Implemented (Steps 1–10)

1. **Data Model (`apps/api/prisma/schema.prisma`)**: `User`, `Category` (`EXPENSE` / `INCOME`), `Transaction` (with `amountBase` FX conversion), `Budget` (`monthly` / `weekly`), `RecurringRule`, and `Notification`.
2. **Auth & Security (`apps/api/src/routes/auth.ts`, `apps/api/src/server.ts`)**: Email/password registration and login (`POST /auth/register`, `POST /auth/login`, `GET /auth/me`), bcrypt/scrypt hashing, 7-day JWTs, Helmet, CORS whitelist, rate limiting, and Zod validation.
3. **Transactions, Categories, Budgets & FX (`apps/api/src/routes/`, `apps/api/src/services/fx.ts`)**: Paginated & searchable transactions, multi-currency conversion (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `AED`, `SGD`, `CAD`, `AUD`), and live budget burn calculation.
4. **CSV Import & OCR Receipt Stub (`apps/api/src/routes/import.ts`)**: `POST /import/csv` parses bank statements with auto-categorization and FX conversion; `POST /import/ocr` returns extracted receipt line items and suggested category.
5. **Auto-Categorization (`apps/api/src/services/categorize.ts`)**: Keyword rules plus lightweight token-prior fallback stub wired into transaction creation and CSV import.
6. **Frontend & Shared UI (`apps/web/`, `packages/ui/`)**: Responsive Tailwind dashboard with Quick Add Transaction, Searchable Transactions, Budget Burn bars, CSV/OCR Import tab, Recurring Rules & Notifications tab, and Recharts cashflow/category/budget charts.
7. **Reports & Charts (`apps/api/src/routes/reports.ts`)**: `/reports/summary`, `/reports/categories`, `/reports/cashflow`, and `/reports/budget-burn`.
8. **Recurring Cron Worker & Alerts (`apps/api/src/worker.ts`)**: Daily `0 6 * * *` cron job (plus `POST /recurring/run-now`) that posts due recurring rules and creates notifications when budget burn reaches `>= 80%`.
9. **PWA, Tests & Docker (`apps/web/public/`, `apps/api/tests/`, `docker-compose.yml`)**: `manifest.webmanifest`, service worker `sw.js`, Jest + Supertest API tests, Vitest + RTL UI tests, and Dockerfiles.

---

## Quick Start

### Option A: Zero-Dependency Local Execution (Node.js 22+)

```bash
# Run unit & integration tests
npm run test:local

# Execute end-to-end workflow and regenerate outputs/
npm run run:local

# Start local API server on http://localhost:3001
npm run serve:local
```

### Option B: Full Docker Compose Stack (PostgreSQL + Express API + Vite Web)

```bash
cp .env.example .env
docker compose up --build
```

- Web UI: `http://localhost:5173`
- API Server: `http://localhost:3001`
- PostgreSQL: `localhost:5432`

---

## Verified Execution Outputs (`outputs/`)

- `outputs/e2e_verification_report.json` — `14/14` end-to-end assertions passed
- `outputs/csv_import_report.json` — 10 rows imported from `data/sample_statement.csv` with FX & auto-categorization
- `outputs/ocr_receipt_result.json` — OCR stub extraction (`189 INR`, `Food`)
- `outputs/recurring_worker_report.json` — 1 due recurring rule executed + 1 budget burn alert (`Food` at `89.4%`)
- `outputs/reports_summary.json` — Monthly summary (`Income: 108614.13 INR`, `Spend: 33695.5 INR`, `Net: 74918.63 INR`, `Savings Rate: 69%`)
- `outputs/api_responses.json` — Live HTTP response snapshots
- `outputs/execution_log.txt` — Timestamped execution log
