# Contractor HR

## Payroll review and recovery

Payroll approval and Excel setup require a monthly confirmation of wage, overtime and deduction review. Under **Settings → Wage floor references**, enter the applicable verified source and dated rate. The comparison checks matching state, sector, category and rate basis. Unmatched workers require manual review. This is a reference-rate comparison, not a complete statutory compliance determination.

Under **Pay rules → Manual formula settings**, reviewed fixed or percentage deductions can be added with a basis, optional cap and source. A reviewed daily overtime threshold and multiplier can be used with `OT_BASE`, `OT_HOURS` and `OT_MULTIPLIER`. Weekly, monthly, eligibility and exception rules require separate implementation or a reviewed workbook. No statutory rates are prefilled.

In **Payments**, allocate an advance to an identified payroll deduction or as a payment credit after reviewing the evidence. Allocations can be reversed with an audit reason. Wage disputes can be explained, marked unchanged or linked to a changed, approved payroll run. Workers can reopen a resolved query. Pay help uses backend-calculated figures and fixed explanations.

### PostgreSQL backups

Install PostgreSQL command-line tools matching the server version. On Windows, set `PG_BIN` to the PostgreSQL `bin` folder if the tools are not on PATH.

```powershell
$env:PG_BIN = 'C:\Program Files\PostgreSQL\19\bin'
npm run db:backup
```

Backups are written to `backups/` with a SHA-256 checksum. Keep a protected copy outside this computer and establish a regular backup schedule. For a restore check, create a **separate empty database**, set `RESTORE_DATABASE_URL` privately, and run

```powershell
npm run db:restore-check -- 'backups\your-backup.dump'
```

The restore command refuses the source database and nonempty targets. It does not replace the running database. Test with synthetic databases using `RUN_DB_SMOKE=1` and `node tests/smoke-backup.mjs`. The test creates and removes its own temporary databases.

### Local verification

```powershell
npm run typecheck
npm run build
node --import tsx --test tests/pay-components.test.mjs tests/company-excel-setup.test.mjs
$env:RUN_DB_SMOKE = '1'
try { npx tsx tests/smoke-payroll-risk.ts; npm run benchmark:workforce } finally { Remove-Item Env:RUN_DB_SMOKE }
```

The benchmark creates and removes synthetic records. Set `BENCH_WORKERS` to change the size, up to 5,000 workers. It measures one dashboard request, so concurrent traffic and workbook processing need separate load testing.

## Running shift estimates

Under **Attendance**, choose today and select **Start shift** for a worker with a confirmed hourly rate and no attendance recorded for today. The worker portal shows a running base estimate, refreshed each second while the page is open. Select **Stop shift** and review the suggested hours under **Confirm stopped shifts**. Save the actual hours to attendance. The timer stops accruing at midnight India time. It does not calculate overtime, breaks or final pay, and does not transfer money.

The recorded earnings figure excludes the running shift until attendance is confirmed. Monthly payroll remains subject to the company’s reviewed formula and inputs. A worker without an hourly rate needs a confirmed dated rate before starting a shift.

To verify the flow against a development database

```powershell
$env:RUN_DB_SMOKE = "1"
try { npx tsx tests/smoke-live-earnings.ts } finally { Remove-Item Env:RUN_DB_SMOKE }
```

## Worker list imports

In **Company setup**, choose a workbook and open **Import workers only** if it lacks usable payroll formulas. Preview names and IDs before importing. Missing IDs are generated. Existing matching workers are kept. This option does not import attendance or calculate pay. Use **Workers → Worker login and PIN reset** to create missing portal logins in bulk.

If the payroll sheet contains a genuine hourly rate column, select it in the workbook mapping and confirm the rates in the preview. The import saves dated rates for that month. Leave the column empty for daily or monthly amounts. Templates with one rate column cannot automatically represent different hourly rates within the same month.

Offline drafts are stored per signed-in account and contractor workspace. Use **Review draft** to compare changed records and choose which local edits to keep before syncing. Older unscoped browser drafts remain in the old browser storage key and are not automatically assigned to an account.

## Pilot and local containers

The platform dashboard can start a 90-day pilot within a selected plan’s limits. Company administrators can submit feedback under **Billing**, and the platform administrator can record resolutions. Billing collection remains manual.

