# Admin Panel Enhancements (Items 1–9) & Systematic Bug Fixes Plan

> **Status:** Completed on `main` (commits `22d5b07`–`ae88a4e`). Migration `supabase/migrations/20261244_admin_panel_enhancements.sql` is committed and should be applied to Supabase if not yet run in the target environment. Kept for historical reference — do not re-execute Tasks 1–8.

> **For agentic workers:** Follow `superpowers:subagent-driven-development` strictly. One task at a time, fresh implementer per task, review package + task reviewer after each task, commit on branch `feat/admin-panel-enhancements`.

**Goal:** Deliver items 1–9 of the SaaS Admin Panel enhancements and fix all identified bugs in metrics, pagination, status drift, revalidation, key rotation, cron monitoring, and license transfers.

**Architecture:** Next.js 16 App Router + TypeScript strict + Supabase PostgreSQL 17 (forward-only migration `20261244_admin_panel_enhancements.sql`) + shadcn/ui + Recharts (already installed) + Node native `node:test`. Zero new npm dependencies.

## Global Constraints

1. Branch: `feat/admin-panel-enhancements` (never commit directly to `main`).
2. Never modify existing migration files (`20260101`–`20261243`). All DB changes go in `supabase/migrations/20261244_admin_panel_enhancements.sql` with RLS enabled and `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT ALL ... TO service_role;` for operator-only tables/RPCs.
3. Preserve all existing test contracts in `tests/phase4-saas-licensing-and-faq.test.ts` and `tests/saas-admin-portal.test.ts` (keep `PLATFORM_ADMIN_EMAILS`, `isPlatformAdminEmail`, `getAuthUser`, `email_confirmed_at`, `notFound()`, `SIGNING` checks in `src/actions/platform-admin.ts` and `src/app/admin/subscriptions/page.tsx`).
4. Every new `/admin/(console)/*` page must export `export const dynamic = 'force-dynamic'` and call `await requirePlatformAdminPage()` (or role-aware `requirePlatformAdminPage('billing_desk')` / `requirePlatformAdminPage('super_admin')` where applicable, still named `requirePlatformAdminPage()`).
5. Never expose secrets, `SUPABASE_SERVICE_ROLE_KEY`, `LICENSE_SIGNING_PRIVATE_KEY_PEM`, `PLATFORM_ADMIN_EMAILS`, raw UTRs in logs, or `process.env.*` in client components (`src/components/admin/*`).
6. Zero new npm dependencies. Reuse existing shadcn/ui primitives, `recharts`, `exportToCSV`, `buildWhatsAppLink`, `logAuditEvent`, and native dark/light theme tokens (`bg-background`, `bg-card`, `text-foreground`, `bg-sidebar`).
7. Only export `async function` runtime values from `'use server'` modules (no `export function` or `export const`).
8. Do not remind the user about Supabase `auth_leaked_password_protection`.
9. Verify every task with `npm test` (or focused test + `npx tsc --noEmit` on affected areas) before reporting DONE; final task verifies `npm test`, `npm run lint`, `npx tsc --noEmit`, and `npm run build`.

---

## Task 1: Forward-Only Migration (`20261244`) & Shared Pure Helpers

**Files:**
- Create: `supabase/migrations/20261244_admin_panel_enhancements.sql`
- Modify: `src/lib/licensing/saas-admin-schema.ts`
- Modify: `src/lib/licensing/ecdsa-license.ts`
- Create: `src/lib/auth/admin-rbac.ts`
- Create: `tests/admin-enhancements-core.test.ts`

