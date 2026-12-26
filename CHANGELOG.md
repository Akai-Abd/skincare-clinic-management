# 📝 Changelog

All notable changes to **Doctor's Pro** (formerly SkinCare Clinic Pro) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased] - 2026-12-26

### Fixed
- **Public Footer Copyright Notice (`src/components/public/PublicLinksFooter.tsx`):** Appended `All rights reserved.` to the copyright line (`© 2026 Doctor's Pro · Abdurrahman · India. All rights reserved.`) and added a regression assertion in `tests/public-pages.test.ts`.
- **Landing Page & Pricing Mobile/Tablet Responsiveness (`src/app/page.tsx`, `src/app/pricing/page.tsx`, `src/components/landing/*`, `src/components/public/PublicLinksFooter.tsx`):** Optimized the public landing page and standalone `/pricing` page (and shared `PricingSection` / `LandingNavbar` / `PublicLinksFooter`) across 320px–1280px viewports: switched both root wrappers to `overflow-x-clip` with safe-area footer padding, moved `LandingNavbar` inline nav/CTA breakpoint from `md:` to `lg:` (tightening `lg:` spacing to eliminate 1024px overflow) with scrollable landscape-safe mobile `Sheet` drawer and 44px touch targets, stacked `HeroPreview` tabs vertically on narrow phones to prevent clipping, balanced 2-column mobile/tablet `TrustStrip` and `PatientFlowsSection` grids, added 1→2→3→4 column responsive progression in `SpecialtyShowcase`, stacked full-width mobile hero/CTA/security actions, switched `PricingSection` billing filters to a 4-column segmented bar and stacked coupon input/button below `sm:`, added `pr-8` close-button clearance to `PricingSection` `DialogHeader`, added `shrink-0` to inline icons in `HeroPreview` and `RoleSecuritySection`, hid orphan dot separators on wrapped mobile footer links, and added regression assertions in `tests/mobile-responsive.test.ts` (352/352 tests passing).
- **Landing Page Root Route (`src/app/page.tsx`):** Removed the server-side authenticated redirect (`resolveAuthenticatedRedirect` / `getPostLoginRoute`) from `/` so `doctorspro.eu.cc` always renders the public landing page, including for signed-in users without an active clinic membership (who were previously bounced to `/onboarding`). Post-login redirects in `/login` and `/auth/callback` remain unchanged. Updated `tests/landing-page.test.ts` accordingly.

### Security & Hardening
- **Subscription Read-Only Write Enforcement:** Added `src/lib/licensing/write-guard.ts` and `requireClinicWriteContext` in `src/lib/auth/clinic-context.ts`, enforcing read-only mode across core and secondary mutations (`patients`, `appointments`, `encounters`, `prescriptions`, `treatments`, `invoices`, `revenue-ops`, `inventory-ledger`, `consent-forms`, `clinical`, `anc-visits`, `custom-forms`, `medicines`, `treatment-catalog`, `treatment-medicines`, `prescription-templates`, `communication-logs`, `storage-signed`, `public-flows`, `team.ts:inviteTeamMember`, `clinic.ts:updateClinicSettings`, `storage.ts:uploadClinicLogo`, and `src/app/(dashboard)/results/actions.ts:deleteTreatmentPhoto`) while keeping clinical reads, CSV exports, and staff offboarding (`revokeInvitation`, `updateMemberRole`) available. Logged missing `SUPABASE_SERVICE_ROLE_KEY` explicitly in write-guard and dashboard layout checks instead of silently failing open.
- **Public Coupon Rate Limiting & Portal Error Sanitization:** Rate-limited `validateCouponPublic` (`20 req / 60s` per IP with `'anon'` fallback via shared `src/lib/http/client-key.ts`) and sanitized error toasts/logs in `src/components/portal/PatientPortalClient.tsx` (now single-line JSON `{ level, event, code }`).
- **Centralized PHI-Safe Logging & Shared Service Client:** Added `src/lib/observability/action-log.ts` (`logActionError` and `logActionErrorCode`) and `src/lib/supabase/service.ts` (`getServiceRoleSupabaseClient` cached with SHA-256 key fingerprinting to handle same-length key rotation); removed duplicate `service_role` client factories, local `log*Error` wrappers across 11 modules, and the duplicate `getCouponClientKey` helper. Also logged failed orphan signature deletions in `src/actions/public-flows.ts`.

