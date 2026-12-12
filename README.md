# OpenHR

An open-source, modern HR/ERP you can host free on **Vercel or Netlify + Supabase**.

| Module | What it does |
| --- | --- |
| **Time & activity** | Desktop tracker for macOS, Windows and Linux: work hours, active vs. idle time, foreground app, website, and randomised screenshots. Web dashboard with top apps/sites, screenshot gallery and team attendance. |
| **Attendance & late alerts** | Clock in from the web or automatically from the tracker. Late check-ins and no-shows (after start time + grace, skipping weekends, holidays and approved leave) notify the employee, their manager and HR. |
| **Leave** | Leave types, yearly allowances with per-person overrides, half days, working-day calculation that respects holidays, approvals by manager/HR, "who's off today". |
| **Salary advances** | Request an advance with a repayment plan, HR approves/disburses, records repayments; it is marked repaid automatically. |
| **Documents** | Private storage for tax returns, certificates, release/experience letters, payslips, contracts, plus company-wide policies. |
| **Document requests** | Employees ask HR for documents (e.g. a salary certificate); HR asks employees to upload documents (e.g. tax returns). Uploading fulfils the request. |
| **Bank details** | Salary accounts, visible only to the employee and HR. Changes reset verification and alert HR. Payroll CSV export. |
| **Forms** | A no-code form builder for lunch orders (daily with cut-off time and meal totals), surveys, equipment requests and more. |
| **Notifications** | In-app plus browser notifications in real time (Supabase Realtime). |

## Architecture

```
apps/web     Next.js 15 (App Router, Server Actions, Tailwind 4) → Vercel / Netlify
apps/agent   Electron tray app (time, activity, screenshots) → macOS / Windows / Linux
supabase/    Postgres schema, Row Level Security, storage buckets, pg_cron jobs
```

All business rules live in Postgres (RLS policies, triggers, `pg_cron`), so the web app and the
agent are thin clients and the web host only needs to be a stock Next.js deploy.

**Roles:** `employee` → `manager` (anyone with direct reports gets approval rights) → `hr` → `admin`.
The **first account that signs up becomes admin**.

**Who sees what:**

| Data | Employee | Manager | HR / admin |
| --- | --- | --- | --- |
| Own time, screenshots, leave, advances | ✅ | direct reports | everyone |
| Personal documents | own | ❌ | everyone |
| Bank details | own | ❌ | everyone |
| Form responses | own | ❌ | everyone |

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Run [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) — paste it into **SQL Editor**, or with the CLI:
   ```bash
   supabase link --project-ref YOUR-REF && supabase db push
   ```
   This creates tables, policies, the `documents` and `screenshots` private buckets, and the cron jobs.
3. **Auth → URL Configuration:** set the Site URL to your web app URL and add `https://YOUR-APP/auth/callback` to redirect URLs.

### 2. Web app

```bash
cd apps/web
cp .env.example .env.local   # fill in values from Supabase → Project Settings → API
npm install
npm run dev
```

Sign up at http://localhost:3000 — you're the admin. Go to **Admin** to set time zone, work hours,
grace period, screenshot interval, leave types and holidays, and to invite people.

### 3. Deploy

**Vercel:** import the repo, set **Root Directory** to `apps/web`, add the four env vars from
`.env.example`. The daily screenshot-retention cron is in `vercel.json`.

**Netlify:** import the repo, set **Base directory** to `apps/web`, add the same env vars. Netlify
detects Next.js automatically; `netlify/functions/purge-screenshots.mts` runs the retention job daily.

### 4. Desktop tracker

```bash
cd apps/agent
npm install
npm start                 # run in development
npm run dist:win          # or dist:mac / dist:linux → installers in apps/agent/dist
```

Employees install it, enter your OpenHR URL (it fetches the Supabase config from `/api/agent-config`),
sign in, accept the monitoring notice, and press **Start tracking**. It lives in the system tray, starts at
login, pauses when the screen locks, buffers data while offline, and shows a notification for every screenshot.

**Platform notes**

- **macOS:** grant *Screen Recording* (screenshots) and *Accessibility* (window titles and URLs) in System
  Settings → Privacy & Security. Real tab URLs are read from Safari, Chrome, Edge, Brave, Opera and Vivaldi.
- **Windows:** app and window titles are tracked; the browser doesn't expose the URL, so the domain comes
  from the tab title when it contains one. For exact URLs, add a companion browser extension (see roadmap).
- **Linux:** X11 is supported (needs `xprop`/`xwininfo`). On Wayland, window info and screenshots are limited by
  the compositor; time and idle tracking still work.
- For signed builds (no "unknown developer" warnings), add an Apple Developer ID and a Windows code-signing
  certificate to electron-builder.

## Scheduled jobs

| Job | Where | Schedule |
| --- | --- | --- |
| Late / missing check-in alerts | `pg_cron` → `check_late_arrivals()` | every 15 min |
| Close sessions with no heartbeat | `pg_cron` | every 10 min |
| Delete screenshots older than 90 days | `/api/cron/purge-screenshots` (`CRON_SECRET`) | daily |

## Privacy & compliance

Employee monitoring is regulated in many places (GDPR in the EU/UK, state laws in the US, and others).
OpenHR records consent (`profiles.tracking_consent_at`), only tracks while the employee has tracking
switched on, never logs keystrokes, notifies on every screenshot, and deletes screenshots after a retention
period. You are still responsible for having a lawful basis, a written policy, and telling staff what is
collected. For bank details, enable
[Supabase Vault / column encryption](https://supabase.com/docs/guides/database/vault) if your policy requires
encryption at rest beyond Supabase's disk encryption.

## Roadmap ideas

- Browser extension for exact URLs on Windows/Linux
- Payroll runs (salary, deductions incl. advance installments, payslip PDFs)
- Email/Slack delivery for notifications (Supabase Edge Function on `notifications` insert)
- Multi-company (tenant) support
- Mobile app with geofenced clock-in

## License

MIT