**Requirements:**
- Migration `20261244_admin_panel_enhancements.sql`:
  - `public.cron_runs`: `id UUID PK`, `job_name TEXT NOT NULL`, `status TEXT CHECK IN ('ok','partial_error','error')`, `started_at TIMESTAMPTZ`, `finished_at TIMESTAMPTZ`, `duration_ms INTEGER`, `metrics JSONB NOT NULL DEFAULT '{}'::jsonb`, `error_summary TEXT`. Index on `(job_name, started_at DESC)`. Service-role only.
  - `public.platform_admins`: `id UUID PK`, `email TEXT NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND email <> '')`, `role TEXT NOT NULL CHECK IN ('super_admin','billing_desk','support')`, `require_aal2 BOOLEAN NOT NULL DEFAULT false`, `is_active BOOLEAN NOT NULL DEFAULT true`, `notes TEXT`, `created_by_email TEXT`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` (with `handle_updated_at` trigger). Service-role only.
  - `public.admin_clinic_notes`: `id UUID PK`, `clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE`, `author_email TEXT NOT NULL`, `note TEXT NOT NULL CHECK (btrim(note) <> '')`, `tags TEXT[] NOT NULL DEFAULT '{}'`, `created_at TIMESTAMPTZ`. Index `(clinic_id, created_at DESC)`. Service-role only.
  - `public.license_signing_keys`: `key_id TEXT PRIMARY KEY CHECK (btrim(key_id) <> '')`, `public_key_pem TEXT NOT NULL CHECK (btrim(public_key_pem) <> '')`, `status TEXT NOT NULL DEFAULT 'active' CHECK IN ('active','retiring','retired')`, `label TEXT NOT NULL DEFAULT ''`, `created_by_email TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `retired_at TIMESTAMPTZ`. Service-role only.
  - `public.get_admin_overview_metrics_v2(p_now TIMESTAMPTZ DEFAULT now())`: SECURITY DEFINER RPC (`service_role` only) returning JSONB with `total_clinics`, `no_subscription_count`, `active_count`, `trial_count`, `grace_count`, `expired_count`, `suspended_count`, `status_drift_count`, `expiring_in_7d_count`, `expiring_in_14d_count`, `pending_orders_count`, `active_licenses_count`, `revenue_by_currency` (array of `{currency, base_amount, gst_amount, total_amount, order_count}` for approved orders in `p_now` UTC month), `mrr_by_currency` (array of `{currency, estimated_mrr_base, estimated_arr_base}` for effectively-active subscriptions using `base_price * 30 / duration_days`). Compute effective status cleanly using `expires_at` + 7-day grace window so drifted rows count accurately!
- `src/lib/auth/admin-rbac.ts`:
  - Types: `PlatformAdminRole = 'super_admin' | 'billing_desk' | 'support'`.
  - Pure helper `resolveAdminRolePermission(role: PlatformAdminRole, action: AdminPermission): boolean` with granular permissions (`overview:read`, `clinics:read`, `clinics:manage`, `clinics:delete`, `subscriptions:read`, `subscriptions:approve`, `licenses:issue`, `licenses:revoke`, `plans:manage`, `coupons:manage`, `audit:read`, `analytics:read`, `governance:manage`, `keys:manage`, `renewals:read`).
  - Pure helper `evaluateAal2Requirement(params: { requireAal2: boolean; aal?: string | null; isDestructive: boolean }): { ok: true } | { ok: false; error: string }`.
  - Env-allowlisted admins (`PLATFORM_ADMIN_EMAILS`) always resolve as `super_admin` (bootstrap safety). DB `platform_admins` rows add additional operators or mark `require_aal2`.