### Reliability, Migrations & Performance
- **Subscription Drift Persistence & Cron Safety (`20261250_subscription_drift_transition_rpc.sql`):** Added idempotent `service_role`-only `transition_drifted_subscriptions` RPC, stopped marking unsent recalls/expiry alerts while `ReminderDispatcher` runs in `noop` mode, imported shared `GRACE_PERIOD_DAYS` from `src/lib/licensing/subscription-policy.ts`, and added deterministic ordering before `.limit(500)` on cron reminder queries.
- **Health Readiness Probe & CI Smoke Gate:** Upgraded `GET /api/health` to probe Supabase `/auth/v1/health` with a `2000ms` timeout and require `response.ok` (`2xx`) so invalid keys/URLs (`401`/`403`/`404`) fail readiness with HTTP `503`; gated public Playwright smoke checks in `.github/workflows/deploy.yml`.
- **Dashboard & Patient Query Bounds:** Bounded dashboard window queries (`.limit(1000)` and `.lte('appointment_date', formattedToday)` on `allAppointments`), anchored patient `created_at` month counts in `ctx.clinic.timezone`, dropped legacy `skin_concern` select, and bounded the 5 patient profile history queries to `.limit(100)` with cap notices.

### Earlier Unreleased Migrations (`20261245`–`20261249`)
- `20261245_rename_clinic_annual_plan.sql` & `20261246_update_subscription_plans_hospital_copy.sql` — Updated seeded plan display wording from "clinic" to "hospital".
- `20261247_tighten_storage_limits_and_fix_attachment_default.sql` — Tightened private PHI bucket limits (`patient-photos` 1 MB, `treatment-photos` 2 MB, `clinical-attachments` 5 MB) and set `clinical_attachments.category` default to `'other'`.
- `20261248_consent_signatures_to_storage.sql` & `20261249_fix_consent_rpc_chr0.sql` — Moved consent signatures to the private immutable `consent-signatures` Storage bucket with `service_role`-only signing RPCs and removed the `chr(0)` check that triggered PostgreSQL error `54000`.

### Tooling & Documentation
- Added `tests/docs-sync.test.ts` (including `CHANGELOG.md` latest-migration check), `tests/review-fixes.test.ts`, and ignored `test-results/` in `.gitignore`.
- Updated RLS table count copy from `45` to `55` on the landing page and Security Overview (`src/lib/landing-data.ts`, `src/app/security/page.tsx`, `tests/landing-page.test.ts`) to match the live 55-table schema.

