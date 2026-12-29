# MealMate AI — Production Launch Readiness

This document records what is implemented for a real launch, what is intentionally still disabled, and what must be completed by the business owner before accepting paying customers. Nothing in this document should be read as legal, tax or financial advice; obtain professional advice for your jurisdiction (the app prices in **AUD**).

## Current status

### Implemented and covered by automated tests

- **Accounts and sessions** — email/password signup and login, bcrypt password hashing, random 256-bit session tokens, HttpOnly/SameSite=Lax cookies (Secure automatically on HTTPS, `COOKIE_SECURE=false` only for plain-HTTP local tests), expiry and logout revocation.
- **All user data has a persistent schema** — Postgres/Supabase tables for users, sessions, profiles (onboarding + settings), meal plans, favourites, grocery checks, assistant messages and subscriptions. `server/store/pgStore.js` auto-applies the schema; `supabase/schema.sql` is the reviewable copy.
- **Tenant isolation** — every plan lookup, update, delete and grocery toggle includes the authenticated `user_id`; profile, favourites, messages and subscriptions are keyed by the authenticated user. Foreign keys cascade on account deletion. Regression tests verify one account cannot read or mutate another account's data.
- **Defense-in-depth in Supabase** — Row Level Security is enabled, with no permissive policies, on all `mm_*` tables. The browser never talks to the database directly; only the Node server connects using the server-side connection string. Keep database credentials server-side only.
- **Subscription integrity constraints** — unique partial index on `stripe_subscription_id`, stripe customer lookup index, `cancel_at_period_end` persisted.
- **Connection-failure handling** — a failed runtime database connection returns `503 database_unavailable` (fail closed, no fake success) and `/api/health` reports `503` with `status: "degraded"`. Recovery clears the unavailable state on the next successful store operation. If Postgres cannot be reached at startup, the server stays up on the JSON fallback and marks the store degraded.
- **JSON fallback preserved** — with no `DATABASE_URL`, the app runs on `data/db.json` (or `MEALMATE_DATA_FILE`). `/api/health` explicitly reports `database.persistent: false`, `database.fallbackActive: true`, `database.degraded: true`, and a `fallbackReason`. Runtime file-write failure returns `503 database_unavailable`, not a false success.
- **Stripe billing prepared but disabled** — checkout returns `503 payments_not_configured` until both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are configured. Prices are **$9.99 AUD/month** (`999` cents, recurring `month`) and **$79.99 AUD/year** (`7999` cents, recurring `year`). Checkout creates a subscription session tied to the user; confirmation verifies session ownership, completion, payment status and the Stripe subscription owner; cancellation sets `cancel_at_period_end`; the signed webhook is the entitlement source of truth. Only `active` and `trialing` with an unexpired period grant Premium. Invalid, unpaid, cross-account and stale webhook events do not grant or overwrite entitlement. `provider_error` is returned when Stripe is unavailable, without granting access.
- **Security headers and request hygiene** — Helmet-style headers including CSP, `X-Content-Type-Options`, `X-Frame-Options` and HSTS on HTTPS; `/api` responses are `Cache-Control: no-store`; state-changing API requests from a foreign browser `Origin` are rejected with `403`; JSON bodies are size-limited; authentication endpoints are rate-limited; error responses do not leak stack traces.
- **Server-rendered public shell** — `/`, `/signup`, `/login` return meaningful HTML for crawlers and link previews.

### Still requires owner input or external setup

1. **Connect the production database (required before accepting real customers).** The Supabase integration has not yet been linked to this branch. In AppJet: **Settings → Supabase → Verify database connection**. The server reads the server-managed `DATABASE_URL` (IPv4 session pooler, port 5432) and optional `SUPABASE_DB_CA_CERT` with strict TLS. If your deployment does not inject `DATABASE_URL`, set it in **Settings → Environment variables**; never put database credentials in source or chat. On first boot the schema is created automatically. Confirm `/api/health` reports `store: "postgres"`, `database.persistent: true`, `database.fallbackActive: false`, `database.degraded: false`.
2. **Do not rely on the JSON fallback in production.** AppJet's Free plan has no persistent disk, so the fallback file is wiped on restart/redeploy. Use Supabase/Postgres. If you prefer a persistent disk instead, that requires the Starter ($5/month) or Pro plan in **Settings → Billing**. Custom domains are also paid features.
3. **Stripe account and credentials (required before charging cards).** Create/verify your Stripe account for Australia and AUD charges. In AppJet **Settings → Environment variables**, set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `APP_URL` (the public HTTPS origin). In Stripe, add a webhook endpoint pointing to `https://<your-domain>/api/billing/webhook` and enable at minimum:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   Copy the signing secret into `STRIPE_WEBHOOK_SECRET`. Do not enable checkout until the webhook secret is set; the app intentionally refuses checkout without it.
4. **Legal and policy pages.** Add reviewed Privacy Policy, Terms of Service, Refund/Cancellation Policy, allergen/nutrition disclaimer and contact/support details to the public site. Required considerations include: what personal data and health/dietary preferences you collect and why; lawful basis and consent; storage location and international transfers (Supabase/Stripe/AppJet regions); retention and deletion; cookies and analytics; account deletion/export; email communications; Australian Privacy Principles and Australian Consumer Law; and billing/tax/GST invoicing obligations. The app currently stores dietary preferences and allergies — treat these as sensitive information and limit access accordingly.
5. **Transactional email and account lifecycle.** There is currently no email verification, password-reset-by-email, receipt email or account-deletion UI. Choose an email provider (for example Resend/Postmark/SES), add verified sending domains and add those flows before a broad public launch. Until then, provide a monitored support channel for password resets/deletion requests. Email sending is not configured in the app.
6. **Support, monitoring, backups and incident response.** Set up uptime monitoring that checks `/api/health` and alerts on **either** HTTP 503 **or** `database.degraded: true` / `database.persistent: false` (the file fallback can return HTTP 200 while non-persistent). Confirm your Supabase plan includes backups/PITR and actually test a restore. Define who is paged, how payment/webhook failures are retried, and a privacy incident response contact. Do not treat health HTTP 200 alone as production readiness.
7. **Abuse and capacity controls.** The built-in rate limiter is in-memory per process, so it resets on restart and does not coordinate across instances. For paid traffic, add edge/WAF rate limiting and account lockout/credential-stuffing protection (for example Cloudflare or platform controls), and monitor AI/provider and email spend. AppJet hosting is intended for development/testing; for large production scale use https://qoddi.com with the `appjet` branch, or an equivalent production host, with a process/manager sized to your capacity needs.
8. **Business and tax setup.** Register/confirm business entity, ABN/GST treatment, Stripe merchant statement descriptor, invoices/receipts, refunds, chargebacks and customer support SLAs. These are business decisions, not code.