- `src/lib/licensing/saas-admin-schema.ts`:
  - Pure helper `getEffectiveSubscriptionStatus(status: string | null, expiresAt: string | null, nowMs: number): ClinicSubscriptionStatusValue | null` (uses 7-day grace period matching `subscription-policy.ts`; marks `isDrifted` via `isSubscriptionStatusDrifted()`).
  - Fix `computeAdminOverviewMetrics` to separate `estimatedMrr` (base excl. GST), `revenueThisMonthBase`, `revenueThisMonthGst`, `revenueThisMonth` (total incl. GST), `statusDriftCount`, `expiringIn14DaysCount`, and per-currency breakdowns (`revenueByCurrency`, `mrrByCurrency`), while preserving all existing top-level fields (`totalClinics`, `activeCount`, `trialCount`, `graceCount`, `expiredCount`, `suspendedCount`, `expiringIn7DaysCount`, `pendingOrdersCount`, `activeLicensesCount`, `revenueThisMonth`, `estimatedMrr`) so `tests/saas-admin-portal.test.ts` stays green!
  - Add Zod schemas: `adminClinicNoteSchema`, `adminClinicTagsSchema`, `adminOffboardClinicSchema`, `platformAdminRoleSchema`, `upsertPlatformAdminSchema`, `registerPublicKeySchema`, `updateKeyStatusSchema`, `adminPaginationSchema`, `adminAuditFilterSchema`.
  - Add `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` to `ENV_READINESS_SPEC` in `getPlatformEnvReadiness`.
  - Add pure helper `checkEcdsaKeyPairMatch(privateKeyPem?: string, publicKeyPem?: string): { configured: boolean; matches: boolean | null }` using `node:crypto` (`createPublicKey` + compare exported SPKI DER bytes). Never returns PEM content!
- `src/lib/licensing/ecdsa-license.ts`:
  - Add `LicenseVerificationKeyEntry = { keyId: string; publicKeyPem: string }`.
  - Add `verifyLocalLicenseWithKeyring(token, expectedInstallationId, keyring, nowIso?)` that inspects `payloadRaw.keyId` when present, picks the matching key (or falls back across provided active/retiring keys if unmatched `keyId` not explicitly retired), and fails closed if keyring is empty or signature fails.
  - Add `createKeyringLicenseVerifier(keys: LicenseVerificationKeyEntry[]): LicenseVerifier`.
- Add thorough unit tests in `tests/admin-enhancements-core.test.ts`.

---

## Task 2: SQL Aggregation, Server-Side Pagination, Audit Filters, Health & Cron Monitoring

**Files:**
- Modify: `src/lib/auth/require-platform-admin.ts`
- Modify: `src/actions/saas-admin.ts`
- Modify: `src/app/api/cron/reminders/route.ts`
- Modify: `src/app/admin/(console)/page.tsx`
- Modify: `src/app/admin/(console)/clinics/page.tsx`
- Modify: `src/components/admin/ClinicsAdminClient.tsx`
- Modify: `src/app/admin/(console)/audit/page.tsx`
- Modify: `src/components/admin/AuditHealthClient.tsx`
- Modify: `src/components/admin/AdminShell.tsx`
- Modify: `tests/admin-enhancements-ops.test.ts` (new)

**Requirements:**
- Update `src/lib/auth/require-platform-admin.ts`:
  - Preserve `getVerifiedPlatformAdmin()`, `requirePlatformAdminPage()`, `requirePlatformAdminAction()`, `getAdminServiceSupabaseClient()`.
  - Extend `VerifiedPlatformAdmin` with `role: PlatformAdminRole`, `requireAal2: boolean`, `aal: string | null`.
  - Check `PLATFORM_ADMIN_EMAILS` first (grants `super_admin`); if not in env allowlist, look up active row in `platform_admins` using service role client (gracefully ignoring missing table `42P01`/`PGRST205`).
  - Add optional `permission?: AdminPermission` and `requireStepUp?: boolean` params to `requirePlatformAdminAction()` (and `requirePlatformAdminPage()`).
- Update `src/actions/saas-admin.ts`:
  - `getAdminOverviewData()`: call `get_admin_overview_metrics_v2` RPC first; if missing (`42883`/`PGRST202`), gracefully fall back to full paginated fetch (looping `.range()` up to safe max 10,000 rows instead of silent 200 cap!). Return `currencyBreakdowns`, `statusDriftCount`, `expiringIn14DaysCount`, `lastCronRun`, `stuckClinicsCount`, plus all existing DTO fields.
  - `listAdminClinics(params?)`: support server-side pagination (`page`, `pageSize` default 25 max 100), `search`, `statusFilter` (including effective status + `'drift'` + `'none'`), `totalCount`, and return `effectiveStatus` + `isDrifted` + `ownerEmail` + `locationsCount` + `specialtiesCount` + `quotas`.
  - `reconcileDriftedSubscriptionStatuses()`: audited server action that updates DB `status` for rows where `expires_at < now()` while `status IN ('active','trial')` (to `grace_read_only` if within 7 days, or `expired` if > 7 days past expiry).
  - `listAdminAuditAndHealth(filters?)`: support `page`, `pageSize`, `search`, `action`, `resourceType`, `clinicId`, `dateFrom`, `dateTo`, plus live checks: `dbPingMs` / `dbConnected`, `keyPairStatus` (boolean match only via `checkEcdsaKeyPairMatch`), `statusDriftCount`, `recentCronRuns` (from `cron_runs`, graceful if missing table). Add `exportAdminAuditCsv(filters?)` returning CSV rows sanitized with `exportToCSV` / neutral formula protection.
