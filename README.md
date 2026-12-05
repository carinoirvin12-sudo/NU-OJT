# OJT Tracker (SIRMARK)

A web app for managing student On-the-Job Training (OJT): DTR hours, weekly
reports, internship application forms with a 2x2 photo, one shared MOU per
company, and milestone evaluations. Admins manage students in bulk; each
student signs in with a username and sees only their own records.

- **Frontend:** React 19 + TypeScript + Vite (React Router)
- **Backend:** Supabase (Postgres, Auth, Storage, Edge Functions)
- **Hosting:** Vercel (static SPA)
- **Live:** https://nu-ojt.vercel.app

## Local setup

```bash
npm install
cp .env.local.example .env.local   # then fill in the values (see below)
npm run dev
```

Environment variables (also set these in the Vercel project):

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Only the publishable (anon) key belongs in the frontend. Never put the
`service_role` / secret key in this app or in a `VITE_*` variable.

## Scripts

```bash
npm run dev       # local dev server
npm run build     # typecheck + production build (dist/)
npm run lint      # oxlint
npm run preview   # preview the production build
```

## Database

SQL lives in `supabase/migrations/`:

- `001_initial_schema.sql` — tables, RLS policies, private `application-photos` bucket
- `002_harden_table_privileges.sql` — removes unused table privileges from `authenticated`/`anon`
- `003_application_size_limit.sql` — maximum size for one application form
- `004_company_mou.sql` — one MOU record per company (contact details + shared status)
- `005_drop_legacy_student_mou.sql` — removes the old per-student MOU table

Apply migrations with the Supabase CLI or the dashboard SQL editor. RLS is the
source of truth for permissions: students can only read their own rows (and
their own company's MOU), and only admins can write DTR records, reports,
evaluations, company details, and MOU status.

## Edge Functions

The browser calls two admin-only Edge Functions:

- `bootstrap-admin` — lets the first admin be created while none exists
- `admin-accounts` — creates, resets passwords for, and deletes student accounts

Their source lives in `supabase/functions/` and they are deployed with:

```bash
supabase functions deploy bootstrap-admin admin-accounts
```

`supabase/config.toml` keeps `verify_jwt = false` for both, matching the live
project (each function does its own authentication). They need the
`SUPABASE_SERVICE_ROLE_KEY` environment variable set in Supabase
(dashboard → Edge Functions → Secrets).

## Photos

Student 2x2 photos are resized in the browser, uploaded to the private
`application-photos` bucket at `<student_id>/<uuid>.jpg`, and shown through
short-lived signed URLs. The database stores only the path (`photo_path`), not
the image itself.

## Deployment

Vercel builds `npm run build` and serves `dist/`. `vercel.json` adds SPA
rewrites and security headers (CSP, HSTS is added by Vercel, frame/referrer
protection).
