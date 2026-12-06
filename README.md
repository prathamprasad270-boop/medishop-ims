# MediShop IMS — Medical Shop Inventory Management System

A full-stack pharmacy inventory system: batch-aware stock, expiry tracking, GST billing, purchases, suppliers, reports, role-based access, notifications, audit trail and backups.

**Stack:** React 19 + Vite + Tailwind CSS 4 + Recharts · Node.js + Express · PostgreSQL (your own server or Supabase, or a PostgreSQL server that `npm install` downloads for you — nothing to install by hand).

---

## Quick start (Windows, macOS or Linux)

You need **Node.js 20 or newer** (check with `node -v`).

```bash
cd medishop-ims
npm install
npm run dev
```

Open **http://localhost:5173**. The first start creates the demo database (takes a few seconds).

> Run the commands **inside the `medishop-ims` folder**, in a normal terminal (not "Run as administrator"). Keep the terminal open while using the app; press `Ctrl + C` to stop it.

Demo logins (also shown on the sign-in page in demo mode):

| Role | Username | Password |
|---|---|---|
| Admin | admin | Admin@123 |
| Pharmacist | pharmacist | Pharma@123 |
| Staff | staff | Staff@123 |

### Production-style run (one process, one port)

```bash
npm run build
npm start          # serves the app and API on http://localhost:4000
```

---

## Demo data vs. real pharmacy records

Demo and real data are **never mixed**:

- `DATA_MODE=demo` (default) uses its own database (`data/demo-pg`), filled with **fictional** medicines, suppliers and 90 days of sales. A yellow "DEMO DATA" banner shows on every page.
- `DATA_MODE=live` uses a separate database (`data/pharmacy-pg`, its own port). It starts empty, with only an administrator account.
- Accounts use usernames instead of email addresses. When upgrading an existing database, usernames are generated from each account's old email prefix (for example, `admin@shop.test` becomes `admin`); an administrator can edit them in **User Management**.
- Each database records which mode it belongs to. The server **refuses to start** if the mode doesn't match. This stops a live database from being opened in demo mode, and the other way round.
- `npm run db:reset-demo` deletes and recreates the demo database only. It refuses to run in live mode.

**To start using it for real:** copy `.env.example` to `.env`, then set `DATA_MODE=live`, `ADMIN_USERNAME=...` and `ADMIN_PASSWORD=...`. Run `npm start` and sign in. You'll be asked to change the password. Then go to **Settings → Pharmacy** and enter your shop name, GSTIN and drug licence number.

## The built-in database

With no `DATABASE_URL`, the app starts a real PostgreSQL 18 server that `npm install` downloads (the `embedded-postgres` package). It listens only on `127.0.0.1` (port 54329 for demo, 54328 for live), keeps its files in `data/`, and stops when the app stops. If that server can't start, the app falls back to PGlite (PostgreSQL compiled to WebAssembly). Choose one explicitly with `DB_ENGINE=native` or `DB_ENGINE=wasm`.

If start-up fails, the console explains what to fix. Common causes on Windows:

- **Missing Visual C++ runtime:** install https://aka.ms/vs/17/release/vc_redist.x64.exe
- **Admin terminal:** PostgreSQL refuses to run with administrator rights, so use a normal terminal.
- **Port already in use:** set `PG_PORT` in `.env`.
- **32-bit Node.js:** install the 64-bit LTS from nodejs.org.

## Using PostgreSQL / Supabase instead of the built-in database

Set `DATABASE_URL` in `.env`:

```
DATABASE_URL=postgres://user:password@localhost:5432/medishop
# Supabase: use the connection string from Project Settings → Database (SSL is enabled automatically)
```

The schema is created automatically on first start (`server/db/schema.sql`). Use a different database for demo and live.

---

## What's included

