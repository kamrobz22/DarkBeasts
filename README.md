# DARK BEASTS

A Telegram Mini App set in a cinematic forbidden forest.

## Current stage
- Responsive dark-horror interface and six 3D creature viewers.
- Telegram WebApp authentication validation on the server.
- Supabase persistence for player profiles, legacy progress, and collection reads.
- Deposit and withdrawal panels remain preview-only; payments are disabled.

## Run
```bash
npm install
npm start
```

## Environment
- `PORT` (provided by Render)
- `BOT_TOKEN` (Telegram bot token; required for bot polling and WebApp init-data validation)
- `BOT_USERNAME` (optional)
- `APP_URL` (optional; public Mini App URL)
- `SUPABASE_URL` (Supabase project URL)
- `SUPABASE_SECRET_KEY` (server-only Supabase secret key; never put this in frontend code or GitHub)

## Important
This is not yet a live financial platform. Deposits, earnings, referrals, and withdrawals remain disabled. Do not enable financial features until payment verification, atomic ledger operations, admin controls, security review, and applicable legal/compliance checks are implemented.

The Supabase schema is in `supabase/schema.sql`.
