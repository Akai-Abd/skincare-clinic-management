# Doctor's Pro Future Roadmap Implementation Plan

> **Status:** Shipped — verified against the repository on 2026-12-23 (all 35 planned files across Phases 1–4 exist). Historical task checkboxes are preserved as authored.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close Doctor's Pro's wired-gap and launch SaaS growth across four independently shippable phases: (1) core clinical UI wiring & doc sync, (2) production cron automation, PHI-scrubbed error tracking & smoke tests, (3) atomic billing/packages/claims, inventory ledger, ANC visits & custom form builder, and (4) public `/#pricing`, `/pricing`, `/faq`, direct UPI/UTR payments, ECDSA-signed license/subscription activation, operator approval console & expiry reminders.

**Architecture:** Reuse the existing Next.js 16 App Router + Server Actions + Supabase PostgreSQL 17 architecture (`requireClinicContext`, Zod, `logAuditEvent`, `PublicInfoShell`, `src/lib/public-pages.ts`, `src/lib/whatsapp.ts`, native `node:crypto`, forward-only migrations). Each phase is an independent vertical slice ending with unit/contract tests (`node --test`), typecheck, lint, and production build. Because the four phases are independent subsystems, execute one phase at a time (or split a phase into its own PR/branch).

**Tech Stack:** Next.js `16.1.6`, React `19.2.3`, TypeScript `5.x` strict, Tailwind CSS `4.x`, shadcn/ui, Supabase PostgreSQL 17, Zod `4.3.6`, Node `>= 24.15.0` (`node:test`), plus `@sentry/nextjs` (Phase 2) and `@playwright/test` devDependency (Phase 2).