### ✨ Phase 4 Complete — SaaS Growth, Direct UPI/UTR Payments, Licensing & Expiry Reminders
- **SaaS Schema & Atomic Approval RPC (`20261241_phase4_saas_subscriptions_and_licenses.sql`):** Added `subscription_plans` (3 seeded tiers), `subscription_coupons` (`service_role`-only), `clinic_subscriptions`, `subscription_orders` (normalized unique UTR partial index blocking replay), `clinic_licenses`, and `service_role`-only `approve_subscription_order_atomic` RPC with row locking, coupon cap checks, and expiry stacking.
- **ECDSA P-256 Licensing & GST Policy:** Added `src/lib/licensing/ecdsa-license.ts` (deterministic canonicalization, native `node:crypto` ECDSA P-256 sign/verify, `LicenseVerifier` adapter), `src/lib/licensing/subscription-policy.ts` (18% GST pricing math, coupon clamping, 7-day read-only grace mode evaluator), and `src/lib/licensing/subscription-schema.ts`.
- **Public Pricing & FAQ (`/#pricing`, `/pricing`, `/faq`):** Added `PricingSection` with interval filters, GST transparency, honest coupon note, and WhatsApp-linked CTAs; registered `/pricing` and `/faq` in `PUBLIC_INFO_PAGES`; added `src/lib/faq-data.ts` with 6 categories and XSS-safe `FAQPage` JSON-LD.
- **Clinic Subscription & Activation UI (`/settings/subscription`):** Added `src/actions/subscriptions.ts`, `SubscriptionManager`, and dashboard `SubscriptionBanner` supporting server-priced orders, UTR submission, ECDSA key activation (with downgrade & suspended guards), license transfer requests, and read-only grace prompts.
- **Platform Operator Approval Console (`/admin/subscriptions`):** Added `src/lib/auth/platform-admin.ts` (fail-closed verified-email allowlist), `src/actions/platform-admin.ts`, and `SubscriptionAdminClient` for approving orders (signing ECDSA keys atomically), rejecting orders, and revoking licenses.
- **Subscription Expiry Reminders (`7/3/1` Days):** Extended `src/lib/notifications/reminder-dispatcher.ts` (`findExpiringSubscriptions`) and `src/app/api/cron/reminders/route.ts` to scan active/trial subscriptions expiring in `7`, `3`, or `1` days, mark `last_reminded_bucket` + `last_reminded_at` idempotently in chunks, degrade cleanly if `clinic_subscriptions` is unavailable, and report `expiringSubscriptionsFound` (zero PHI / zero emails).
- **Final Review Hardening (`20261242_phase4_followups_rls_and_rpc.sql`):** Wired browser Sentry (`src/instrumentation-client.ts`) and DSN-gated Next.js 16 `onRequestError` (`src/instrumentation.ts`), bounded/ordered the cron expiry query with bucket-window guards against renewal races, guarded `activateLicenseKey` updates against `expires_at` downgrade TOCTOU, reset/deduped `IcdCodeSearch` per `patientId`, split `public.packages` write RLS to `clinic_owner`/`clinic_admin`, and hardened `approve_subscription_order_atomic` (`FOR SHARE` plan lock + concurrent `ON CONFLICT` expiry stacking).

### ✨ Phase 3 Complete — Revenue, Inventory, ANC & Custom Form Builder
- **Atomic Ops RPCs & RLS (`20261240_phase3_ops_rpcs_and_rls.sql`):** Aligned `payments`, `patient_packages`, `insurance_claims`, and `inventory_movements` RLS with `20261238`, attached cross-tenant FK triggers, and added `record_invoice_payment_atomic`, `consume_patient_package_session_atomic`, and `record_inventory_movement_atomic` RPCs.
- **Revenue Operations (`/billing`, `/billing/[id]`):** Added `src/actions/revenue-ops.ts`, `src/lib/billing/revenue-ops-schema.ts`, `PaymentsPanel`, `PackagesPanel`, and `InsuranceClaimsPanel` with RBAC gating and surfaced query errors.
- **Append-Only Inventory Ledger (`/medicines`):** Added `src/actions/inventory-ledger.ts`, `src/lib/inventory/ledger-schema.ts`, and `InventoryLedgerPanel` backed by atomic stock updates.
- **OB/GYN ANC Follow-Up Visits (`/patients/[id]`):** Added `src/actions/anc-visits.ts`, `src/lib/clinical/anc-schema.ts`, and lazy-loading `AncVisitsPanel` inside `PatientClinicalRecords`.
- **Custom Form Builder & Encounter Runtime Rendering (`/settings`, `/encounters`):** Added `src/lib/forms/custom-form-schema.ts`, `src/actions/custom-forms.ts`, and `CustomFormsBuilder` under `/settings`, and wired active `encounter`-scoped custom forms into `EncounterWorkspaceClient` via `DynamicFieldRenderer` with prototype-pollution-safe storage under `specialty_data.custom_forms[formId]`.

