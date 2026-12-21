# Contractor HR

## Local contractor dashboard

The dashboard uses PostgreSQL. Import the supplied workbook to create its separate company workspace.

Run in PowerShell

```powershell
npm install
npm run db:generate
npm run db:deploy
npm run workbook:import
npm run typecheck
npm test
npm run dev
```

Open http://127.0.0.1:5173 in your browser. Press Ctrl+C to stop the app.
Set `EXCEL_PATH` and `EXCEL_MONTH` in `.env` before importing. The existing local configuration points to the supplied October workbook. Re-running the import leaves the existing archive unchanged.

The dashboard includes overview charts, workers, daily attendance, payment recording, budget editing, Excel export and a Workbook tab. The Workbook tab pages through every archived source row and column and can display saved formulas. The normal working day is 8 hours.

Imported payroll results are saved Excel values. Missing results remain unknown. Attendance edits do not recalculate those snapshots. Payment lookups from the workbook are unconfirmed and are not imported as payments. New hourly workers use base-pay estimates. Overtime, rest-day pay, PF, ESI, deductions and final payroll remain unfinished. This local workspace has no login or role-specific access.

The older workbook reader and mapping files remain available for future import work. The dashboard does not import the reference workbook.

## Database setup

Stage 2 establishes the project folders and PostgreSQL data model. The web application and login are not implemented yet.

## Files

- `prisma/schema.prisma` defines the data model.
- `prisma/migrations/20261221000000_init/migration.sql` creates the tables and relationships.
- `config/attendance-mapping.json` describes the reference Excel layout.
- `config/punjab-excel-draft.json` records selected Excel rules for review.
- `backend/src/` will hold the Express and TypeScript backend.
- `frontend/src/` will hold the React and Vite frontend.
- `tests/stage2.test.mjs` checks the draft configuration and schema conventions.

## Run on Windows

Install Node.js and PostgreSQL first. Create an empty PostgreSQL database named `contractor_hr` using pgAdmin or your PostgreSQL tools.

Open PowerShell in this folder and run

```powershell
npm install
Copy-Item .env.example .env
```

Open `.env` in your editor. Replace `YOUR_PASSWORD` with your PostgreSQL password. If it contains URL special characters, percent-encode them in the connection URL.

Then run

```powershell
npm run db:validate
npm run db:generate
npm run db:deploy
npm test
```

`db:deploy` applies the included migration to the database specified in `.env`. Use an empty local database for this stage.

To inspect the tables

```powershell
npm run db:studio
```

Press Ctrl+C to stop Prisma Studio.

## Data model

| Tables | Purpose |
| --- | --- |
| Company, Contractor, Worker | Organise workers under companies and contractors |
| Worksite, WageFloor | Record worksite jurisdiction and dated minimum-wage references |
| WorkerRate | Store dated daily, monthly or hourly rates |
| Attendance | Store one status and hours value per worker per date |
| PayRule, ColumnMapping | Store company-specific rules and import layouts |
| Payroll, PayrollLine | Store a payroll period and each worker's calculation breakdown |
| Payment, Advance, AdvanceRecovery | Track payments, advances and recoveries |
| WorkerQuery, AuditEvent | Store worker questions and change history |

Company IDs are included in related records and composite foreign keys. Request-level permission checks will be implemented in Stage 3. Additional checks will be needed for same-worker payment allocations, contractor membership in payroll, valid date ranges and amounts.

The Excel draft is incomplete and marked for review. Its JSON is documentation for the future payroll engine. It does not calculate pay. Sunday pairing, overtime, deductions, minimum wages and row-specific exceptions remain unresolved. Verify applicable legal requirements before using a rule for live payroll.

No real worker data is included. The tests do not connect to PostgreSQL.