**Spec:** [2026-12-23-future-roadmap-design.md](file:///media/akai/NFORCE/Doctors%20Pro/docs/superpowers/specs/2026-12-23-future-roadmap-design.md)

## Global Constraints

- Test runner is strictly `node --test tests/*.test.ts` (`node:test` + `node:assert/strict`); do not install Vitest or Jest.
- All Server Actions must guard with `requireClinicContext(permission)` matching `src/lib/auth/permissions.ts`, validate with Zod, sanitize DB errors (never return raw `error.message`), and call `logAuditEvent`.
- Database migrations are strictly forward-only starting at `20261240_*.sql`; never edit migrations `20260101` → `20261239`.
- RBAC parity with `20261238_align_rbac_defaults.sql`: `doctor` has `billing:read` only (no invoice/payment writes).
- No PHI, secrets, or raw error stacks in Sentry events, structured logs, or HTTP responses from cron/public routes.
- Non-goals: no native mobile apps, no third-party payment gateway integration, no rewrites of working core EHR modules.
- Do not add unrelated top-level sidebar clutter; prefer patient chart tabs and existing `/billing`, `/medicines`, and `/settings` surfaces.

## Review Focus

1. **Cross-tenant IDs in new Server Actions** — Supplying another clinic's `patient_id`, `pregnancy_id`, `invoice_id`, `package_id`, or `medicine_id` must be rejected by both scoped queries (`eq('clinic_id', ...)`) and DB FK triggers, returning a generic sanitized error (pinned in Tasks 2, 7, 8, 9).
2. **Unauthorized `doctor` write on `payments` / `insurance_claims` / `patient_packages`** — A `doctor` calling financial mutation actions or hitting Postgres RLS directly must fail with permission denied while still succeeding on read queries (pinned in Tasks 6, 7).
3. **Cron endpoint missing/wrong `CRON_SECRET` or double-run same day** — `POST /api/cron/reminders` with unset `CRON_SECRET` returns `503`; wrong/missing bearer token returns `401`; repeating the call on the same day does not re-remind already-reminded rows or leak patient names/phones in the response (pinned in Task 4).
4. **Concurrent or negative split payments / package session over-consumption / negative stock** — Overpaying past invoice balance (without `is_refund`), consuming a session when `sessions_used >= sessions_total` or `status !== 'active'`, or dispensing more stock than available must fail atomically with zero partial writes (pinned in Tasks 6, 7, 8).
5. **Custom form definition XSS / invalid field schema** — Creating a custom form with unsupported field types, duplicate keys, empty options for `select`, or prototype-polluting keys (`__proto__`, `constructor`, `prototype`) must be rejected by Zod validation before save and safely rendered as React text (pinned in Task 10).
6. **SaaS pricing/coupon tampering & duplicate UTR replay** — Submitting modified client prices, expired/maxed coupons, or an already-used `utr_number` must be rejected server-side / by unique constraint in PostgreSQL (pinned in Tasks 11, 13, 14).
7. **Clinic owner self-approval / forged license key / hard lockout** — A `clinic_owner` must never be able to approve their own `subscription_orders` row, insert `clinic_licenses`, or tamper with an ECDSA-signed key payload; an expired clinic must degrade to read-only grace mode keeping clinical reads and CSV exports intact (pinned in Tasks 11, 12, 14, 15).

---

## File Structure Overview

- **Phase 1 (Core Clinical Polish & Doc Sync):**
  - Modify: `src/actions/clinical.ts` (add `searchCodeCatalog`, `createReferral`, `updateReferralStatus`, `getPatientClinicalRecords`)
  - Create: `src/components/patients/PatientClinicalRecords.tsx` (tabs/cards for Dental Chart, Immunizations, Pregnancies, Certificates, Referrals)
  - Create: `src/components/encounters/IcdCodeSearch.tsx` (debounced `code_catalog` lookup calling `addCondition`)
  - Modify: `src/app/(dashboard)/patients/[id]/page.tsx` (wire `PatientClinicalRecords` tab)
  - Modify: `src/components/encounters/EncounterWorkspaceClient.tsx` (add `IcdCodeSearch` + quick Referral & Certificate actions)
  - Modify: `DoctorsPro.md`, `README.md` (sync migration count, test count, `/` landing route, and newly wired features)
  - Test: `tests/phase1-clinical-wiring.test.ts`
- **Phase 2 (Production Operations, Automation & Smoke):**
  - Create: `src/lib/notifications/reminder-dispatcher.ts` (pure due-reminder planner + pluggable dispatcher interface)
  - Create: `src/app/api/cron/reminders/route.ts` (constant-time `CRON_SECRET` guard, idempotent recall/appointment marking, aggregate JSON response)
  - Modify: `src/lib/supabase/middleware.ts` (allowlist `/api/cron/reminders` past cookie redirect; allow Sentry ingest host in CSP `connect-src` when `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` is set)
  - Create: `src/instrumentation.ts`, `sentry.client.config.ts`, `sentry.server.config.ts` (using existing `sentryBeforeSendPhiScrubber`)
  - Create: `vercel.json` (daily cron schedule targeting `/api/cron/reminders`)
  - Create: `e2e/smoke.spec.ts` + `playwright.config.ts` (smoke tests for `/`, `/login`, `/rx/verify`, `/book`, and authenticated core flow behind env creds)
  - Test: `tests/phase2-ops-and-cron.test.ts`
- **Phase 3 (Revenue, Inventory & Extensibility):**
  - Create: `supabase/migrations/20261240_phase3_ops_rpcs_and_rls.sql` (align `payments` RLS with `20261238`, add `record_invoice_payment_atomic`, `consume_patient_package_session_atomic`, `record_inventory_movement_atomic`, tighten `inventory_movements` append-only trigger if missing)
  - Modify: `tests/db-security-integration.sql` (test new RLS & atomic RPCs)
  - Create: `src/actions/revenue-ops.ts` (`recordInvoicePayment`, `createPackage`, `assignPatientPackage`, `consumePatientPackageSession`, `createInsuranceClaim`, `updateInsuranceClaimStatus`)
  - Create: `src/actions/inventory-ledger.ts` (`recordInventoryMovement`, `getInventoryMovements`)
  - Create: `src/actions/anc-visits.ts` (`saveAncVisit`, `getPregnancyAncVisits`)
  - Create: `src/actions/custom-forms.ts` (`saveCustomFormDefinition`, `toggleCustomFormActive`, `getCustomFormDefinitions`)
  - Create: `src/components/billing/PaymentsPanel.tsx`, `src/components/billing/PackagesPanel.tsx`, `src/components/billing/InsuranceClaimsPanel.tsx`
  - Modify: `src/app/(dashboard)/billing/page.tsx` and `src/app/(dashboard)/billing/[id]/page.tsx`
  - Create: `src/components/medicines/InventoryLedgerPanel.tsx`
  - Modify: `src/app/(dashboard)/medicines/page.tsx`
  - Create: `src/components/patients/AncVisitsPanel.tsx` (embedded inside Pregnancies section of `PatientClinicalRecords.tsx`)
  - Create: `src/components/settings/CustomFormsBuilder.tsx`
  - Modify: `src/app/(dashboard)/settings/page.tsx` and `src/components/encounters/EncounterWorkspaceClient.tsx` (render active `custom_form_definitions` via existing `DynamicFieldRenderer`)
  - Test: `tests/phase3-revenue-inventory-forms.test.ts`
- **Phase 4 (SaaS Growth, Direct UPI/UTR Payments, Subscription Activation & `/faq`):**
  - Create: `supabase/migrations/20261241_phase4_saas_subscriptions_and_licenses.sql` (`subscription_plans`, `subscription_coupons`, `clinic_subscriptions`, `subscription_orders`, `clinic_licenses`, RLS, atomic approval & activation RPCs)
  - Modify: `tests/db-security-integration.sql` (assert SaaS RLS & anti-self-approval invariants)
  - Create: `src/lib/licensing/ecdsa-license.ts` (native `node:crypto` ECDSA P-256 + SHA-256 sign/verify + `LicenseVerifier` interface for optional future ARS adapter)
  - Create: `src/lib/licensing/subscription-policy.ts` (pure plan math with 18% GST, coupon calculation, expiry/grace-mode state evaluator)
  - Create: `src/lib/faq-data.ts` (structured FAQ items & `FAQPage` JSON-LD generator)
  - Create: `src/components/landing/PricingSection.tsx` (filter tabs, coupon bar, GST transparency, 3-tier grid, WhatsApp-linked order modal)
  - Modify: `src/lib/public-pages.ts` (register `/pricing` and `/faq`), `src/components/landing/LandingNavbar.tsx`, `src/app/page.tsx` (mount `#pricing`)
  - Create: `src/app/pricing/page.tsx`, `src/app/faq/page.tsx`
  - Create: `src/actions/subscriptions.ts` (public plan listing/coupon check, clinic owner order & UTR submission, manual key activation, transfer request)
  - Create: `src/actions/platform-admin.ts` (`PLATFORM_ADMIN_EMAILS`-gated list/approve/reject/revoke/transfer actions using `SUPABASE_SERVICE_ROLE_KEY`)
  - Create: `src/components/settings/SubscriptionManager.tsx`, `src/app/(dashboard)/settings/subscription/page.tsx`, `src/components/app/SubscriptionBanner.tsx`
  - Create: `src/components/admin/SubscriptionAdminClient.tsx`, `src/app/admin/subscriptions/page.tsx`
  - Modify: `src/app/(dashboard)/layout.tsx` (render renewal/grace banner), `src/lib/notifications/reminder-dispatcher.ts` & `src/app/api/cron/reminders/route.ts` (add `7/3/1`-day expiry reminder scan), `.env.example`
  - Test: `tests/phase4-saas-licensing-and-faq.test.ts`

---

## Phase 1 — Core Clinical Polish & Doc Sync

### Task 1: Add `searchCodeCatalog`, `createReferral`, `updateReferralStatus`, and `getPatientClinicalRecords` actions

**Files:**
- Modify: `src/actions/clinical.ts`
- Test: `tests/phase1-clinical-wiring.test.ts`

**Interfaces:**
- Consumes: existing `requireClinicContext`, `logAuditEvent`, `saveDentalChartEntry`, `saveImmunization`, `savePregnancy`, `issueMedicalCertificate` in `src/actions/clinical.ts`.
- Produces:
  - `searchCodeCatalog(query: string, specialtyKey?: string): Promise<{ success: true; items: { id: string; code_system: string; code: string; label: string; specialty_key: string | null }[] } | { success: false; error: string }>`
  - `createReferral(raw: ReferralInput): Promise<{ success: true; id: string } | { success: false; error: string }>` (requires `encounters:sign`)
  - `updateReferralStatus(referralId: string, status: 'draft' | 'sent' | 'accepted' | 'completed' | 'cancelled'): Promise<{ success: boolean; error?: string }>` (requires `encounters:sign`)
  - `getPatientClinicalRecords(patientId: string): Promise<PatientClinicalRecordsResult>` (requires `encounters:read`)

- [ ] **Step 1: Write failing contract tests in `tests/phase1-clinical-wiring.test.ts`**
  Assert: `src/actions/clinical.ts` exports `searchCodeCatalog`, `createReferral`, `updateReferralStatus`, and `getPatientClinicalRecords`; `createReferral` and `updateReferralStatus` call `requireClinicContext('encounters:sign')`, filter updates by `.eq('clinic_id', guard.ctx.clinicId)`, enforce allowed status transitions (`draft → sent/cancelled`, `sent → accepted/completed/cancelled`, `accepted → completed/cancelled`), escape ILIKE wildcards (`%`, `_`, `\`) in `searchCodeCatalog`, and never return raw `error.message`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase1-clinical-wiring.test.ts`
  Expected: FAIL (missing exports).
- [ ] **Step 3: Implement the four actions in `src/actions/clinical.ts`**
  Follow the exact Zod + `requireClinicContext` + sanitized error + `logAuditEvent` pattern used by `updateDiagnosticOrderStatus`. Escape ILIKE metacharacters before `.or(...)` in `searchCodeCatalog` and cap results at `20`.
- [ ] **Step 4: Run test to verify it passes**
  Run: `node --test tests/phase1-clinical-wiring.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/clinical.ts tests/phase1-clinical-wiring.test.ts
  git commit -m "Add code catalog search, referrals, and clinical records loader"
  ```

### Task 2: Wire Dental Chart, Immunizations, Pregnancies, Certificates & Referrals UI in Patient Chart

**Files:**
- Create: `src/components/patients/PatientClinicalRecords.tsx`
- Modify: `src/app/(dashboard)/patients/[id]/page.tsx`
- Test: `tests/phase1-clinical-wiring.test.ts`

**Interfaces:**
- Consumes: `saveDentalChartEntry`, `saveImmunization`, `savePregnancy`, `issueMedicalCertificate`, `createReferral`, `updateReferralStatus`, `getPatientClinicalRecords` from `src/actions/clinical.ts`.
- Produces: `<PatientClinicalRecords patientId={string} patientName={string} permissions={string[]} initialData={...} />` rendered inside a new `clinical` tab on `/patients/[id]`.

- [ ] **Step 1: Add failing UI wiring & permission-gating tests to `tests/phase1-clinical-wiring.test.ts`**
  Assert: `PatientClinicalRecords.tsx` imports and invokes `saveDentalChartEntry`, `saveImmunization`, `savePregnancy`, `issueMedicalCertificate`, and `createReferral`; hides issuance controls when the caller lacks `encounters:sign` / `encounters:write` / `vitals:write`; displays printable certificate view with `verification_code`; `patients/[id]/page.tsx` mounts the `clinical` tab and scopes all reads by `clinic_id`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase1-clinical-wiring.test.ts`
  Expected: FAIL (`PatientClinicalRecords.tsx` not found).
- [ ] **Step 3: Build `PatientClinicalRecords.tsx` and mount it in `src/app/(dashboard)/patients/[id]/page.tsx`**
  Use existing shadcn/ui `Card`, `Tabs`, `Dialog`, `Button`, `Badge`, `Input`, `Select`, and `Textarea`. Keep forms mobile-responsive (single column on `< sm`, 2-column grid on `md+`) and use `toast` from `sonner` for sanitized feedback.
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase1-clinical-wiring.test.ts && npx tsc --noEmit && npm run lint`
  Expected: All pass with 0 errors.
- [ ] **Step 5: Commit**
  ```bash
  git add src/components/patients/PatientClinicalRecords.tsx "src/app/(dashboard)/patients/[id]/page.tsx" tests/phase1-clinical-wiring.test.ts
  git commit -m "Wire dental, immunization, pregnancy, certificate, and referral UI"
  ```

### Task 3: Add ICD-10 `code_catalog` Search & Quick Referral/Certificate Hooks to Encounter Workspace

**Files:**
- Create: `src/components/encounters/IcdCodeSearch.tsx`
- Modify: `src/components/encounters/EncounterWorkspaceClient.tsx`
- Test: `tests/phase1-clinical-wiring.test.ts`

**Interfaces:**
- Consumes: `searchCodeCatalog`, `addCondition` from `src/actions/clinical.ts`.
- Produces: `<IcdCodeSearch patientId={string} encounterId={string} specialtyKey={string} disabled={boolean} onAdded?: () => void />`.

- [ ] **Step 1: Add failing test for `IcdCodeSearch` debouncing, abort/stale guard, and `EncounterWorkspaceClient` wiring**
  Assert: `IcdCodeSearch.tsx` debounces queries (`>= 200ms`), guards against out-of-order async responses via a request counter/cancelled flag, passes `code_system: 'ICD-10'` + `code` + `label` to `addCondition`, and is mounted inside `EncounterWorkspaceClient.tsx`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase1-clinical-wiring.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `IcdCodeSearch.tsx` and mount it in `EncounterWorkspaceClient.tsx`**
  Also disable when encounter is signed/amended (`isLocked`).
- [ ] **Step 4: Run tests & sync documentation (`DoctorsPro.md`, `README.md`)**
  Update `DoctorsPro.md` and `README.md` to reflect: actual migration count (`22` in Phase 1, `20260101` → `20261239`), actual test count & runner (`node --test`), public landing page at `/` (not redirect to `/login`), the 7 public info/legal pages, and move dental/immunization/pregnancy/certificate/referral/ICD-10 from "Library-Ready" to "UI-Wired".
  Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
  Expected: All pass with 0 errors.
- [ ] **Step 5: Commit**
  ```bash
  git add src/components/encounters/IcdCodeSearch.tsx src/components/encounters/EncounterWorkspaceClient.tsx DoctorsPro.md README.md tests/phase1-clinical-wiring.test.ts
  git commit -m "Add ICD-10 diagnosis search in encounters and sync docs"
  ```

---

## Phase 2 — Production Operations, Automation & Smoke Checks

### Task 4: Build Authenticated Reminder Cron Route (`POST /api/cron/reminders`)

**Files:**
- Create: `src/lib/notifications/reminder-dispatcher.ts`
- Create: `src/app/api/cron/reminders/route.ts`
- Create: `vercel.json`
- Modify: `src/lib/supabase/middleware.ts`
- Test: `tests/phase2-ops-and-cron.test.ts`

**Interfaces:**
- Produces:
  - `verifyCronBearerToken(authHeader: string | null, expectedSecret: string | undefined): { ok: true } | { ok: false; status: 401 | 503 }` (pure, constant-time `crypto.timingSafeEqual` on equal-length digests)
  - `buildDueReminderBatch(recalls: RecallCandidate[], appointments: AppointmentCandidate[], nowIso: string)` (pure planner; skips rows already marked `reminded` today)
  - `ReminderDispatcher` interface (pluggable adapter so a future WhatsApp/SMS/email provider drops in cleanly without changing cron logic)
  - `POST /api/cron/reminders` returning `{ ok: true, recallsMarked: number, appointmentsFound: number, dispatched: number, date: string }` (zero PHI)

- [ ] **Step 1: Write failing tests in `tests/phase2-ops-and-cron.test.ts`**
  Assert:
  - `verifyCronBearerToken(null, undefined)` → `{ ok: false, status: 503 }`.
  - `verifyCronBearerToken('Bearer wrong', 'secret-123')` → `{ ok: false, status: 401 }`.
  - `verifyCronBearerToken('Bearer secret-123', 'secret-123')` → `{ ok: true }`.
  - `buildDueReminderBatch` excludes recalls with `status !== 'pending'` or `reminded_at` on the same UTC date, and excludes cancelled/no-show appointments.
  - Route handler checks `verifyCronBearerToken`, uses `SUPABASE_SERVICE_ROLE_KEY` server-only (fails closed with `503` if unset), logs structured counts without names/phones/emails, and `/api/cron/reminders` is in `middleware.ts` `getPublicPaths()`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase2-ops-and-cron.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement dispatcher, cron route, `vercel.json`, and middleware allowlist**
  Note: also add `SUPABASE_SERVICE_ROLE_KEY=` (commented/optional for cron) to `.env.example`.
- [ ] **Step 4: Run test & typecheck**
  Run: `node --test tests/phase2-ops-and-cron.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/lib/notifications/reminder-dispatcher.ts src/app/api/cron/reminders/route.ts src/lib/supabase/middleware.ts vercel.json .env.example tests/phase2-ops-and-cron.test.ts
  git commit -m "Add authenticated reminder cron route and dispatcher interface"
  ```

### Task 5: Wire Sentry Error Tracking with `sentryBeforeSendPhiScrubber` & Add Playwright Smoke Checks

**Files:**
- Modify: `package.json`, `package-lock.json` (add `@sentry/nextjs`; devDependency `@playwright/test`)
- Create: `src/instrumentation.ts`, `sentry.client.config.ts`, `sentry.server.config.ts`
- Modify: `src/lib/supabase/middleware.ts` (conditionally append Sentry ingest origin parsed from `NEXT_PUBLIC_SENTRY_DSN` to CSP `connect-src`)
- Create: `playwright.config.ts`, `e2e/smoke.spec.ts`
- Test: `tests/phase2-ops-and-cron.test.ts`

**Interfaces:**
- Consumes: `sentryBeforeSendPhiScrubber` from `src/lib/observability/phi-scrub.ts`.
- Produces: no-op Sentry init when DSN is absent; scrubbed init when DSN is set; `npm run test:e2e` smoke script targeting `BASE_URL` (default `http://localhost:3000`).

- [ ] **Step 1: Add failing contract test to `tests/phase2-ops-and-cron.test.ts`**
  Assert: `sentry.client.config.ts` and `sentry.server.config.ts` guard `Sentry.init` on DSN presence and pass `beforeSend: sentryBeforeSendPhiScrubber`; `src/lib/supabase/middleware.ts` never adds wildcard `*` to `connect-src` and parses DSN origin safely in `try/catch`; `e2e/smoke.spec.ts` covers `/`, `/login`, `/api/health`, `/rx/verify/INVALID`, and optional authenticated dashboard/encounter/billing checks gated on `E2E_EMAIL` + `E2E_PASSWORD`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase2-ops-and-cron.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Install `@sentry/nextjs` and `@playwright/test`, write configs and smoke suite**
  Add `"test:e2e": "playwright test"` to `package.json` scripts.
- [ ] **Step 4: Verify unit tests, typecheck, lint, build (and smoke tests against local server if available)**
  Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
  Expected: All pass with 0 errors.
- [ ] **Step 5: Commit**
  ```bash
  git add package.json package-lock.json src/instrumentation.ts sentry.client.config.ts sentry.server.config.ts src/lib/supabase/middleware.ts playwright.config.ts e2e/smoke.spec.ts tests/phase2-ops-and-cron.test.ts
  git commit -m "Wire PHI-scrubbed Sentry error tracking and Playwright smoke tests"
  ```

---

## Phase 3 — Revenue, Inventory & Extensibility

### Task 6: Migration `20261240_phase3_ops_rpcs_and_rls.sql` & DB Security Tests

**Files:**
- Create: `supabase/migrations/20261240_phase3_ops_rpcs_and_rls.sql`
- Modify: `tests/db-security-integration.sql`
- Test: `tests/phase3-revenue-inventory-forms.test.ts`

**Interfaces:**
- Produces:
  - Split RLS on `public.payments` removing `doctor` from `INSERT`/`UPDATE`/`DELETE` (aligned with `20261238_align_rbac_defaults.sql`).
  - Split RLS on `public.insurance_claims` & `public.patient_packages` removing `doctor` from writes (`billing:read` only).
  - `public.record_invoice_payment_atomic(p_clinic_id UUID, p_invoice_id UUID, p_amount NUMERIC, p_method TEXT, p_reference TEXT, p_is_refund BOOLEAN, p_notes TEXT) RETURNS JSONB` (locks invoice row `FOR UPDATE`, rejects cancelled/void/refunded invoices, rejects overpayment on non-refund and refund exceeding `amount_paid`, updates `invoices.amount_paid` + `status`/`payment_status`).
  - `public.consume_patient_package_session_atomic(p_clinic_id UUID, p_patient_package_id UUID, p_delta INTEGER DEFAULT 1) RETURNS JSONB` (locks row `FOR UPDATE`, requires `status = 'active'` and not expired, prevents `sessions_used > sessions_total` or `< 0`, transitions status to `completed` when `sessions_used = sessions_total`).
  - `public.record_inventory_movement_atomic(p_clinic_id UUID, p_medicine_id UUID, p_movement_type TEXT, p_quantity_delta INTEGER, p_batch_number TEXT, p_reason TEXT, p_reference_id UUID) RETURNS JSONB` (locks `medicine_catalog` row `FOR UPDATE`, prevents negative stock, inserts append-only `inventory_movements` row, updates `medicine_catalog.stock`).
  - All 3 RPCs `REVOKE EXECUTE ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;`.

- [ ] **Step 1: Add failing static migration contract tests in `tests/phase3-revenue-inventory-forms.test.ts` and SQL assertions in `tests/db-security-integration.sql`**
  Verify: `payments`, `insurance_claims`, and `patient_packages` write policies exclude `doctor`; all 3 RPCs use `SECURITY DEFINER`, `SET search_path = public`, `FOR UPDATE`, role guards matching `20261238`, and `REVOKE ... FROM PUBLIC, anon`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Write `supabase/migrations/20261240_phase3_ops_rpcs_and_rls.sql`**
  Also verify `enforce_cross_tenant_fk_match()` trigger is attached on `payments`, `patient_packages`, `insurance_claims`, and `inventory_movements` (attach any missing triggers).
- [ ] **Step 4: Run contract test (and CI Postgres 17 check via `.github/workflows/db-integration.yml` when pushed)**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add supabase/migrations/20261240_phase3_ops_rpcs_and_rls.sql tests/db-security-integration.sql tests/phase3-revenue-inventory-forms.test.ts
  git commit -m "Add phase 3 atomic billing, package, and inventory RPCs with RLS alignment"
  ```

### Task 7: Split Payments, Packages & Insurance Claims Actions and Billing UI

**Files:**
- Create: `src/actions/revenue-ops.ts`
- Create: `src/components/billing/PaymentsPanel.tsx`
- Create: `src/components/billing/PackagesPanel.tsx`
- Create: `src/components/billing/InsuranceClaimsPanel.tsx`
- Modify: `src/app/(dashboard)/billing/page.tsx`
- Modify: `src/app/(dashboard)/billing/[id]/page.tsx`
- Test: `tests/phase3-revenue-inventory-forms.test.ts`

**Interfaces:**
- Consumes: `record_invoice_payment_atomic`, `consume_patient_package_session_atomic` RPCs from Task 6; `requireClinicContext('billing:write' | 'billing:read' | 'catalog:manage')`.
- Produces: `recordInvoicePayment`, `createPackage`, `assignPatientPackage`, `consumePatientPackageSession`, `createInsuranceClaim`, `updateInsuranceClaimStatus` in `src/actions/revenue-ops.ts`.

- [ ] **Step 1: Add failing tests for `revenue-ops.ts` RBAC, Zod bounds, and state transitions**
  Assert: all financial mutations require `billing:write` (so `doctor` fails closed); `createPackage` requires `catalog:manage`; refund/payment amounts reject `0`, `NaN`, or negative numbers; claim status transitions validate against allowed enum (`draft → submitted/pre_auth`, `pre_auth → approved/rejected`, `submitted → approved/rejected`, `approved → settled`); sanitized errors only.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/actions/revenue-ops.ts` and wire `PaymentsPanel` into `/billing/[id]` and `PackagesPanel` + `InsuranceClaimsPanel` as tabs inside `/billing`**
  Hide write buttons when user lacks `billing:write`.
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/revenue-ops.ts src/components/billing/ "src/app/(dashboard)/billing/" tests/phase3-revenue-inventory-forms.test.ts
  git commit -m "Add split payments, treatment packages, and insurance claims UI"
  ```

### Task 8: Append-Only Pharmacy Inventory Movement Ledger UI

**Files:**
- Create: `src/actions/inventory-ledger.ts`
- Create: `src/components/medicines/InventoryLedgerPanel.tsx`
- Modify: `src/app/(dashboard)/medicines/page.tsx`
- Test: `tests/phase3-revenue-inventory-forms.test.ts`

**Interfaces:**
- Consumes: `record_inventory_movement_atomic` RPC from Task 6; `inventory:read` / `inventory:write`.
- Produces: `recordInventoryMovement`, `getInventoryMovements`.

- [ ] **Step 1: Add failing tests for sign normalization & RBAC in `inventory-ledger.ts`**
  Assert: `restock` and `return` require positive delta; `dispense` and `expired` normalize/require negative delta; `adjustment` requires non-zero integer + non-empty `reason`; `recordInventoryMovement` guards with `inventory:write`; `getInventoryMovements` guards with `inventory:read` and bounds rows (`limit <= 100`).
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `inventory-ledger.ts` and mount `InventoryLedgerPanel` as a tab on `/medicines`**
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/inventory-ledger.ts src/components/medicines/InventoryLedgerPanel.tsx "src/app/(dashboard)/medicines/page.tsx" tests/phase3-revenue-inventory-forms.test.ts
  git commit -m "Add append-only pharmacy inventory movement ledger"
  ```

### Task 9: OB/GYN Antenatal (ANC) Follow-Up Visits Panel

**Files:**
- Create: `src/actions/anc-visits.ts`
- Create: `src/components/patients/AncVisitsPanel.tsx`
- Modify: `src/components/patients/PatientClinicalRecords.tsx`
- Test: `tests/phase3-revenue-inventory-forms.test.ts`

**Interfaces:**
- Consumes: `pregnancies`, `anc_visits` tables; `encounters:write` / `encounters:read`.
- Produces: `saveAncVisit`, `getPregnancyAncVisits`.

- [ ] **Step 1: Add failing tests for `anc-visits.ts` bounds & clinic scoping**
  Assert: `fetal_heart_rate` validated (`60`–`240` bpm), `gestational_weeks` (`0`–`45`), `fundal_height_cm` (`0`–`60`), verifies `pregnancy_id` belongs to `clinic_id` and `patient_id` before insert, logs audit event, sanitized error.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `anc-visits.ts` and embed `AncVisitsPanel` inside the Pregnancies view in `PatientClinicalRecords.tsx`**
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/anc-visits.ts src/components/patients/AncVisitsPanel.tsx src/components/patients/PatientClinicalRecords.tsx tests/phase3-revenue-inventory-forms.test.ts
  git commit -m "Add OB/GYN ANC follow-up visits tracking"
  ```

### Task 10: Custom Form Builder & Encounter Runtime Rendering

**Files:**
- Create: `src/actions/custom-forms.ts`
- Create: `src/components/settings/CustomFormsBuilder.tsx`
- Modify: `src/app/(dashboard)/settings/page.tsx`
- Modify: `src/components/encounters/EncounterWorkspaceClient.tsx`
- Test: `tests/phase3-revenue-inventory-forms.test.ts`

**Interfaces:**
- Consumes: `custom_form_definitions` table; `custom_forms:manage`; existing `DynamicFieldRenderer` (`src/components/specialties/DynamicFieldRenderer.tsx`).
- Produces: `saveCustomFormDefinition`, `toggleCustomFormActive`, `getCustomFormDefinitions`.

- [ ] **Step 1: Add failing tests for custom form schema hardening**
  Assert: rejects duplicate field keys, rejects unsafe keys (`__proto__`, `constructor`, `prototype`), requires non-empty `options` for `select`/`multiselect` types, caps fields at `40` per form, guards writes with `custom_forms:manage`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase3-revenue-inventory-forms.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `custom-forms.ts`, build `CustomFormsBuilder.tsx` under `/settings`, and render active `encounter`-scoped forms for the current specialty in `EncounterWorkspaceClient.tsx` via `DynamicFieldRenderer`**
  Store submitted values under `encounters.specialty_data.custom_forms[formId]`.
- [ ] **Step 4: Run full verification suite & update `DoctorsPro.md` / `README.md` / `CHANGELOG.md`**
  Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
  Expected: All pass with 0 errors.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/custom-forms.ts src/components/settings/CustomFormsBuilder.tsx "src/app/(dashboard)/settings/page.tsx" src/components/encounters/EncounterWorkspaceClient.tsx tests/phase3-revenue-inventory-forms.test.ts
  git commit -m "Add custom form builder and encounter runtime rendering"
  ```

---

## Phase 4 — SaaS Growth, Direct UPI/UTR Payments, Subscription Activation & `/faq`

> **References:** Payment UX mirrors `https://akai-school-management-system.onrender.com/#pricing` (zero-gateway direct UPI QR/VPA + UTR, `All`/`Monthly`/`6-Month`/`Yearly`, coupon bar, `+ 18% GST`, WhatsApp delivery, `7/3/1`-day reminders). Because `https://arslicence.pages.dev/` sits behind Cloudflare Access, licensing is built self-contained in Supabase with a pluggable `LicenseVerifier` interface ready for an external ARS adapter later.

### Task 11: Migration `20261241_phase4_saas_subscriptions_and_licenses.sql` & DB Security Assertions

**Files:**
- Create: `supabase/migrations/20261241_phase4_saas_subscriptions_and_licenses.sql`
- Modify: `tests/db-security-integration.sql`
- Test: `tests/phase4-saas-licensing-and-faq.test.ts`

**Interfaces:**
- Produces:
  - Tables: `subscription_plans` (public `SELECT` where `is_active = true`), `subscription_coupons` (no public/authenticated `SELECT`, `service_role` only), `clinic_subscriptions` (`clinic_owner`/`clinic_admin` `SELECT` own clinic; writes `service_role`/RPC only), `subscription_orders` (`clinic_owner`/`clinic_admin` `SELECT` own clinic; unique normalized `utr_number` partial index; status transitions & approvals `service_role` only), `clinic_licenses` (`clinic_owner`/`clinic_admin` `SELECT` own clinic; inserts/revocations `service_role` only).
  - Starter seed rows in `subscription_plans` (`starter-monthly` 30d, `growth-6-month` 183d, `clinic-annual` 365d; `gst_percent = 18`; configurable quotas).
  - RPC `approve_subscription_order_atomic(p_order_id UUID, p_actor_email TEXT, p_key_id TEXT, p_payload JSONB, p_signature_b64 TEXT) RETURNS JSONB` (`service_role`-only: locks order `FOR UPDATE`, rejects non-`utr_submitted`, increments coupon redemptions safely, extends `clinic_subscriptions.expires_at` from `GREATEST(now(), expires_at)`, inserts `clinic_licenses`).
  - `REVOKE EXECUTE` on approval RPC from `PUBLIC, anon, authenticated`.

- [ ] **Step 1: Write failing static migration contract tests in `tests/phase4-saas-licensing-and-faq.test.ts` and SQL checks in `tests/db-security-integration.sql`**
  Verify: RLS enabled on all 5 tables; `subscription_coupons` has no `anon`/`authenticated` `SELECT` policy; `clinic_licenses` and `approve_subscription_order_atomic` cannot be written/executed by `anon` or `authenticated`; partial unique index protects `utr_number` from replay.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Write `supabase/migrations/20261241_phase4_saas_subscriptions_and_licenses.sql`**
- [ ] **Step 4: Run contract test**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add supabase/migrations/20261241_phase4_saas_subscriptions_and_licenses.sql tests/db-security-integration.sql tests/phase4-saas-licensing-and-faq.test.ts
  git commit -m "Add phase 4 SaaS subscription, order, coupon, and license schema"
  ```

### Task 12: ECDSA P-256 License Engine, GST/Coupon Math & Read-Only Grace Policy

**Files:**
- Create: `src/lib/licensing/ecdsa-license.ts`
- Create: `src/lib/licensing/subscription-policy.ts`
- Test: `tests/phase4-saas-licensing-and-faq.test.ts`

**Interfaces:**
- Produces:
  - `LicensePayload`, `LicenseVerifier` interface (`verify(token: string, expectedInstallationId: string): Promise<LicenseVerifyResult>`)
  - `canonicalizeLicensePayload(payload: LicensePayload): string`
  - `signLicensePayload(payload: LicensePayload, privateKeyPem: string): string` (Node `node:crypto` ECDSA P-256 + SHA-256)
  - `verifyLocalLicense(token: string, expectedInstallationId: string, publicKeyPem: string, nowIso?: string): LicenseVerifyResult` (fails closed on missing key, invalid base64/JSON, bad signature, `installationId` mismatch, or expired `expiresAt`)
  - `generateInstallationId(): string` (`DPRO-INST-XXXX-XXXX-XXXX`)
  - `calculateOrderPricing(basePrice: number, gstPercent: number, coupon?: CouponRule | null): { baseAmount: number; discountAmount: number; taxableAmount: number; gstAmount: number; totalAmount: number }`
  - `evaluateSubscriptionAccess(sub: SubscriptionSnapshot | null, nowIso?: string): { state: 'trial' | 'active' | 'grace_read_only' | 'expired' | 'suspended'; canWrite: boolean; canRead: boolean; daysRemaining: number | null; shouldPromptRenewal: boolean }` (7-day grace window; `canRead` stays `true` on `grace_read_only` and `expired`)

- [ ] **Step 1: Add failing unit tests using ephemeral `crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })`**
  Test valid round-trip sign/verify, tampered payload rejection, wrong `installationId` rejection, expired key rejection, missing public key fail-closed, GST rounding (`₹999 + 18% GST = ₹1,178.82`), flat/percent coupon clamping (`taxableAmount >= 0`), and grace/expired read-only access rules.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/lib/licensing/ecdsa-license.ts` and `src/lib/licensing/subscription-policy.ts`**
