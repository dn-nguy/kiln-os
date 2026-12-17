# Kiln OS

Time tracking, invoice tracking and a lightweight CRM for Kiln Studio. Next.js on Vercel, Supabase for the database and sign-in.

## Setup
1. Copy `.env.example` to `.env.local` and paste the two Supabase values yourself.
2. Apply `supabase/migrations` to the Supabase project.
3. Add the owner's email to `app.allowed_users` (lowercase). Only allowlisted Google accounts can read or write anything.
4. `npm install`, then `npm run dev`.

## Checks
`npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Rules
- Rows are archived (`archived_at`), never deleted. Every change lands in `audit_log`.
- No secrets in the repo. Only the publishable Supabase key reaches the browser; row level security does the protecting.
- Invoices are sent from Square. This app only tracks them.