| Module | Highlights |
|---|---|
| **Dashboard** | Today's/monthly sales with comparisons, stock, low/out of stock, near-expiry, expired, suppliers; daily sales, monthly revenue vs profit, stock availability and category charts (each with a table view); alerts; recent transactions; recently added medicines. Updates live. |
| **Medicine inventory** | All requested fields plus drug schedule (OTC/G/H/H1/X), HSN code, GST rate, dosage form, strength and pack size. Add, edit, deactivate or reactivate. Delete is allowed only when a medicine has no history. Search by name, generic, ID, barcode or batch. Filter by category, manufacturer or stock status. Sort by price, quantity or expiry. |
| **Batches** | Each medicine can have many batches, and each batch has its own quantity, expiry, cost and MRP. |
| **Stock management** | Live levels, low/out-of-stock views, adjustments with required reasons, and a complete movement ledger (opening, purchase, sale, cancellation, adjustment, expired, damaged). PDF/Excel stock report. |
| **Expiry management** | Configurable periods (default 30/60/90 days) plus "already expired". Batch-wise lists. Expired and damaged write-offs with a write-off register. Expired batches are excluded from billing on the server. |
| **Sales & billing** | Barcode/name search, multiple items, live quote, discounts capped at the permitted %, GST (MRP-inclusive or exclusive; CGST+SGST or IGST), invoice numbers like `INV/2026-27/00001` that restart each financial year, cash/UPI/card, print and PDF, sale cancellation that returns units to their original batches. |
| **FEFO deduction** | Each sale is taken from the earliest-expiring eligible batch first, with row locks so two counters can't sell the same units. |
| **Purchases** | Supplier invoices with batch, expiry, quantity, free quantity, cost, MRP and GST. Purchases stay **pending** until verified, and only verification adds stock. Duplicate supplier invoices are blocked, and so are batch/expiry mismatches. |
| **Suppliers** | All requested fields (GSTIN is validated), drug licence, products supplied, purchase history and statistics. |
| **Reports** | Daily, weekly and monthly sales; sales register; sales & profit; GST summary by rate; Schedule H/H1/X register; stock; low stock; expiry; write-offs; movement ledger; purchases; suppliers. Date-range presets, including the financial year. **PDF and Excel export.** |
| **Users & roles** | Admin / Pharmacist / Staff. Usernames contain only letters and numbers. New public signups receive the Staff role and remain pending until an admin activates them in User Management. The permission matrix can be edited in Settings. Temporary passwords must be changed at first login. The last admin can't be removed. |
| **Notifications** | Low stock, out of stock, upcoming expiry, expired batch, new or verified purchase, and large adjustments. Stock alerts **resolve themselves** when fixed. Bell menu plus a notification center. |
| **Settings** | Shop info, GST details, invoice customisation, tax configuration, billing rules, stock & expiry thresholds, user permissions, backup/restore, audit log. |

### Business rules enforced on the server

- Stock can never go negative (database `CHECK` constraint plus application checks under row locks).
- Expired stock is never sold. An optional safety margin also blocks batches that are close to expiry.
- Stock changes only through verified transactions, and every change writes a ledger row.
- Schedule H/H1/X sales require the patient name and prescribing doctor. These sales are recorded in the scheduled-drug register.
- Discounts are limited to the configured maximum.
- Sensitive operations are restricted by role, and the restrictions apply to API calls as well as the screen.
- Important actions are written to the audit log (who, what, when, from which IP).
- The app does **not** diagnose conditions or recommend medicines.

### Security

- Passwords are hashed with bcrypt. Sessions use an httpOnly, SameSite=strict cookie (JWT). Users are re-checked on every request, so deactivating someone takes effect immediately.
- Forgot-password requests are handled by the pharmacy administrator, who can issue a temporary password from User Management; users must change it at next login.
- Failed logins are throttled (5 per 15 minutes). State-changing requests must carry the app's request header (CSRF defence). Security headers (CSP etc.) are set with helmet.
- Every input is validated with zod. SQL is fully parameterised. Errors never expose stack traces.

### Backups

- **Automatic:** every 24 h by default (configurable), as JSON files in `backups/<mode>/`. The newest 14 are kept.
- **Manual:** Settings → Backup & restore → download, or run `npm run backup`. You can also schedule `npm run backup` in Windows Task Scheduler.
- **Restore:** upload a backup file and type `RESTORE`. A safety copy of the current data is saved first.
- With an external PostgreSQL server, also use `pg_dump` or your provider's point-in-time backups.

Backup files contain user password hashes and business data, so keep them somewhere safe.

---

## Tests

```bash
npm test
```

13 end-to-end API tests run against a temporary database. They cover login and CSRF, role permissions, validation, FEFO allocation, blocking of expired stock, negative-stock protection, prescription rules, discount limits, write-offs, purchase verification, sale cancellation, every report plus PDF/Excel export, notifications, search, settings, user safeguards and a backup → restore round trip.

To run them against a real PostgreSQL server, set `TEST_DATABASE_URL=postgres://...` (use an empty database).

## Project structure

```
server/
  index.js            start-up: database, first-run setup, alerts, backups
  app.js              Express app, routes, error handling
  config.js           environment settings
  db/schema.sql       PostgreSQL schema (tables, constraints, indexes)
  db/index.js         PostgreSQL / embedded PostgreSQL adapter
  lib/stock.js        FEFO allocation, stock ledger, bill calculation, alerts
  lib/reports.js      report definitions
  lib/exporters.js    invoice and report PDF, Excel export
  lib/backup.js       backup, restore, automatic schedule
  routes/             auth, medicines, stock, expiry, sales, purchases, suppliers, admin, overview
  seed/               demo data (demo mode only) and first-admin setup
src/
  pages/              one file per screen
  components/         layout, UI kit, charts
  lib/                API client, session and live updates, formatting
test/api.test.js      end-to-end API tests
```

## Compliance note

The app supports common Indian pharmacy requirements: GST invoices with HSN codes and the CGST/SGST split, GSTIN and drug licence on invoices, a Schedule H/H1/X register, batch and expiry records, a stock ledger, an audit trail and backups. Before going live, have your accountant or compliance adviser confirm that your invoice format, retention periods and data-protection practices (for example under the DPDP Act, 2023) meet your obligations.