- [ ] **Step 4: Run tests and typecheck**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts && npx tsc --noEmit`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/lib/licensing/ecdsa-license.ts src/lib/licensing/subscription-policy.ts tests/phase4-saas-licensing-and-faq.test.ts
  git commit -m "Add ECDSA P-256 license engine, GST pricing math, and grace policy"
  ```

### Task 13: Public `#pricing` Section, Standalone `/pricing` Page & Public `/faq` Page

**Files:**
- Create: `src/lib/faq-data.ts`
- Create: `src/components/landing/PricingSection.tsx`
- Create: `src/app/pricing/page.tsx`
- Create: `src/app/faq/page.tsx`
- Modify: `src/lib/public-pages.ts` (add `/pricing` and `/faq` entries)
- Modify: `src/components/landing/LandingNavbar.tsx` (add Pricing & FAQ links desktop + mobile)
- Modify: `src/app/page.tsx` (render `<PricingSection />` before `<FinalCtaBand />`)
- Test: `tests/phase4-saas-licensing-and-faq.test.ts`

**Interfaces:**
- Consumes: `PUBLIC_INFO_PAGES` (`src/lib/public-pages.ts`), `PublicInfoShell` (`src/components/public/PublicInfoShell.tsx`), `buildWhatsAppLink` (`src/lib/whatsapp.ts`), `calculateOrderPricing` (`src/lib/licensing/subscription-policy.ts`), active plans loaded server-side from `subscription_plans` (with clean empty-state fallback if DB is unreachable during build).
- Produces: public `/pricing` (and `/#pricing`) with `All`/`Monthly`/`6-Month`/`Yearly` segmented filter, coupon code input + server validation action call, `+ 18% GST` transparency, highlighted middle tier, and WhatsApp-friendly signup/order modal; public `/faq` grouped into 6 categories with accessible `<details>`/`<summary>` items and `FAQPage` JSON-LD metadata.

