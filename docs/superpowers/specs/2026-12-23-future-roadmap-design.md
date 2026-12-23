# Doctor's Pro — Future Roadmap Design

**Date:** 2026-12-23
**Status:** Approved (approach & scope confirmed by project owner)
**Version Baseline:** `v1.0.0` (22 migrations: `20260101` → `20261239`, 106/106 tests passing across 31 suites)

## 1. Intent & Why

Doctor's Pro already ships a hardened multi-tenant EHR core, 9-role RBAC, 20 specialty packs, public tokenized flows, a magic-link patient portal, mobile responsiveness, a public landing page at `/`, and 7 public legal/guide pages. Several backend actions, database tables, and operational hooks were built ahead of their UI and automation layers.

This roadmap closes those existing gaps in three independently shippable phases—without rewriting working modules or churning the Next.js 16 + Supabase stack—so live clinics get complete clinical tooling first, dependable production automation and observability second, and revenue/inventory/extensibility tools third.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Phase 1 — Core Clinical Polish & Doc Sync:** Wire the 4 existing clinical Server Actions (`saveDentalChartEntry`, `saveImmunization`, `savePregnancy`, `issueMedicalCertificate`) to real UI screens, add ICD-10 search backed by `code_catalog`, add referral issuance backed by `referrals`, and update `DoctorsPro.md` and `README.md` to match the live repo state.
- **Phase 2 — Production Operations & Automation:** Add an authenticated cron endpoint for due follow-up recall and appointment reminders (`CRON_SECRET`), integrate error tracking using the existing `sentryBeforeSendPhiScrubber`, and establish automated browser smoke checks for critical user flows.
- **Phase 3 — Revenue, Inventory & Extensibility:** Build Server Actions and UI on top of existing tables (`packages`, `patient_packages`, `payments`, `insurance_claims`, `inventory_movements`, `anc_visits`, `custom_form_definitions`) plus a forward-only RLS alignment migration where legacy Phase 4–6 policies diverge from `20261238_align_rbac_defaults.sql`.

### Non-Goals
- Native mobile apps (iOS / Android).
- Third-party payment gateway integration (Stripe / Razorpay checkout).
- Rewriting existing working core EHR modules, landing pages, or authentication flows.
- Automated outbound SMS/WhatsApp BSP sending inside Phase 2 (Phase 2 prepares reminder queues/state & audit hooks; actual paid messaging provider integration is deferred until vendor selection).

### Anti-Goals (Failure Modes to Avoid)
- Shipping UI mutations that bypass `requireClinicContext(permission)` or conflict with `20261238_align_rbac_defaults.sql` RBAC boundaries (for example, allowing `doctor` to write invoices/payments).
- Leaking PHI, secrets, or raw database error strings into Sentry events, logs, cron responses, or client error messages.
- Introducing non-atomic balance or stock mutations (for example, recording a payment or consuming a package session without updating totals/status inside a PostgreSQL transaction/RPC).
- Leaving documentation (`DoctorsPro.md`, `README.md`) out of sync with actual routes, migration count, and test count.

## 3. Constraints

- **Stack:** Next.js `16.1.6` (App Router, Turbopack), React `19.2.3`, TypeScript `5.x` strict, Tailwind CSS `4.x`, shadcn/ui, Supabase PostgreSQL 17, Zod `4.3.6`.
- **Runtime & Tests:** Node.js `>= 24.15.0` using native `node --test tests/*.test.ts` (`node:test` + `node:assert/strict`); do not introduce Vitest or Jest.
- **Database Changes:** Forward-only migrations after `20261239_backfill_missing_hardening.sql`. Never modify existing migration files. Reconcile `tests/db-security-integration.sql` for any new RPCs or RLS policies.
- **Security & Privacy:** All Server Actions guard via `requireClinicContext(permission)`, validate input with Zod, sanitize database errors, and call `logAuditEvent`. All new public/cron paths must be explicitly allowlisted in `src/lib/supabase/middleware.ts` and fail closed when secrets are missing.
- **Dependencies:** Prefer existing dependencies. Only add `@sentry/nextjs` in Phase 2 (and Playwright in devDependencies only for smoke tests). No payment gateway or native wrappers.

## 4. Approaches Considered

