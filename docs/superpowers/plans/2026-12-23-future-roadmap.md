# Doctor's Pro Future Roadmap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close Doctor's Pro's wired-gap across three independently shippable phases: (1) core clinical UI wiring & doc sync, (2) production cron automation, PHI-scrubbed error tracking & smoke tests, and (3) atomic billing/packages/claims, inventory ledger, ANC visits & custom form builder.

**Architecture:** Reuse the existing Next.js 16 App Router + Server Actions + Supabase PostgreSQL 17 architecture (`requireClinicContext`, Zod, `logAuditEvent`, forward-only migrations). Each phase is an independent vertical slice ending with unit/contract tests (`node --test`), typecheck, lint, and production build. Because the three phases are independent subsystems, execute one phase at a time (or split a phase into its own PR/branch).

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