- Update `src/app/api/cron/reminders/route.ts`:
  - Record start/finish/duration/aggregate metrics/status in `public.cron_runs` (best-effort, never fails cron if table not yet migrated, zero PHI).
  - Also count `driftedSubscriptionsCount` (aggregate integer only, zero PHI) and include in `cron_runs.metrics` + JSON response (keep all existing response fields `ok`, `recallsMarked`, `appointmentsFound`, `dispatched`, `expiringSubscriptionsFound`, `date`).
- Update `src/app/admin/(console)/page.tsx`: show base vs GST revenue clarity, currency breakdown badge when multiple currencies, status-drift warning banner linking to `/admin/audit`, stuck-clinics count linking to `/admin/renewals`, and quick nav links.
- Update `src/components/admin/ClinicsAdminClient.tsx`: server-side pagination controls, effective-status badge + "Drift" pill, link each clinic name to `/admin/clinics/[id]`.
- Update `src/components/admin/AuditHealthClient.tsx`: add Live Health Diagnostics card (DB ping, ECDSA key-pair match, drifted subscriptions count + one-click Reconcile button, Cron Run History table), plus Audit Log filters (action, resource type, date range) + Export CSV button.
- Update `src/components/admin/AdminShell.tsx`: add nav links for `/admin/renewals` (`Renewals & Radar`), `/admin/analytics` (`Analytics`), `/admin/settings` (`Governance & Keys`) while preserving all existing links and mobile drawer + dark/light theme!

---

## Task 3: Clinic 360° Detail Page, Internal Notes/Tags & Safe Offboarding

**Files:**
- Create: `src/actions/admin-clinics.ts`
- Create: `src/app/admin/(console)/clinics/[id]/page.tsx`
- Create: `src/components/admin/ClinicDetailClient.tsx`
- Create: `tests/admin-clinic-360.test.ts`

**Requirements:**
- `src/actions/admin-clinics.ts` (`'use server'`, only `async function` exports):
  - `getAdminClinicDetail(clinicId)`: returns full clinic profile, owner contact, active members + roles, pending invitations (`clinic_invitations` unaccepted), locations count, enabled specialties, patient count, quota usage vs active plan limits (`maxProviders`, `maxStaff`, `maxLocations`, `maxSpecialties`), subscription + effective status + drift flag, orders history, licenses history + lineage (`replacedLicenseId`), clinic-scoped audit logs (latest 50), internal operator notes & tags (`admin_clinic_notes`, graceful if table missing).
  - `addAdminClinicNote({ clinicId, note, tags })`: Zod validated, writes to `admin_clinic_notes`, calls `logAuditEvent`, revalidates `/admin/clinics/[id]`.
  - `deleteAdminClinicNote(noteId, clinicId)`: deletes note, logs audit event.
  - `getClinicOffboardPrecheck(clinicId)`: read-only pre-check returning `clinicName`, `patientCount`, `memberCount`, `ownerCount`, `hasImmutableRecords` (counts `consent_forms` with `signed_at IS NOT NULL`, `encounter_addenda`, `inventory_movements` — safely handles missing tables/errors), `canSafeDelete`, `warnings[]`.
  - `offboardClinic({ clinicId, confirmSlug, allowWithPatients, reason })`: requires `clinics:delete` permission + `requireStepUp: true` (AAL2 if enabled), verifies `confirmSlug === clinic.slug`, logs audit event BEFORE calling `public.admin_delete_clinic_and_owner(clinicId, allowWithPatients)`, handles DB trigger rollback error messages cleanly without leaking internals, revalidates `/admin` and `/admin/clinics`.