## Services and cost expectations

| Service | Current cost | Needed for |
| --- | --- | --- |
| AppJet hosting | Existing plan (Free currently) | Serving the app; Free has no persistent disk/custom domain |
| Supabase | Free tier may be enough to start; paid plan likely needed for production backups/limits | Permanent Postgres database, backups, RLS-protected storage |
| Stripe | Per-transaction fees per Stripe's current Australian pricing | Subscription checkout, recurring billing, webhooks |
| Domain | Registration fee if you want a custom domain | Branded HTTPS URL (custom domains require AppJet Starter/Pro or external DNS setup depending on host) |
| Transactional email | Usually free tier, then usage-based | Verification/reset/receipts if added |
| Optional AI provider (`OPENAI_API_KEY`/`AI_API_KEY`) | Usage-based; optional | Free-form assistant replies; built-in planner works without it |
| Legal/tax advice | Professional fees | Privacy/terms/consumer-law/tax compliance |

No paid AI key is required for launch; the built-in planner remains the fallback. Do not add a paid service unless you choose to.

## Stripe integration notes

- Checkout uses inline `price_data` with `currency: "aud"`, `unit_amount` 999/7999 and recurring month/year. You do not need to pre-create Stripe Prices, but creating them in Stripe and using Price IDs is a reasonable production hardening step if you want immutable pricing/audit history.
- `POST /api/billing/checkout` requires an authenticated session and returns `{ url }`. It returns `503 payments_not_configured` until both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` exist in the app environment, and `502 provider_error` if Stripe fails.
- `GET /api/billing/confirm?session_id=...` verifies the Stripe session belongs to the signed-in user, is complete/paid (unless trialing), and that the subscription belongs to that user. It never trusts client-supplied plan/entitlement values.
- `POST /api/billing/cancel` calls Stripe `subscriptions.update(..., { cancel_at_period_end: true })`; access remains until the paid period ends. Stripe failures return `502 provider_error` and leave local state unchanged.
- `POST /api/billing/webhook` requires raw-body signature verification. Without configured Stripe it returns `503`; invalid signatures return `400 invalid_signature`. Event handling is idempotent and refuses to attach an existing Stripe subscription to a different user, to grant on unpaid checkout, or to let a stale subscription event overwrite a newer one.
- Test in Stripe test mode first: successful subscription, 3DS/authentication-required card, declined card, delayed payment methods, cancellation, failed recurring payment (`past_due`), and webhook replay. Then verify a real low-value live transaction and refund before announcing launch.

## Security and privacy checklist at launch

- [ ] Database connected, schema applied, `/api/health` persistent and not degraded.
- [ ] Database password/pooler URL and Stripe secrets stored only in hosting environment variables; repository has no secrets; rotate any credential that was ever shared in chat/logs.
- [ ] HTTPS only; `COOKIE_SECURE` not forced false in production; HSTS observed on live URL.
- [ ] `APP_URL` is the canonical HTTPS origin and Stripe redirect URLs stay on that origin.
- [ ] Stripe live webhook endpoint registered with the correct signing secret; test-mode keys are not in the live app.
- [ ] Privacy Policy, Terms, Refund/Cancellation Policy, allergen/nutrition disclaimer and contact page published.
- [ ] Account deletion/export and password reset pathway available (automated or monitored support process).
- [ ] Backups enabled and restore tested; retention and access policy documented.
- [ ] Monitoring alerts on health 503 and degraded/non-persistent database.
- [ ] Supabase dashboard access restricted (MFA), direct table grants reviewed; RLS remains enabled with no permissive policies for anon/authenticated roles.
- [ ] Australian privacy/consumer-law/tax review completed for your business.
- [ ] Incident response contact and process documented.

## Verification scope and known limits

Automated tests (`npm test`) exercise the JSON store, API behavior, tenant isolation, fallback/health metadata, runtime outage handling, Stripe checkout/confirm/cancel with a fake provider, and signed webhook logic using local cryptographic signatures. They do **not** prove a live Supabase connection, live Stripe credentials/webhook delivery, real card charging, browser UI flows, or production backup/restore. The live Supabase and Stripe checks remain blocked until the owner supplies the connection and credentials above. Browser and build verification are run separately during delivery.