1. **Feature-by-feature ad-hoc backlog** — Build whichever screen feels most urgent next without sequencing dependencies. *Tradeoff:* Fastest to start one screen, but risks leaving operations (cron/monitoring) and RBAC drift unaddressed while expanding surface area.
2. **SaaS monetization & multi-branch expansion first** — Prioritize subscription billing, clinic quotas, and enterprise org controls before wiring existing specialty/clinical tables. *Tradeoff:* Unlocks self-serve SaaS revenue earlier, but leaves already-built clinical actions unused and delays real-clinic reliability.
3. **3-Phase Sequential Roadmap: Wired-Gap → Production Ops → Revenue/Extensibility *(Selected)*** — First finish the clinical tools already built partway in the backend and sync docs; second harden production operations with scheduled reminders, PHI-scrubbed error tracking, and browser smoke checks; third layer revenue, inventory ledger, ANC visits, and custom forms on top of the existing schema. *Tradeoff:* Defers SaaS subscription billing, but delivers the highest clinical reliability and ROI per line of code while keeping every phase independently shippable.

## 5. Approved Design & Builder Calls

### Approved by Project Owner
- The 3-phase sequence above (Phase 1 → Phase 2 → Phase 3) on the existing Next.js + Supabase stack.
- Explicit non-goals: no native mobile apps, no third-party payment gateway integration, no rewrites of working modules.
- Each phase ships independently with tests and forward-only migrations only where required.

### Builder Calls (can be adjusted during review)
- **Navigation & placement:** Surface dental charting, immunizations, pregnancy/ANC tracking, medical certificates, and referrals inside the existing patient chart (`src/app/(dashboard)/patients/[id]/page.tsx`) as a clean "Clinical Records" section/tab plus inline hooks in `EncounterWorkspaceClient.tsx` / `SpecialtyWidgetHost.tsx`, rather than adding 5 new top-level sidebar items. Top-level sidebar additions are reserved only for genuinely cross-patient workbenches (e.g., `/billing` tabs for Packages & Claims, and `/medicines` tab for Stock Ledger, plus `/settings/forms` or `/settings` tab for Custom Forms).
- **Cron endpoint security:** Expose `POST /api/cron/reminders` (allowlisted past cookie auth in `src/lib/supabase/middleware.ts`, authenticated exclusively via constant-time `crypto.timingSafeEqual` check on `Authorization: Bearer <CRON_SECRET>`). It queries overdue/due `follow_up_recalls` and upcoming `appointments`, marks reminders idempotently without exposing PHI in the HTTP response (returns aggregate counts only), and writes structured audit logs. Because outbound SMS/WhatsApp BSP isn't selected yet, it tracks due reminder state + renders queue counts and supports an optional pluggable notification dispatcher interface.
- **Database RBAC alignment migration (`20261240`):** Before shipping Phase 3 payment/package/claim writes, align `payments` RLS in PostgreSQL with `20261238_align_rbac_defaults.sql` (remove `doctor` from `payments` write policies while keeping `billing:read` `SELECT`), add atomic RPCs `record_invoice_payment_atomic`, `consume_patient_package_session_atomic`, and `record_inventory_movement_atomic` so multi-row balance/session/stock updates cannot drift under concurrent requests.
- **Error tracking:** Install `@sentry/nextjs` in Phase 2, guard initialization behind `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`, pass `sentryBeforeSendPhiScrubber` from `src/lib/observability/phi-scrub.ts` into `beforeSend`, and update CSP `connect-src` in `src/lib/supabase/middleware.ts` only when a DSN origin is configured.
- **Medical certificate verification:** Keep certificates printable and stored with their existing 128-bit `verification_code` in Phase 1; public `/cert/verify/[code]` zero-PHI verification is deferred as an optional small follow-up.

## 6. What's Left to the Builder

- Exact visual layout of tabs/dialogs using existing shadcn/ui primitives (`Card`, `Tabs`, `Dialog`, `Select`, `Table`, `Badge`, `Button`) and mobile-responsive rules established in the mobile optimization spec.
- Seeded ICD-10 expansion beyond the 27 existing rows in `code_catalog` if clinics request deeper code sets.
- Choice of external messaging vendor (Meta WhatsApp Cloud API, Gupshup, Twilio, Resend) to plug into Phase 2's reminder dispatcher interface later.
- Scheduling trigger configuration (Vercel Cron in `vercel.json` vs GitHub Actions scheduled workflow) using the existing `CRON_SECRET`.