- `/admin/(console)/clinics/[id]/page.tsx`: `force-dynamic`, `requirePlatformAdminPage()`, clean 404/error state.
- `ClinicDetailClient.tsx`:
  - Header with clinic name, effective status badge, Drift badge, WhatsApp quick-contact link, back link.
  - Quota usage progress bars (Providers, Staff, Locations, Specialties) with over-limit warning color.
  - Tabs: Overview (profile, owner, subscription actions), Team & Invites, Billing & Licenses (with link to GST invoice), Audit Log, Operator Notes (add/delete notes with preset tags: `pilot`, `vip`, `churn-risk`, `onboarding`, `billing-followup`).
  - Danger Zone card: "Run Offboarding Pre-check" → shows patient/member/immutable counts → requires typing clinic slug + optional checkbox if `patientCount > 0` + reason before calling `offboardClinic`.

---

## Task 4: Renewals & Dunning Queue + Stuck-Clinic Onboarding Radar (`/admin/renewals`)

**Files:**
- Create: `src/actions/admin-renewals.ts`
- Create: `src/app/admin/(console)/renewals/page.tsx`
- Create: `src/components/admin/RenewalsRadarClient.tsx`
- Create: `tests/admin-renewals-radar.test.ts`

**Requirements:**
- `src/actions/admin-renewals.ts`:
  - `getAdminRenewalsAndRadar()`: queries all clinics/subscriptions (paginated loop, no 200-cap), memberships, pending invitations, and recent audit timestamps.
  - Returns two datasets:
    1. **Renewals Queue**: clinics grouped by effective bucket (`grace_read_only`, `expired`, `d1` ≤1d, `d3` ≤3d, `d7` ≤7d, `d14` ≤14d), showing `planName`, `expiresAt`, `daysRemaining`, `lastRemindedBucket`, `lastRemindedAt`, `contactPhone` / `email` / `installationId`, `statusDrifted`.
    2. **Onboarding / Stuck-Clinic Radar**: clinics matching any signal: `no_subscription`, `no_specialty`, `unaccepted_invites` (expired or pending >48h), `zero_staff_besides_owner` (>3d old), `zero_patients` (>7d old). Never exposes patient PHI (count === 0 boolean only!).
  - `markRenewalReminderSent({ clinicId, bucket, channel })`: updates `clinic_subscriptions.last_reminded_bucket` + `last_reminded_at` when operator clicks WhatsApp send/mark-reminded, logs audit event.
- `RenewalsRadarClient.tsx`:
  - Two clean tabs: **Renewals & Dunning** (bucket filter chips, urgency badges, one-click WhatsApp renewal message pre-filled with clinic name, plan, expiry, renewal link, plus "Mark Sent" button) and **Onboarding Radar** (issue filter chips, clinic link to `/admin/clinics/[id]`, WhatsApp check-in link).

---

## Task 5: Fix `/admin/subscriptions` Bugs, Duplicate-UTR Check, Order Preview & GST Tax Invoice View

**Files:**
- Modify: `src/actions/platform-admin.ts`
- Modify: `src/components/admin/SubscriptionAdminClient.tsx`
- Modify: `src/components/admin/TransferLicenseTab.tsx`
- Create: `src/app/admin/subscriptions/orders/[id]/invoice/page.tsx`
- Create: `src/components/admin/SubscriptionTaxInvoiceClient.tsx`
- Create: `tests/admin-subscriptions-invoice.test.ts`