### ✨ Phase 2 Complete — Production Operations, Cron Automation & Smoke Tests
- **Reminder Cron (`/api/cron/reminders`):** Added constant-time SHA-256 `CRON_SECRET` auth (`verifyCronBearerToken`), `buildDueReminderBatch`, chunked idempotent recall marking, `vercel.json` daily cron schedule, and aggregate-only JSON output.
- **PHI-Scrubbed Error Tracking & Smoke Tests:** Added `src/instrumentation.ts`, `sentry.client.config.ts`, `sentry.server.config.ts` wired to `sentryBeforeSendPhiScrubber`, middleware CSP DSN origin parsing, and Playwright smoke tests (`e2e/smoke.spec.ts`, `playwright.config.ts`).

### ✨ Phase 1 Complete — Core Clinical Wiring & Docs Sync
- **Clinical Records & ICD-10 Search:** Added `IcdCodeSearch` (`code_catalog` lookup) inside `/encounters` and wired `PatientClinicalRecords` on `/patients/[id]` (dental charting, immunizations, pregnancy tracking, printable medical certificates, and specialist referrals).

---

## [1.0.0] - 2026-12-22

### 🚀 Platform Transformation — Doctor's Pro
- **Rebrand & Regional Defaults:** Renamed package/project to **Doctor's Pro** (`doctors-pro`, Vercel project `doctors-pro`, `NEXT_PUBLIC_APP_NAME="Doctor's Pro"`), defaulting to **India / INR** (`en-IN`, `Asia/Kolkata`, `+91`, `GST`) while supporting global per-clinic configuration. Replaced `Skincare.md` with `DoctorsPro.md`.
- **Multi-Tenant Clinics & RBAC:** Added `clinics`, `clinic_locations`, `clinic_memberships` (9 roles, visiting multi-clinic doctors), `clinic_invitations`, `/signup`, 4-step `/onboarding` wizard, `/team` manager, `/invite/[token]`, and header clinic switcher.
- **Universal Core EHR:** Added `encounters` (SOAP + immutable signed trigger + addenda), `patient_vitals` (auto-BMI), `patient_allergies`, `patient_conditions`, ICD-10 `code_catalog`, `diagnostic_orders`/`results`, `clinical_attachments`, `referrals`, `medical_certificates`, `follow_up_recalls`, `/queue`, `/orders`, `/recalls`, and `/analytics`.
- **20 Specialty Packs + Widgets:** Declarative registry (`src/lib/specialties/`) covering 20 medical categories with dynamic field renderer and interactive charts (Dental FDI Odontogram, Derm Body Site Map, OB/GYN Naegele calculator, Ophthalmology OD/OS refraction grid, Psychiatry PHQ-9/GAD-7 auto-scorer, and metric cards).
- **Clinical Safety & Security:** Drug-allergy cross-reactivity checks with documented override reasons, atomic `create_prescription_atomic` RPC, appointment overlap prevention, private PHI storage buckets with signed URLs, append-only `audit_logs`, Upstash/`KV_REST_API_*` rate limiter, and `sentryBeforeSendPhiScrubber`.
- **Public Tokenized Flows & Patient Portal:** Live `/book/[clinicSlug]`, `/consent/[token]`, zero-PHI `/rx/verify/[code]`, and magic-link `/portal` backed by scoped `SECURITY DEFINER` RPCs (with `anon` revoked from authenticated-only RPCs).
- **Migrations Applied Live:** All 12 migrations (`20260101` → `20261229`) applied to Supabase `qmsnyqdwdvfzeongfbwq` (`ap-south-1`).

---

## [0.2.3] - 2026-11-19

