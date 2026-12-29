# MealMate AI

AI-powered meal planning app: personalised 7-day meal plans, recipes, automatic grocery lists and an AI food assistant. Express API + Vite React SPA.

## Quick start

```bash
npm install
npm run build      # builds the client into dist/
npm start          # serves API + built client on PORT (default 3000, 0.0.0.0)
npm test           # API + planner regression tests (node --test)
```

## How it works without paid keys

- **Meal planning**: `server/planner.js` is a deterministic, allergy- and diet-aware engine that filters recipes by profile, scores them against calorie/macro targets and budget, and adds randomized, usage-aware variety. Generate a new plan any time for a fresh week.
- **AI assistant**: uses `OPENAI_API_KEY` (or `AI_API_KEY`) when configured for free-form chat; plan edits still work through the built-in intent parser (swap meal, cheaper, high-protein, pantry recipes).
- **Nutrition**: all calories, macros and shopping costs are estimates, labelled as such in the UI.

## Data & persistence

- Default: JSON file store (`data/db.json`, or `MEALMATE_DATA_FILE`). On ephemeral hosting this resets when the app restarts.
- Supabase / Postgres: connect Supabase in AppJet Settings → Supabase (or set `DATABASE_URL` + `SUPABASE_DB_CA_CERT`). The server auto-creates tables from `server/store/pgStore.js`; `supabase/schema.sql` mirrors that schema for manual review.

## Environment variables

See `.env.example`. All are optional; `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` enable the subscription page checkout and are intentionally disabled otherwise. On AppJet these are set in Settings → Environment variables.

## Server-rendered shell

Public routes (`/`, `/signup`, `/login`) return meaningful HTML from the server (see `renderShell` in `server/app.js`) so crawlers and link previews work; React replaces it on mount.

## Project layout

- `server/` — Express app (`app.js`), auth, planner, recipes, stores (`jsonStore`, `pgStore`)
- `src/` — React SPA pages (landing, auth, onboarding, dashboard, planner, recipes, grocery, assistant, subscription, settings)
- `public/images/` — recipe photography