**Requirements:**
- Bug fixes in `src/actions/platform-admin.ts` (strictly preserving ALL `phase4-saas-licensing-and-faq.test.ts` regex contracts!):
  1. Add `revalidatePath('/admin')`, `revalidatePath('/admin/clinics')`, `revalidatePath('/admin/renewals')`, `revalidatePath('/admin/analytics')`, `revalidatePath('/admin/audit')` on approve, reject, revoke, manual issue, and transfer.
  2. Raise queue fetch cleanly with explicit pagination/metadata (`hasMoreOrders`, `hasMoreLicenses`, fetch up to 500 or explicit `limit=250` with count) and include `baseAmount`, `discountAmount`, `taxableAmount`, `gstPercent`, `gstAmount`, `billingAddress`, `couponCode` on `AdminSubscriptionOrderDTO`.
  3. Surface `utrDuplicateCount` (read-only cross-order check on normalized UTR so operators immediately spot any anomaly; DB partial unique index already blocks duplicates).
  4. In `transferClinicLicense`: if `subUpdateError` occurs after inserting replacement license, return explicit `subscriptionWarning` instead of silently swallowing the error!
  5. Add `cancelPendingSubscriptionOrder(orderId, reason)` for `pending_payment` orders with optimistic `.eq('status', 'pending_payment')` guard + audit log.
  6. Add `getAdminOrderInvoice(orderId)` returning full GST invoice DTO (clinic billing name/address/GSTIN, order number, line item, base/discount/taxable/CGST+SGST or IGST note, GST%, total, UTR last-4/masked, reviewed_at, approved status).
  7. In `SubscriptionAdminClient.tsx`: show GST breakdown details inside an Order Details dialog, show "Tax Invoice" link for approved orders (`/admin/subscriptions/orders/[id]/invoice`), add Cancel button for `pending_payment` orders, show `subscriptionWarning` banner if transfer returned one, and preserve `formatDateTime` (`Asia/Kolkata`, `timeZoneName: 'short'`), `role="alert"`, `overflow-x-auto`.
- Create `/admin/subscriptions/orders/[id]/invoice/page.tsx` + `SubscriptionTaxInvoiceClient.tsx`: clean print-ready GST Tax Invoice / Payment Receipt (`window.print()` button, print CSS hiding sidebar/buttons, masked UTR display option, currency formatting).

---

## Task 6: Revenue & Growth Analytics (`/admin/analytics`) + Plan/Coupon Lifecycle Insights

**Files:**
- Create: `src/actions/admin-analytics.ts`
- Create: `src/app/admin/(console)/analytics/page.tsx`
- Create: `src/components/admin/AdminAnalyticsClient.tsx`
- Modify: `src/actions/saas-admin.ts` (add subscriber counts to `listAdminPlans`, redemption drill-down + archive/delete unused coupon/plan actions)
- Modify: `src/components/admin/PlansAdminClient.tsx` (show active subscriber count badge, warn on price/quota edit when subscribers > 0, archive/delete unused plan button)
- Modify: `src/components/admin/CouponsAdminClient.tsx` (add redemption history dialog showing clinics/orders that used each coupon + delete unused coupon button)
- Create: `tests/admin-analytics-and-lifecycle.test.ts`

**Requirements:**
- `src/actions/admin-analytics.ts`:
  - `getAdminAnalyticsData(monthsBack = 12)`: paginated fetch of approved/rejected/pending orders, subscriptions, plans, coupons. Computes (pure helpers exported from `src/lib/licensing/admin-analytics-schema.ts` so they are unit-tested cleanly!):
    - Monthly revenue trend (`baseAmount`, `gstAmount`, `totalAmount`, `orderCount`) grouped by currency.
    - Revenue by plan & billing interval (`monthly`, `half_yearly`, `yearly`).
    - Conversion & retention KPIs: total paid clinics, trial→paid conversion %, active vs churned/expired count, ARPU (base excl. GST), coupon-attributed revenue & discount given.
    - Monthly GST filing summary rows (`month`, `currency`, `orderCount`, `taxableAmount`, `gstAmount`, `totalAmount`) ready for CSV export via `exportToCSV`.