### 🔒 Security & Multi-Tenancy
- **Multi-Tenant RLS Scoping:** Added migration (`supabase/migrations/20261119_multi_tenant_rls.sql`) to safely backfill legacy unassigned records and enforce strict `doctor_id = auth.uid()` RLS policies across all clinical, patient, catalog, inventory, and invoice tables.

### ⚡ Query Optimization & Bounds
- **Postgres Array Filtering in Results:** Replaced in-memory JavaScript photo filtering with database-level array condition `.or('before_photos.neq.{},after_photos.neq.{}')`.
- **Date-Bounded Appointments:** Scoped appointment queries to an active window (1 month back through upcoming schedule) with contact join.
- **Server Pagination for Patients:** Added server-side pagination with Next.js 16 `searchParams` and range queries (`from`, `to`, `count`) with prev/next navigation.

### 💬 WhatsApp Patient Engagement
- **1-Click WhatsApp Reminders:** Created zero-dependency deep link utility (`src/lib/whatsapp.ts`) and integrated 1-click WhatsApp appointment reminder buttons into `AppointmentsClient`.

### 🛡️ Architecture & Automated Verification
- **Patient Server Actions:** Unified patient creation, updates, and deletion into `src/actions/patients.ts` with server-side validation and path revalidation.
- **CSV Formula Injection Sanitization:** Hardened `export-csv.ts` to neutralize spreadsheet formula injection vulnerabilities (`=`, `+`, `-`, `@`).
- **Vitest Test Suite:** Added Vitest with 11 automated unit tests across CSV sanitization, WhatsApp message construction, and invoice financial calculations.

### 🎨 UI & Localization Polish
- **INR Currency Symbol:** Standardized Revenue KPI card on dashboard with `lucide-react` `IndianRupee` icon for consistent INR currency representation.

---

## [0.2.2] - 2026-11-19

### 🔔 Inventory & Clinical Enhancements
- **Low-Stock Inventory Alerts:** Added configurable `min_stock_alert` threshold to `medicines` table with database migration (`20261118_low_stock_and_sessions.sql`). Added visual amber warning badges to `MedicinesTable` when stock drops below threshold, and proactive alerts inside `NotificationDropdown` to prevent stockouts during clinical procedures.
- **Multi-Session Treatment Tracking:** Added `session_number` and `total_sessions` to `treatments` table with database migration. Added inputs in `TreatmentForm`, session badges (e.g., `Session 2 of 5`) in `TreatmentsTable`, and course progress counters in patient treatment histories.

### 📤 Data Export
- **Zero-Dependency CSV Exports:** Added browser-based `exportToCSV` utility (`src/lib/export-csv.ts`) with custom column mappers and sanitization. Added one-click "Export CSV" buttons to `PatientsTable`, `InvoicesTable`, `MedicinesTable`, and `TreatmentsTable`.

### ⚡ Performance & SSR Optimizations
- **Auth Session Memoization:** Wrapped server-side `getAuthUser()` in React's `cache()` in `src/lib/supabase/server.ts` to deduplicate repetitive `auth.getUser()` network round-trips within the same SSR request lifecycle.
- **Dashboard Server Parallelization:** Parallelized doctor profile lookup with dashboard metric aggregation using `Promise.all` and removed invalid column queries.
- **Sparkline Query Optimization:** Reduced historical data aggregation window for sparklines from 6 months to 2 months, cutting query processing and payload sizes.

### 🧹 Code Quality & Strict Type Safety
- **Zero-Warning ESLint Clean-up:** Resolved all 56 ESLint warnings across 30+ files (unused variables, hooks dependencies, unescaped entities, explicit any casts).
- **TypeScript Strictness:** Fixed schema variance with React Hook Form and Zod on treatment forms and medicine dialogues; verified 100% clean type compilation with `npx tsc --noEmit`.

---

## [0.2.1] - 2026-11-18