- [ ] **Step 1: Add failing contract tests for `/pricing`, `/faq`, `PUBLIC_INFO_PAGES`, and `LandingNavbar`**
  Verify: `/pricing` and `/faq` are registered in `PUBLIC_INFO_PAGES` (therefore allowlisted in `middleware.ts` and linked in `PublicLinksFooter.tsx`); `FAQ_CATEGORIES` covers Getting Started, Plans & UPI Payments, Subscription Activation & Transfers, Clinical EHR & Specialties, Security & Data Privacy, and Patient Portal & Support; `PricingSection.tsx` contains no hardcoded UPI VPA or private signing key; `faq/page.tsx` escapes JSON-LD safely (`<` replaced with `\u003c`).
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `faq-data.ts`, `PricingSection.tsx`, `/pricing`, `/faq`, and update `public-pages.ts`, `LandingNavbar.tsx`, and `src/app/page.tsx`**
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts tests/public-pages.test.ts tests/landing-page.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/lib/faq-data.ts src/components/landing/PricingSection.tsx src/app/pricing/page.tsx src/app/faq/page.tsx src/lib/public-pages.ts src/components/landing/LandingNavbar.tsx src/app/page.tsx tests/phase4-saas-licensing-and-faq.test.ts
  git commit -m "Add public SaaS pricing section, /pricing page, and /faq page"
  ```

### Task 14: Clinic Subscription Server Actions & `/settings/subscription` Activation UI

**Files:**
- Create: `src/actions/subscriptions.ts`
- Create: `src/components/settings/SubscriptionManager.tsx`
- Create: `src/app/(dashboard)/settings/subscription/page.tsx`
- Create: `src/components/app/SubscriptionBanner.tsx`
- Modify: `src/app/(dashboard)/layout.tsx` (display non-blocking renewal/grace banner when `shouldPromptRenewal` is true)
- Modify: `.env.example` (add optional `SAAS_UPI_VPA`, `SAAS_UPI_PAYEE_NAME`, `SAAS_SUPPORT_WHATSAPP`, `LICENSE_SIGNING_PRIVATE_KEY_PEM`, `LICENSE_SIGNING_PUBLIC_KEY_PEM`, `LICENSE_KEY_ID`, `PLATFORM_ADMIN_EMAILS`, `LICENSE_VERIFIER_MODE`)
- Test: `tests/phase4-saas-licensing-and-faq.test.ts`

**Interfaces:**
- Consumes: `requireClinicContext('clinic:manage')`, `calculateOrderPricing`, `verifyLocalLicense`, `buildWhatsAppLink`, `normalizeDialCode`.
- Produces: `validateCouponPublic`, `createSubscriptionOrder`, `submitOrderUtr`, `activateLicenseKey`, `requestLicenseTransfer`, `getClinicSubscriptionSummary`.

- [ ] **Step 1: Add failing tests for UTR normalization, server-side pricing, and `clinic:manage` guards**
  Assert: `submitOrderUtr` validates UTR format (`^[A-Z0-9]{8,22}$`), handles unique-violation errors with a sanitized `"This UTR has already been submitted"` message, never trusts client-supplied `total_amount` or `discount_amount`, guards mutations with `requireClinicContext('clinic:manage')`, and `activateLicenseKey` delegates through the `LicenseVerifier` interface and rejects mismatched `installation_id`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/actions/subscriptions.ts`, `SubscriptionManager.tsx`, `/settings/subscription`, `SubscriptionBanner.tsx`, and env docs**
  Render UPI `upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...` payment details (only when `SAAS_UPI_VPA` is configured; clean fallback instructions otherwise), UTR submission form, WhatsApp click-to-chat button with Installation ID (`DPRO-INST-...`), license key activation input, and transfer/deactivation request box.
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/subscriptions.ts src/components/settings/SubscriptionManager.tsx "src/app/(dashboard)/settings/subscription/page.tsx" src/components/app/SubscriptionBanner.tsx "src/app/(dashboard)/layout.tsx" .env.example tests/phase4-saas-licensing-and-faq.test.ts
  git commit -m "Add clinic subscription order, UTR submission, and license activation UI"
  ```

### Task 15: Platform Operator Approval Console (`/admin/subscriptions`)

**Files:**
- Create: `src/actions/platform-admin.ts`
- Create: `src/components/admin/SubscriptionAdminClient.tsx`
- Create: `src/app/admin/subscriptions/page.tsx`
- Test: `tests/phase4-saas-licensing-and-faq.test.ts`

**Interfaces:**
- Consumes: `approve_subscription_order_atomic` RPC (Task 11), `signLicensePayload` (Task 12), `SUPABASE_SERVICE_ROLE_KEY`, `PLATFORM_ADMIN_EMAILS`.
- Produces: `isPlatformAdminEmail(email: string | null | undefined, allowlistEnv: string | undefined): boolean`, `listPendingSubscriptionOrders`, `approveSubscriptionOrder`, `rejectSubscriptionOrder`, `revokeClinicLicense`.

- [ ] **Step 1: Add failing tests for operator allowlist fail-closed behavior**
  Assert: `isPlatformAdminEmail` returns `false` when `PLATFORM_ADMIN_EMAILS` is unset/empty, performs case-insensitive trimmed exact-match checks, rejects non-allowlisted `clinic_owner` accounts, and `approveSubscriptionOrder` fails closed when `LICENSE_SIGNING_PRIVATE_KEY_PEM` or `SUPABASE_SERVICE_ROLE_KEY` is missing.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/actions/platform-admin.ts`, `SubscriptionAdminClient.tsx`, and `/admin/subscriptions/page.tsx`**
  Return `notFound()` when caller is not an allowlisted platform operator. Log audit events without leaking private keys or raw secrets.
