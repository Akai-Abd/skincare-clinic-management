# Doctor's Pro Improvement & Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close Doctor's Pro's verified P0/P1 security, revenue-enforcement, cron-reliability, observability, performance, and repo-hygiene gaps discovered during the 2026-12-25 full codebase audit without changing working EHR UX or adding unnecessary dependencies.

**Architecture:** Reuse existing Next.js 16 App Router + Server Actions + Supabase PostgreSQL 17 primitives (`requireClinicContext`, `evaluateSubscriptionAccess`, `checkRateLimit`, `scrubPhi`, `ReminderDispatcher`, and forward-only migrations starting at `20261250`). Each task is a self-contained vertical slice with focused contract/unit tests executed via `node --test`, plus typecheck, lint, and production build checks. Because tasks touch distinct subsystems, execute them sequentially or one PR per subsystem (Enforcement, Security, Cron/DB, Ops/CI, Logging, Performance, Hygiene/Docs).

**Tech Stack:** Next.js `16.1.6`, React `19.2.3`, TypeScript `5.x` strict, Tailwind CSS `4.x`, Supabase PostgreSQL 17, Zod `4.3.6`, Node `>= 24.15.0` (`node:test` + `node:assert/strict`), Playwright `1.66.1`.

**Spec:** [Instruction.md](file:///run/media/akai/NFORCE/Doctors%20Pro/Instruction.md) (baseline verified at commit `32835db`: `tsc --noEmit` PASS, `eslint` PASS, `303/303` tests PASS across `22` files / `89` suites, `32` migrations ending at `20261249_fix_consent_rpc_chr0.sql`).

## Global Constraints

- Test runner is strictly `node --test tests/*.test.ts` (`node:test` + `node:assert/strict`); do not install Vitest or Jest.
- Do not add new npm dependencies unless strictly required and approved.
- Database migrations are strictly forward-only starting at `20261250_*.sql`; never edit migrations `20260101` → `20261249`.
- Clinical reads and CSV exports MUST remain available during `grace_read_only`, `expired`, and `suspended` subscription states — never hard-lock patient care data.
- Fail open on transient `clinic_subscriptions` lookup errors so a Supabase hiccup never blocks clinical charting.
- No PHI, secrets, tokens, or raw database/auth error objects in HTTP responses, client toasts, or structured logs.
- Do not remind or prompt about Supabase `auth_leaked_password_protection` (intentionally deferred).
- Preserve existing working architecture; do not perform unrelated refactors on monolithic files (`saas-admin.ts`, `platform-admin.ts`, `ClinicDetailClient.tsx`) inside P0/P1 hardening tasks (tracked as P2 follow-up).

## Review Focus

1. **Read-only enforcement blocking clinical reads or CSV exports** — When `canWrite === false`, all `SELECT` views, encounter reads, and CSV exports must still succeed; only mutation Server Actions return `{ success: false, error: 'Subscription is read-only...' }` (pinned in Task 1).
2. **Concurrent or repeated `POST /api/cron/reminders` runs during drift transition** — Overlapping cron executions must remain idempotent and never regress an `expired` or `suspended` subscription back to `grace_read_only` (pinned in Task 3).
3. **Missing or spoofed proxy headers on `validateCouponPublic`** — Calling `validateCouponPublic` without `x-forwarded-for`/`x-real-ip` headers must still enforce rate limiting via fallback key without throwing (pinned in Task 2).
4. **Slow or unreachable Supabase in `/api/health`** — The readiness probe must time out within `2000ms`, return HTTP `503` with `checks.database: 'unreachable'`, and leak zero hostnames, keys, or error text (pinned in Task 4).
5. **Clinician viewing truncated history on high-volume patients** — Bounding `appointments`, `treatments`, `prescriptions`, `communication_logs`, and `consent_forms` queries on `/patients/[id]` must sort newest-first and surface an explicit cap notice when `length === limit` so older records never look deleted (pinned in Task 6).

---

## File Structure Overview

- **Task 1 (P0 — Subscription Write Enforcement):**
  - Create: `src/lib/licensing/write-guard.ts`
  - Modify: `src/lib/auth/clinic-context.ts`, `src/app/(dashboard)/layout.tsx`, `src/components/app/SubscriptionBanner.tsx`
  - Modify (write actions): `src/actions/patients.ts`, `src/actions/appointments.ts`, `src/actions/encounters.ts`, `src/actions/prescriptions.ts`, `src/actions/treatments.ts`, `src/actions/invoices.ts`, `src/actions/revenue-ops.ts`, `src/actions/inventory-ledger.ts`, `src/actions/consent-forms.ts`
  - Test: `tests/subscription-write-enforcement.test.ts`
- **Task 2 (P0 — Security: Coupon Rate Limit & Portal Error Sanitization):**
  - Modify: `src/actions/subscriptions.ts`, `src/components/portal/PatientPortalClient.tsx`
  - Test: `tests/security-hardening-followup.test.ts`
- **Task 3 (P1 — Cron Reliability & Subscription Drift Persistence):**
  - Create: `supabase/migrations/20261250_subscription_drift_transition_rpc.sql`
  - Modify: `src/lib/notifications/reminder-dispatcher.ts`, `src/app/api/cron/reminders/route.ts`, `tests/db-security-integration.sql`
  - Test: `tests/cron-drift-and-dispatch.test.ts`
- **Task 4 (P1 — Health Readiness Probe & CI Smoke Checks):**
  - Modify: `src/app/api/health/route.ts`, `.github/workflows/deploy.yml`, `.gitignore`
  - Test: `tests/health-and-hygiene.test.ts`
- **Task 5 (P1 — Centralized PHI-Safe Structured Action Logging):**
  - Create: `src/lib/observability/action-log.ts`
  - Modify: `src/actions/clinic-lookups.ts`, `src/actions/invoices.ts`, `src/actions/encounters.ts`, `src/actions/prescriptions.ts`, `src/actions/treatments.ts`, `src/actions/treatment-catalog.ts`, `src/actions/storage-signed.ts`, `src/actions/consent-forms.ts`
  - Test: `tests/structured-logging.test.ts`
- **Task 6 (P1 — Dashboard & Patient Profile Query Bounds + Multi-Specialty Cleanliness):**
  - Modify: `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/patients/[id]/page.tsx`
  - Test: `tests/query-bounds-and-hygiene.test.ts`
- **Task 7 (P1 — Documentation Sync & Repository Hygiene):**
  - Modify: `README.md`, `DoctorsPro.md`, `.gitignore` (and untrack `test-results/.last-run.json`)
  - Test: `tests/docs-sync.test.ts`

---

### Task 1: Enforce Subscription Read-Only Mode Server-Side & Show Banner to All Clinic Staff

**Files:**
- Create: `src/lib/licensing/write-guard.ts`
- Modify: `src/lib/auth/clinic-context.ts`
- Modify: `src/app/(dashboard)/layout.tsx`
- Modify: `src/components/app/SubscriptionBanner.tsx`
- Modify: `src/actions/patients.ts`, `src/actions/appointments.ts`, `src/actions/encounters.ts`, `src/actions/prescriptions.ts`, `src/actions/treatments.ts`, `src/actions/invoices.ts`, `src/actions/revenue-ops.ts`, `src/actions/inventory-ledger.ts`, `src/actions/consent-forms.ts`
- Test: `tests/subscription-write-enforcement.test.ts`

**Interfaces:**
- Consumes: `evaluateSubscriptionAccess` from `src/lib/licensing/subscription-policy.ts`; `requireClinicContext` from `src/lib/auth/clinic-context.ts`.
- Produces:
  - `checkClinicWriteAllowed(supabase: SupabaseClient, clinicId: string, nowIso?: string): Promise<{ allowed: true } | { allowed: false; state: SubscriptionStatus; error: string }>` in `src/lib/licensing/write-guard.ts`.
  - `requireClinicWriteContext(permission: PermissionKey)` in `src/lib/auth/clinic-context.ts` (same return shape as `requireClinicContext`, returning `status: 403` and sanitized read-only message when `canWrite === false`).
  - `SubscriptionBanner` rendered for all clinic roles when `access.state` is `grace_read_only`, `expired`, or `suspended` (keeping pre-expiry `daysRemaining <= 7` / `trial` prompts scoped to `canManageClinic`).

- [ ] **Step 1: Write failing unit & contract tests in `tests/subscription-write-enforcement.test.ts`**

```ts
test('should block writes when subscription is grace_read_only, expired, or suspended', ...)
test('should allow writes when subscription row is missing, trial, active, or lookup errors', ...)
test('should show critical read-only banner to non-owner staff while keeping trial renewal prompt owner-only', ...)
test('should guard core mutation Server Actions with requireClinicWriteContext', ...)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/subscription-write-enforcement.test.ts`
Expected: FAIL (`src/lib/licensing/write-guard.ts` not found).

- [ ] **Step 3: Implement `checkClinicWriteAllowed`, `requireClinicWriteContext`, banner visibility, and action guards**

Create `src/lib/licensing/write-guard.ts` with `checkClinicWriteAllowed(supabase, clinicId, nowIso?)`. Read `clinic_subscriptions` (`status, expires_at`) scoped to `clinic_id` via a `service_role` client when `SUPABASE_SERVICE_ROLE_KEY` is configured (because `clinic_subscriptions` RLS restricts `SELECT` to `clinic_owner`/`clinic_admin` in `20261241`), falling back to the caller's `supabase` client when unset. Always fail open (`{ allowed: true }`) on missing row or transient query error, logging `{ level: 'error', event: 'subscription_write_check_failed', code }`. Export `requireClinicWriteContext` in `src/lib/auth/clinic-context.ts`, swap mutation actions in the 9 files listed above (keeping read-only helpers and CSV exports on `requireClinicContext`), and update `src/app/(dashboard)/layout.tsx` to fetch subscription access via `service_role` (fallback `supabase`) and render `SubscriptionBanner` to non-owner staff only when `access.state` is `grace_read_only`, `expired`, or `suspended`. Add a contract test in `tests/subscription-write-enforcement.test.ts` confirming CSV exports and `get*` read actions never call `requireClinicWriteContext`.

- [ ] **Step 4: Verify tests, typecheck, and lint**

Run: `node --test tests/subscription-write-enforcement.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS with 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/licensing/write-guard.ts src/lib/auth/clinic-context.ts "src/app/(dashboard)/layout.tsx" src/components/app/SubscriptionBanner.tsx src/actions/patients.ts src/actions/appointments.ts src/actions/encounters.ts src/actions/prescriptions.ts src/actions/treatments.ts src/actions/invoices.ts src/actions/revenue-ops.ts src/actions/inventory-ledger.ts src/actions/consent-forms.ts tests/subscription-write-enforcement.test.ts
git commit -m "Enforce subscription read-only mode server-side across mutations"
```

---

### Task 2: Rate-Limit Public Coupon Validation & Sanitize Patient Portal Errors

**Files:**
- Modify: `src/actions/subscriptions.ts`
- Modify: `src/components/portal/PatientPortalClient.tsx`
- Test: `tests/security-hardening-followup.test.ts`

**Interfaces:**
- Consumes: `checkRateLimit` from `src/lib/rate-limit.ts`; `headers` from `next/headers`.
- Produces: rate-limited `validateCouponPublic(code: string, planSlug?: string)` (`20` requests / `60s` per client IP with `'anon'` fallback), plus sanitized OTP/linking error handling in `PatientPortalClient.tsx` with zero raw `error.message` toasts or raw `console.error(..., linkRes.error)` dumps.

- [ ] **Step 1: Write failing contract tests in `tests/security-hardening-followup.test.ts`**

Assert via static/module contract checks:
- `src/actions/subscriptions.ts` imports `checkRateLimit` and calls it at the top of `validateCouponPublic` before `getServiceSupabase()`, returning `{ ok: false, error: 'Too many requests. Please wait a minute.' }` when `!rl.allowed`, and handles missing `x-forwarded-for`/`x-real-ip` headers via `'anon'` fallback.
- `src/components/portal/PatientPortalClient.tsx` does NOT pass `error.message` to `toast.error(...)` and does NOT log raw `linkRes.error` object to `console.error`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/security-hardening-followup.test.ts`
Expected: FAIL.

- [ ] **Step 3: Add rate limit to `validateCouponPublic` and sanitize `PatientPortalClient.tsx` errors**

In `src/actions/subscriptions.ts`, add `getCouponClientKey()` mirroring `getClientKey` from `src/actions/public-flows.ts` and call `checkRateLimit(key, 20, 60)` before querying `subscription_coupons`. In `src/components/portal/PatientPortalClient.tsx`, replace `toast.error(error.message)` with a generic user-friendly message (`'Could not send sign-in link. Please check your email and try again shortly.'`) and replace `console.error('Error linking patient portal records:', linkRes.error)` with a redacted code-only message.

- [ ] **Step 4: Run test, typecheck, and lint**

Run: `node --test tests/security-hardening-followup.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/actions/subscriptions.ts src/components/portal/PatientPortalClient.tsx tests/security-hardening-followup.test.ts
git commit -m "Rate-limit public coupon checks and sanitize patient portal errors"
```

---

### Task 3: Fix Silent Recall Suppression & Persist Subscription Drift Transitions in Cron

**Files:**
- Create: `supabase/migrations/20261250_subscription_drift_transition_rpc.sql`
- Modify: `src/lib/notifications/reminder-dispatcher.ts`
- Modify: `src/app/api/cron/reminders/route.ts`
- Modify: `tests/db-security-integration.sql`
- Test: `tests/cron-drift-and-dispatch.test.ts`

**Interfaces:**
- Consumes: `ReminderDispatcher`, `buildDueReminderBatch`, `findExpiringSubscriptions` in `src/lib/notifications/reminder-dispatcher.ts`.
- Produces:
  - `ReminderDispatchResult` extended with `mode: 'noop' | 'live'` and `sentRecallIds: string[]`.
  - Postgres RPC `public.transition_drifted_subscriptions(p_now TIMESTAMPTZ DEFAULT now(), p_grace_days INTEGER DEFAULT 7) RETURNS JSONB` (`SECURITY DEFINER`, `service_role`-only) returning `{ to_grace: number, to_expired: number }` idempotently.
  - `POST /api/cron/reminders` that:
    1. Calls `transition_drifted_subscriptions` and reports `driftedTransitions` in JSON + `cron_runs.metrics`.
    2. When `dispatcher.mode === 'noop'`, does **NOT** update `follow_up_recalls.status = 'reminded'` or `clinic_subscriptions.last_reminded_bucket` — instead returns `{ ok: true, mode: 'noop', pendingRecalls: ..., pendingExpiryAlerts: ..., dispatched: 0, ... }` so zero reminders are silently lost before an outbound provider is wired!

- [ ] **Step 1: Write failing tests in `tests/cron-drift-and-dispatch.test.ts` and add SQL assertions to `tests/db-security-integration.sql`**

Assert:
- `noopReminderDispatcher.dispatch(batch)` returns `{ dispatched: 0, mode: 'noop', sentRecallIds: [] }`.
- `src/app/api/cron/reminders/route.ts` only updates `follow_up_recalls` rows whose IDs are in `dispatchResult.sentRecallIds` (never marking rows `reminded` in `noop` mode) and only updates `last_reminded_bucket` when `dispatchResult.mode === 'live'`.
- `20261250_subscription_drift_transition_rpc.sql` revokes `EXECUTE` from `PUBLIC, anon, authenticated`, grants only to `service_role`, transitions `active`/`trial` with `expires_at <= p_now` → `grace_read_only`, transitions `grace_read_only` with `expires_at < p_now - make_interval(days => p_grace_days)` → `expired`, and never touches `suspended` or `expired` rows.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/cron-drift-and-dispatch.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement migration `20261250`, update `reminder-dispatcher.ts` and `route.ts`**

Keep `approve_subscription_order_atomic` compatibility intact. Handle missing RPC (`isMissingRelationError` / `42883`) gracefully in `route.ts` so deploy order between app and migration cannot break the cron endpoint.

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `node --test tests/cron-drift-and-dispatch.test.ts tests/phase2-ops-and-cron.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261250_subscription_drift_transition_rpc.sql src/lib/notifications/reminder-dispatcher.ts src/app/api/cron/reminders/route.ts tests/db-security-integration.sql tests/cron-drift-and-dispatch.test.ts
git commit -m "Persist subscription drift and stop suppressing unsent cron reminders"
```

---

### Task 4: Upgrade `/api/health` Readiness Probe & Wire Smoke Checks in CI

**Files:**
- Modify: `src/app/api/health/route.ts`
- Modify: `.github/workflows/deploy.yml`
- Test: `tests/health-and-hygiene.test.ts`

**Interfaces:**
- Produces: `GET /api/health` returning `{ status: 'ok' | 'degraded', app: string, timestamp: string, checks: { env: 'ok' | 'missing', database: 'ok' | 'unreachable' | 'skipped' } }` with HTTP `200` when healthy, `503` when env missing or DB unreachable, `AbortSignal.timeout(2000)` on the Supabase REST probe, zero leaked URLs/keys/error messages.

- [ ] **Step 1: Write failing tests in `tests/health-and-hygiene.test.ts`**

Assert:
- `GET` returns `503` with `checks.env: 'missing'` when env vars are unset.
- `GET` returns `503` with `checks.database: 'unreachable'` when `fetch` rejects or times out, without exposing the Supabase URL or error message in the JSON body.
- `GET` returns `200` with `checks: { env: 'ok', database: 'ok' }` when the probe responds with HTTP `< 500`.
- `.github/workflows/deploy.yml` stays valid and includes a `playwright` smoke step or dedicated smoke workflow gated safely on build output.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/health-and-hygiene.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement readiness probe in `src/app/api/health/route.ts` and add smoke check step in `.github/workflows/deploy.yml`**

Probe `${supabaseUrl}/auth/v1/health` with `apikey: anonKey`, `cache: 'no-store'`, and `signal: AbortSignal.timeout(2000)` (zero PHI, no `service_role` key required). In `.github/workflows/deploy.yml`, add a `Run public Playwright smoke checks` step after `npm test` (building with existing CI env, starting `npm run start` briefly in background, running `npx playwright test e2e/smoke.spec.ts` without `E2E_EMAIL`/`E2E_PASSWORD`, and stopping the server) — or only run it when `NEXT_PUBLIC_SUPABASE_URL` is available in workflow env.

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `node --test tests/health-and-hygiene.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/health/route.ts .github/workflows/deploy.yml tests/health-and-hygiene.test.ts
git commit -m "Add DB reachability probe to health endpoint and CI smoke check"
```

---

### Task 5: Centralize PHI-Safe Structured Action Logging

**Files:**
- Create: `src/lib/observability/action-log.ts`
- Modify: `src/actions/clinic-lookups.ts`, `src/actions/invoices.ts`, `src/actions/encounters.ts`, `src/actions/prescriptions.ts`, `src/actions/treatments.ts`, `src/actions/treatment-catalog.ts`, `src/actions/storage-signed.ts`, `src/actions/consent-forms.ts`
- Test: `tests/structured-logging.test.ts`

**Interfaces:**
- Produces: `logActionError(event: string, error?: { code?: string | null } | unknown): void` emitting single-line JSON `{ level: 'error', event, code }` — never logging raw Supabase error objects, `details`, `hint`, or `message` strings that could carry PHI/schema info.

- [ ] **Step 1: Write failing tests in `tests/structured-logging.test.ts`**

Assert:
- `logActionError('test_event', { code: '23505', message: 'patient@example.com duplicate', details: 'secret' })` prints JSON containing `level: 'error'`, `event: 'test_event'`, `code: '23505'` and does **NOT** contain `patient@example.com` or `secret`.
- None of the 8 migrated action files pass raw `error`/`rpcError`/`fetchError`/`uploadError`/`updateError` objects directly to `console.error(...)`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/structured-logging.test.ts`
Expected: FAIL.

- [ ] **Step 3: Create `src/lib/observability/action-log.ts` and replace raw `console.error` calls across the 8 action files**

Keep all existing user-facing sanitized return messages unchanged.

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `node --test tests/structured-logging.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/observability/action-log.ts src/actions/clinic-lookups.ts src/actions/invoices.ts src/actions/encounters.ts src/actions/prescriptions.ts src/actions/treatments.ts src/actions/treatment-catalog.ts src/actions/storage-signed.ts src/actions/consent-forms.ts tests/structured-logging.test.ts
git commit -m "Centralize PHI-safe structured error logging in server actions"
```

---

### Task 6: Bound Dashboard & Patient Profile Queries and Remove Legacy `skin_concern` Select

**Files:**
- Modify: `src/app/(dashboard)/dashboard/page.tsx`
- Modify: `src/app/(dashboard)/patients/[id]/page.tsx`
- Test: `tests/query-bounds-and-hygiene.test.ts`

**Interfaces:**
- Consumes: existing `DashboardCharts` and patient tab components (preserve props; pass clean typed data).
- Produces:
  - Bounded `.limit(1000)` on `dashboard/page.tsx` window queries (`treatments`, `appointments`, `patients`), explicit removal of legacy `skin_concern` column from `.select(...)`, and corrected timezone comment matching `ctx.clinic.timezone`.
  - Bounded `.limit(100)` on each of the 5 history queries on `patients/[id]/page.tsx` (`appointments`, `treatments`, `prescriptions`, `communication_logs`, `consent_forms`), ordered descending, with a subtle UI caption whenever a list hits `100` rows (`Showing latest 100 records`).

- [ ] **Step 1: Write failing contract tests in `tests/query-bounds-and-hygiene.test.ts`**

Assert:
- `src/app/(dashboard)/dashboard/page.tsx` does not select `skin_concern`, applies `.limit(` on `treatments`, `appointments`, and `patients` array queries, and does not hardcode `Asia/Kolkata` in the sparkline comment.
- `src/app/(dashboard)/patients/[id]/page.tsx` applies `.limit(100)` to `appointments`, `treatments`, `prescriptions`, `communication_logs`, and `consent_forms` queries and renders a `Showing latest 100` notice when capped.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/query-bounds-and-hygiene.test.ts`
Expected: FAIL.

- [ ] **Step 3: Apply query bounds, remove `skin_concern` from dashboard select (verify `DashboardCharts`/`TopTreatmentsChart` still work cleanly), and add cap notices on patient chart**

Remove `skin_concern` from the `.select(...)` string in `src/app/(dashboard)/dashboard/page.tsx:54` (`DashboardCharts.tsx` and `TopTreatmentsChart.tsx` already use `treatment_name` only). Add `.limit(1000)` to the three dashboard window queries and `.limit(100)` to the five patient history queries, rendering `Showing latest 100 records` beneath any tab list whose length equals `100`.

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `node --test tests/query-bounds-and-hygiene.test.ts tests/dashboard-no-revenue.test.ts && npx tsc --noEmit && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(dashboard)/dashboard/page.tsx" "src/app/(dashboard)/patients/[id]/page.tsx" tests/query-bounds-and-hygiene.test.ts
git commit -m "Bound dashboard and patient profile queries and drop legacy column select"
```

---

### Task 7: Sync `README.md` / `DoctorsPro.md` Counts & Clean Tracked Artifacts

**Files:**
- Modify: `README.md`
- Modify: `DoctorsPro.md`
- Modify: `.gitignore`
- Remove from git index: `test-results/.last-run.json`
- Test: `tests/docs-sync.test.ts`

**Interfaces:**
- Produces: accurate README migration count (`32`, ending at `20261249_fix_consent_rpc_chr0.sql` — or `33` / `20261250` after Task 3!), accurate test count (`node --test` output), `.gitignore` entry for `test-results/`, and clean git index without Playwright cache files.

- [ ] **Step 1: Write failing contract test in `tests/docs-sync.test.ts`**

Assert:
- `README.md` references the exact number of `supabase/migrations/*.sql` files on disk and the latest migration filename.
- `.gitignore` contains `test-results/`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/docs-sync.test.ts`
Expected: FAIL (`README.md` lists 27 migrations ending at `20261244`, `.gitignore` missing `test-results/`).

- [ ] **Step 3: Update `README.md`, `DoctorsPro.md`, `.gitignore`, and untrack `test-results/.last-run.json`**

Run `npm test` after Tasks 1–6 to capture exact test/suite/file counts before updating `README.md`. Ask the user before deleting/removing the untracked-purpose root file `'Delete user,clinic,data'` (do NOT delete it unilaterally). Also recommend compressing `public/logo.png` (currently `403 KB`) as a quick manual asset optimization.

- [ ] **Step 4: Run full verification suite**

Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
Expected: All pass with 0 errors.

- [ ] **Step 5: Commit**

```bash
git rm --cached test-results/.last-run.json
git add README.md DoctorsPro.md .gitignore tests/docs-sync.test.ts
git commit -m "Sync docs with live migration/test counts and ignore test-results"
```

---

## Deferred P2 / P3 Follow-Up Plans (Out of Scope for This Plan)

- **P2 — Real Outbound Notification Provider:** Plug a real WhatsApp Business Cloud API / SMS / Resend email adapter into `ReminderDispatcher` so `POST /api/cron/reminders` flips from `mode: 'noop'` to `mode: 'live'`.
- **P2 — Modularize Monolithic Admin & Clinical Files:** Split `src/actions/saas-admin.ts` (`2,333` lines), `src/components/admin/ClinicDetailClient.tsx` (`1,781` lines), `src/actions/platform-admin.ts` (`1,722` lines), `src/components/admin/GovernanceSettingsClient.tsx` (`1,513` lines), and `src/components/patients/PatientClinicalRecords.tsx` (`1,475` lines) by domain tab/responsibility.
- **P2 — Dashboard RPC Aggregation & Asset Compression:** Replace row-scanning dashboard KPI/sparkline logic with a single Postgres aggregate RPC (`get_clinic_dashboard_summary`), and compress `public/logo.png` (`403 KB`) to WebP/optimized PNG.
- **P2 — Patient Chart Tab Pagination:** Add server-side cursor/page controls to `/patients/[id]` tabs once a patient exceeds `100` records.
- **P2 — Complete `subscription_orders` UTR Duplicate Check:** Replace truncated client-side UTR occurrence scan (`admin_utr_duplicate_check_truncated` in `src/actions/platform-admin.ts:428`) with a Postgres `GROUP BY upper(btrim(utr_number)) HAVING count(*) > 1` RPC.
- **P3 — Product Growth Ideas:** Automated post-visit WhatsApp feedback survey, ABDM / FHIR health-record interoperability prep, GST GSTR-1 invoice summary export, multi-branch stock transfer workflow, and doctor appointment slot utilization analytics.
