# LiteSpend: AI Voice Budget (by LiteWork Group)

> *"Heavy tracking, made lite. Speak your expenses—confirm in one tap."*

**Live Web Demo:** https://ngyukseng-prog.github.io/litespend/

## Key Features
- **Double-Entry Bookkeeping:** Accurate balances across `Expense`, `Income`, `Transfer` (with optional fee & FX), and `Split Back / Reimbursement` (reduces category net spend without inflating income).
- **Phone-Style Calculator Keyboard:** Fixed bottom calculator dock when adding records so amounts can be computed effortlessly without scrolling.
- **Per-Credit-Card Billing Cycles:** Individual statement close days, due dates, cycle spend, and utilization bars.
- **Budgets & 30-Day Safe-to-Spend Forecast:** Category budgets with surplus carry-over + upcoming bills projection.
- **AI Voice Multi-Expense Batch Logger (Pro):** Split natural speech (1–15+ items, relative dates, inline self-corrections) into editable Draft Cards, confirm in one tap with atomic Undo. *(Enable **Try Pro Mode** in Settings to test immediately.)*
- **Single Google Account Login + NeonDB Sync:** One-user-per-Google-account authentication (`api/auth/google.ts`) backed by **NeonDB PostgreSQL** (`neon/migrations/001_litespend_neon.sql` & `api/sync.ts`).

## Local Development
```bash
npm install --legacy-peer-deps
npm run typecheck
npm test
npm start
```

## Cloudflare Pages Deployment (Root `/`)
- **Build command:** `npm install --legacy-peer-deps && npm run build:web`
- **Build output directory:** `dist`
- **SPA Routing:** Included in `public/_redirects` (`/* /index.html 200`) so `/privacy`, `/support`, `/auth-modal`, and all app routes work directly.

## GitHub Pages Deployment (Subpath `/litespend`)
```powershell
$env:EXPO_PUBLIC_BASE_URL="/litespend"
npm run build:web
```

## Connecting Google Sign-In, NeonDB & Gemini 2.5 Flash Backend
1. Create a **NeonDB** database and run `neon/migrations/001_litespend_neon.sql`.
2. Deploy the `api/` serverless endpoints (e.g., to Vercel) with environment secrets:
   - `NEON_DATABASE_URL`
   - `AUTH_SECRET` (random 32+ char string)
   - `GOOGLE_CLIENT_ID`
   - `GEMINI_API_KEY` (server-side only for `/api/voice-parse`)
   - `ALLOWED_ORIGINS` (comma-separated frontend origins)
3. Copy `.env.example` to `.env` and set:
   - `EXPO_PUBLIC_NEON_API_URL`
   - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (plus iOS/Android client IDs if building native)