- [ ] **Step 4: Run tests, typecheck, and lint**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts && npx tsc --noEmit && npm run lint`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/actions/platform-admin.ts src/components/admin/SubscriptionAdminClient.tsx src/app/admin/subscriptions/page.tsx tests/phase4-saas-licensing-and-faq.test.ts
  git commit -m "Add platform operator subscription UTR approval console"
  ```

### Task 16: Subscription Expiry Reminders (`7/3/1` Days) & Final Docs Sync

**Files:**
- Modify: `src/lib/notifications/reminder-dispatcher.ts`
- Modify: `src/app/api/cron/reminders/route.ts`
- Modify: `DoctorsPro.md`, `README.md`, `CHANGELOG.md`
- Test: `tests/phase4-saas-licensing-and-faq.test.ts`

**Interfaces:**
- Consumes: `clinic_subscriptions` (`expires_at`, `status`), Phase 2 `POST /api/cron/reminders`.
- Produces: `findExpiringSubscriptions(subs, nowIso)` matching exact `7`, `3`, and `1`-day remaining buckets; `POST /api/cron/reminders` response includes `expiringSubscriptionsFound: number` (zero PHI / zero clinic emails).

- [ ] **Step 1: Add failing unit tests for `7/3/1`-day expiry bucket matching**
  Verify: matches subscriptions expiring in 7, 3, and 1 days; excludes suspended/expired or 10-day-remaining subscriptions; cron JSON response stays aggregate-only.
- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/phase4-saas-licensing-and-faq.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Extend reminder dispatcher & cron route, then sync `DoctorsPro.md`, `README.md`, and `CHANGELOG.md`**
- [ ] **Step 4: Run full verification suite**
  Run: `npm test && npx tsc --noEmit && npm run lint && npm run build`
  Expected: All pass with 0 errors.
- [ ] **Step 5: Commit**
  ```bash
  git add src/lib/notifications/reminder-dispatcher.ts src/app/api/cron/reminders/route.ts DoctorsPro.md README.md CHANGELOG.md tests/phase4-saas-licensing-and-faq.test.ts
  git commit -m "Add 7/3/1-day subscription expiry reminders and sync SaaS docs"
  ```