### 🔒 Security & Authentication
- **Password Recovery Page:** Added dedicated `/update-password` page for completing password resets via Supabase Auth (`updateUser`).
- **Auth Error Handling:** Added `/auth/auth-code-error` route with user-facing recovery guidance for invalid or expired auth codes.
- **Sanitized Credentials:** Removed hardcoded default passwords and placeholders from `/login` and `/setup` pages.
- **Baseline Migration:** Added `supabase/migrations/20260101_initial_schema.sql` defining 11 core tables, foreign keys, cascades, indexes, and comprehensive Row Level Security (RLS) policies.

### ⚡ Performance & Dashboard Refactor
- **Streamlined Dashboard UI:** Removed redundant `TreatmentStatistics` widget to simplify layout and improve initial render speed.
- **Optimized Chart Loading:** Implemented dynamic Next.js imports (`ssr: false`) with pulsing skeleton loaders for `RevenueAreaChart` and `TopTreatmentsChart`.
- **KPI Sparklines:** Added 7-week weekly-aggregated sparklines to KPI cards (Patients, Appointments, Treatments, Revenue).
- **Responsive Sizing:** Fixed Recharts `ResponsiveContainer` dimension calculations to prevent layout shift during renders.

### 🛠️ Runtime & Tooling
- **Node.js Engine:** Updated runtime requirement to `>= 24.15.0` (pinned via `.nvmrc`).
- **ESLint Configuration:** Updated `eslint.config.mjs` for Next.js 16 flat config compatibility.

### 📚 Documentation
- **PRD (`Skincare.md`):** Updated complete specification to v0.2.1 including new auth routes, streamlined dashboard spec, and database migrations.
- **README (`README.md`):** Complete redesign with accurate stack badges, setup instructions, SQL migration guidelines, and updated ERD.

---

## [0.2.0] - 2026-05-07

### ✨ Major Features
- **UI/UX Overhaul:** Introduced glassmorphism aesthetic with dark-first theme, ambient glows, and CSS animations.
- **Interactive Analytics:** Added Recharts widgets with live Supabase aggregation (Revenue Area Chart, Top Treatments, Treatment Breakdown, Patient Growth, Heatmap).
- **Digital Consent Forms:** Added consent form creation, status tracking, and digital signature capture with HTML5 canvas pad (`/consent-forms`, `20260507_consent_forms.sql`).
- **Prescription Templates:** Added reusable prescription templates grouped by skin concern (`/prescription-templates`).
- **Treatment Catalog:** Added configurable service catalog with default duration and pricing (`/treatment-catalog`).
- **Treatment Medicines:** Added granular medicine tracking linked to treatments (dosage, frequency, timing, instructions).
- **Communication Logs:** Added logging for patient calls, WhatsApp, email, and SMS inside patient detail tabs.
- **Header Notifications:** Added notification dropdown with automatic lookup of today's/tomorrow's appointments.

---

## [0.1.2] - 2026-03-19

### 🚀 Improvements & Fixes
- **INR Currency Support:** Standardized billing and revenue formatting to Indian Rupee (INR / ₹) with compact Intl formatting.
- **Invoice Management:** Added invoice delete action and fixed invoice line-item calculations.
- **Profile Photos:** Added patient photo upload capability to `PatientForm`.
- **Gallery Deletion Fixes:** Fixed Supabase Storage photo deletion by adding storage DELETE policy and absolute URL resolution.
- **Mobile Navigation:** Added responsive mobile drawer (`MobileSidebar`) with hamburger trigger.
- **Clinic Branding:** Added custom sidebar logo display.

---

## [0.1.1] - 2026-02-17

### 🎉 Initial Release
- **Core Architecture:** Next.js 16 App Router + Supabase (PostgreSQL, Auth, Storage).
- **Patient Records:** Patient creation, search, filtering, and detail tabs.
- **Appointment Scheduling:** Interactive calendar powered by `react-big-calendar`.
- **Clinical Records:** Treatment recording, medicine inventory, and printable prescriptions and invoices.
- **Performance:** Integrated `@vercel/speed-insights`.