- `AdminAnalyticsClient.tsx`: Recharts BarChart/AreaChart (responsive container, dark/light aware tooltip) for monthly revenue (Base vs GST) + plan breakdown table + currency switcher + "Export Monthly GST CSV" button.
- Plan & Coupon lifecycle:
  - `PlansAdminClient.tsx`: shows `subscriberCount` per plan; confirmation warning inside edit dialog if changing price/quotas while `subscriberCount > 0`; delete button enabled only when `subscriberCount === 0` and zero orders reference it.
  - `CouponsAdminClient.tsx`: "Redemptions" button opening modal with orders/clinics/discount amount/date using that coupon; delete button for coupons with `redemptionsCount === 0` and zero orders.

---

## Task 7: Admin Governance, Multi-Admin RBAC, MFA (`aal2`) Gate & Key Rotation Console (`/admin/settings`)

**Files:**
- Create: `src/actions/admin-governance.ts`
- Modify: `src/actions/subscriptions.ts` (wire `verifyLocalLicenseWithKeyring` using DB `license_signing_keys` active/retiring public keys + `LICENSE_SIGNING_PUBLIC_KEY_PEM` env fallback!)
- Create: `src/app/admin/(console)/settings/page.tsx`
- Create: `src/components/admin/GovernanceSettingsClient.tsx`
- Create: `tests/admin-governance-and-keys.test.ts`

**Requirements:**
- `src/actions/admin-governance.ts`:
  - Strictly requires `super_admin` (`governance:manage` / `keys:manage`).
  - **Platform Admins CRUD**: `listPlatformAdmins()`, `upsertPlatformAdmin({ email, role, requireAal2, isActive, notes })`, `removePlatformAdmin(id)`. Clearly displays env-bootstrapped `super_admin` count (never exposes raw `PLATFORM_ADMIN_EMAILS` emails list!) plus DB-managed operator rows and current operator's session AAL level (`aal1` / `aal2`).
  - **Key Rotation Registry**: `listLicenseSigningKeys()`, `registerLicenseSigningKey({ keyId, publicKeyPem, label, status })`, `updateLicenseSigningKeyStatus({ keyId, status })`. Validates `publicKeyPem` is a real ECDSA SPKI public key using `node:crypto.createPublicKey` and strictly rejects PRIVATE key PEMs (`PRIVATE KEY` marker or non-public key)! Shows which `key_id` is currently active for signing (boolean match against configured env key, never returns private key).
- Update `src/actions/subscriptions.ts` `resolveLicenseVerifier()`:
  - Keep existing `LICENSE_VERIFIER_MODE` and `LICENSE_SIGNING_PUBLIC_KEY_PEM` contract checks intact for `tests/phase4-saas-licensing-and-faq.test.ts`.
  - Add optional async keyring loader that fetches `active` / `retiring` keys from `license_signing_keys` (gracefully skipping if table doesn't exist yet) and merges with env `LICENSE_SIGNING_PUBLIC_KEY_PEM` (keyed by `LICENSE_KEY_ID || 'dpro-key-1'`), passing to `createKeyringLicenseVerifier()`.
- `/admin/(console)/settings/page.tsx` + `GovernanceSettingsClient.tsx`:
  - Two tabs: **Admin Roles & MFA** (operator roster, role badges, AAL2 toggle, current MFA session status banner) and **License Key Rotation** (register public key, status workflow `active` → `retiring` → `retired`, copy rollover checklist).

---

## Task 8: Final Whole-Branch Review, Systematic Bug Fixes & Full Verification

- Run `npm test`, `npx tsc --noEmit`, `npm run lint`, and `npm run build`.
- Generate full branch review package (`git diff main...HEAD`) and dispatch a fresh senior code reviewer subagent (`requesting-code-review` template) to review security, RBAC, SQL RLS, dark/light theme, edge cases, and test coverage.
- Fix any Critical/Important findings using systematic debugging root-cause checks + regression tests.
- Re-run verification commands and report exact branch, commits, files changed, verification output, and remaining follow-ups (e.g., applying migration `20261244_admin_panel_enhancements.sql` to Supabase).