For an optional isolated container installation, install Docker and copy `.env.compose.example` to `.env.compose`. Set a private database password and matching URL. Use a real HTTPS public address for remote access.

```powershell
docker compose --env-file .env.compose up -d db
docker compose --env-file .env.compose build app
docker compose --env-file .env.compose run --rm app npm run db:deploy
docker compose --env-file .env.compose up -d app
```

The example binds the app to the local machine. Public deployment requires an HTTPS reverse proxy and appropriate backups. The database volume persists across ordinary restarts. Container builds have not been verified unless Docker is available locally.

## Subscription platform

The platform runs one application for multiple companies. Each company can manage contractor workspaces and worker logins within its subscription.

### Open the platform dashboard

Start PostgreSQL, then run `npm run dev` and open http://127.0.0.1:5173/?portal=platform.

The local platform administrator was provisioned from `PLATFORM_ADMIN_USERNAME` and `PLATFORM_ADMIN_PASSWORD` in the ignored `.env` file. Keep those values private. For a fresh installation, set both values in `.env` and run `npm run platform:bootstrap` after deploying migrations.

The platform dashboard lets you edit or add plans, set monthly and yearly prices, review company requests, suspend subscriptions and record payments received outside the application. Recording a payment activates or renews the selected period. Prices start blank until you set them. Plan limits apply to worker and contractor creation and Excel imports.

### Company workflow

1. Open http://127.0.0.1:5173 and select **Register company**. New companies receive a 14-day Starter trial.
2. Sign in with the company ID and administrator credentials. Open **Company** for the company overview.
3. Open **Accounts** to add contractor workspaces, create their logins and open a workspace. Use **Company setup** in that workspace to import its Excel file.
4. Under **Workers**, open **Worker login and PIN reset** and create missing logins in bulk. Download the temporary PIN list for private distribution. Workers change their PIN on first sign-in.
5. Open **Billing** to view usage, request a monthly or yearly plan and see recorded subscription payments. The platform administrator records payment after receiving it.

Existing companies receive a 30-day Enterprise trial when the subscription migration is applied. Expired or suspended companies can access billing through their administrator account. The platform administrator can reactivate access by recording a payment.

Subscription collection is currently manual. Automatic recurring charges, payment gateway checkout, tax invoices and production hosting require further setup. Worker wage payments remain separate from subscription payments.

### Database updates

```powershell
npm run db:generate
npm run db:deploy
npm run dev
```

For a hosted deployment, configure a public HTTPS address and production environment, use a managed PostgreSQL database or another maintained PostgreSQL server, and configure the email recovery and notification providers as needed. Keep `.env` out of Git.

## Verify live onboarding

Start PostgreSQL and apply migrations before running the opt-in integration test. It creates two synthetic companies, imports a fictional workbook, checks company isolation, changes a worker PIN, opens the worker portal and records a payment. It removes the test companies afterward. Run against a development database.

```powershell
npm run db:generate
npm run db:deploy
$env:RUN_DB_SMOKE = "1"
try { npm run test:onboarding } finally { Remove-Item Env:RUN_DB_SMOKE }
```

## Excel calculation coverage

The built-in engine supports a subset of Excel. Company setup shows a compatibility report and checks calculated gross and net against saved workbook results before import. Static rectangular named ranges, simple table column and current-row references, exact lookups, sorted numeric approximate lookups, conditional totals, date functions and arithmetic are supported within the engine's limits.

Complex structured references, dynamic and legacy array formulas, spilled ranges, macros and VBA, Power Query, PivotTable refresh, data models, custom functions and arbitrary external connections are not supported. Linked workbooks can be uploaded for supported cell references. Formula results can differ from Excel for unsupported edge cases. Verify representative recalculations against Excel before approving payroll. Full Excel compatibility requires a separately validated Excel-compatible calculation environment and workbook-specific testing.

Local HR dashboard with Excel attendance import, versioned hourly payroll, worker access, policy retrieval and WhatsApp notification queuing.

## Run on Windows

Install Node.js and PostgreSQL. For a new installation, create the `contractor_hr` database and copy `.env.example` to `.env`. Set `DATABASE_URL`. Keep an existing `.env` unchanged if already configured.

```powershell
npm install
npm run db:generate
npm run db:deploy
npm run auth:bootstrap
npm run dev
```

Open http://127.0.0.1:5173. Bootstrap prints temporary admin and contractor credentials privately in your terminal. Existing accounts are unchanged. Change the password at first sign-in. Admin can create worker accounts under **Accounts** and privately deliver their temporary PINs. Workers change their PIN on first sign-in.

Sign in as the contractor, choose the workbook month, and open **Company setup**. Upload the company’s `.xlsx` file, review detected workers, attendance and formula results, then confirm the import. That confirmation saves the source workbook, workers, attendance, company formula and current-month payroll together. The dashboard and worker portal can then show the imported pay. A repeat upload for a month with existing data shows the old and new pay totals and requires a replacement checkbox. Older workbook uploads remain available in import history.

Setup accepts workbooks up to 6 MB, with up to 20 sheets, 10,000 used rows and 500 used columns per sheet. Column detection is based on common worker and payroll headings. When headings or workbook structure differ, review the advanced mapping controls before importing. Unsupported formulas or values that cannot be checked block import. The built-in calculator supports the functions listed in Excel calculation coverage above. It does not implement every Excel feature. Workbooks with unsupported formulas need a supported formula or a reviewed change to the app.

The `npm run workbook:import` command is a legacy importer for the supplied Alco workbook layout. Use **Company setup** for a new company or a new workbook layout.

## AI and knowledge

Open **AI assistant** to enter policy text, source, optional state and sector, and effective dates. Approve a draft before searching it. The workspace's company state and sector must match any specified policy metadata. Searches use the first day of the selected wage month. **Index reviewed pay rules** adds saved rules to the knowledge base.

Keyword retrieval works locally. For semantic search and generated answers, configure your private `.env` and restart the server

```env
RAG_AI_ENABLED=true
OPENAI_API_KEY=your_private_key
RAG_CHAT_MODEL=gpt-4.1-mini
```

For NVIDIA's hosted API, use these settings instead

```env
RAG_AI_ENABLED=true
AI_PROVIDER=nvidia
NVIDIA_API_KEY=your_private_nvidia_key
NVIDIA_CHAT_MODEL=nvidia/nemotron-3-ultra-550b-a55b
NVIDIA_EMBED_MODEL=nvidia/nemotron-3.5-embed-1b
```

AI mode sends policy text for embeddings and relevant excerpts and questions to the selected provider. Worker questions can send that worker's recorded pay and attendance. Review provider data handling before using real worker data. Reindex older documents after changing the embedding model or provider. Use anonymized Excel samples. The AI preview shows the first six rows of each of up to eight sheets. The proposal also sends up to 12 formula excerpts per sheet after confirmation.

NVIDIA's hosted chat model is prompted to return JSON for rule proposals. The backend validates the response before using it. Invalid proposals are rejected. The API key stays on the backend.

In **AI assistant**, preview the sample, request suggestions and review the evidence and questions. Compare a proposed hourly formula against cached Excel gross and net values using the specified columns on the mapped attendance sheet. Approve the mapping or copy formulas to **Pay rules**. Test and save a dated rule, preview the month, and explicitly approve the calculation to publish a versioned result. Earlier runs and Excel snapshots remain stored. Attendance edits require a new approval.

Hourly rules support arithmetic, ROUND, MIN and MAX with HOURS, RATE, DAYS, NORMAL_HOURS and BASE. Net can also reference GROSS. Approval requires valid hourly rates and recorded present attendance for every included worker. Statutory overtime, minimum wages, deductions, daily/monthly pay and exceptions need reviewed implementations before live payroll. An approval does not transfer money.

## Excel and offline attendance

In **Workbook**, inspect source formulas and configure the company attendance mapping. Preview an upload before confirming changes. Blank cells leave records unchanged. Unknown or duplicate worker codes and invalid cells block saving. The current layout expects consecutive daily columns.

**Attendance** saves drafts in the browser. In a production build served over HTTPS or localhost, enable **Offline attendance on this device** while online. The app shell and selected month’s roster can then open offline. Use a trusted personal device because the saved roster is readable on that device. Sign out to remove the roster. Reconnect, sign in and select **Review draft** or **Sync** under Attendance. Conflicting server changes can be reviewed individually. The development server does not install the offline app shell.

Company setup detects a new workbook and saves its mapping with that company’s reviewed pay rule. It matches repeated worker IDs by name when that pair is unique. For a later month with a matching header layout, it can reuse the saved mapping. Blank attendance cells leave existing records unchanged. A replacement upload keeps the earlier source workbook and import history. Payment totals show payments recorded in the app, so an Excel payable or advance does not claim that money was actually paid.

## WhatsApp

1. Set up WhatsApp Business Platform in Meta and obtain a phone-number ID and access token.
2. Create approved parameter-free templates for payment recorded, attendance updated and query resolved.
3. Set the `WHATSAPP_*` variables shown in `.env.example`, including `WHATSAPP_COMPANY_ID` for the company that owns the sender. Record worker consent in **Notifications**. One configured sender handles that company’s contractor workspaces.
4. When ready for real messages, set `WHATSAPP_SEND_ENABLED=true` and run `npm run whatsapp:send` for one batch or `npm run whatsapp:worker` for continuous polling. Stop the worker and disable the flag when finished.

For delivery updates, configure Meta's webhook to an HTTPS reverse proxy forwarding `/webhooks/whatsapp` to the app. Set `WHATSAPP_WEBHOOK_VERIFY_TOKEN` and `WHATSAPP_APP_SECRET` privately. The endpoint verifies the request signature. This local server binds to loopback and needs a secured hosting setup for public callbacks. Provider acceptance does not confirm delivery. Payment notices mean a payment was recorded. The app does not initiate or verify bank transfers. Failed or uncertain sends need investigation.

If your approved templates have body variables, set `WHATSAPP_TEMPLATE_PARAMETERS=true`. The payment template expects amount, payment date and wage month in that order. The attendance template expects the date. The query template expects the query ID. Leave this disabled for parameter-free templates.

## Verification and scope

```powershell
npm run typecheck
npm test
node --import tsx tests/smoke-rag.ts
node --import tsx tests/smoke-payroll.ts
```

Smoke tests use disposable synthetic records in the local database. This MVP uses one local company and contractor. Embeddings are stored as PostgreSQL JSON and ranked in the backend. A pgvector index is not installed. Production deployment needs multi-tenant provisioning, HTTPS, security review, operational controls and verified payroll rules. Keep `.env` and real worker data out of Git.
# Account recovery and first release

New companies enter a recovery email at signup. Existing contractor and admin users can open **My password recovery** in the workspace header and save an email using their current password. The email is used for recovery and is not verified during signup. Confirm ownership by completing a reset before relying on it.

On the contractor sign-in page, **Forgot password?** requests a link using the company ID, username and recovery email. Links expire after 15 minutes and can be used once. A successful reset signs out existing sessions. Workers use **Workers → Worker login and PIN reset**. Share the temporary PIN privately so the worker can choose their own at first sign-in.

To enable email delivery, set `PUBLIC_APP_URL` to the application origin, `RESEND_API_KEY` to your Resend API key and `RECOVERY_FROM_EMAIL` to an address on your verified sending domain in your private `.env`. Without these settings, recovery reports that email is unavailable. Never commit `.env`.

After stopping the running development server, run these commands in PowerShell

```powershell
npm install
npm run db:generate
npm run db:deploy
npm run typecheck
npm test
npm run dev
```

The worker lifecycle migration adds dated temporary/permanent employment records and unit assignment. For Aadhaar, UAN, ESI and bank fields, set `WORKER_PII_KEY` in `.env` to a fresh 32-byte base64 key before entering those details. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Back up this key securely: encrypted worker details cannot be recovered if it is lost or changed. The UI displays masked values only. Monthly salary payroll remains blocked until the company’s reviewed Excel formula includes the correct month-proration rule.

For a production build, run

```powershell
npm run build
npm start
```

Keep PostgreSQL private and provide the environment variables to the server. For public hosting, set `HOST=0.0.0.0`, set `PUBLIC_APP_URL` to the public HTTPS origin, and terminate TLS at a trusted reverse proxy that preserves the public Host header. Production cookies require HTTPS. Install build and runtime dependencies with `npm ci` before building. Email delivery requires a verified sender and a real public URL for remote users.

