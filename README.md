# 🩺 Doctor's Pro — Global Multi-Specialty Doctor's Platform

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16.1.6-black?style=for-the-badge&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19.2.3-61DAFB?style=for-the-badge&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-blue?style=for-the-badge&logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4.x-38B2AC?style=for-the-badge&logo=tailwind-css" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Supabase-Auth_%26_Postgres-3ECF8E?style=for-the-badge&logo=supabase" alt="Supabase" />
  <img src="https://img.shields.io/badge/shadcn%2Fui-3.8.4-black?style=for-the-badge" alt="shadcn/ui" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Deploy-Vercel_(doctors--pro)-black?style=for-the-badge&logo=vercel" alt="Vercel" />
  <img src="https://img.shields.io/badge/Specialties-20_Packs-teal?style=for-the-badge" alt="20 Specialties" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="MIT License" />
  <img src="https://img.shields.io/badge/Version-1.0.0-blue?style=for-the-badge" alt="Version 1.0.0" />
</p>

A production-grade, **multi-tenant, multi-specialty clinic and practice management platform** built for **all doctor categories** — solo practitioners, visiting consultants across multiple clinics, and multi-doctor polyclinics. Defaults to **India / INR** (`en-IN`, `Asia/Kolkata`, `+91`, `GST`) and is globally configurable per clinic.

🔗 **Repository:** [https://github.com/Akai-Abd/doctors-pro](https://github.com/Akai-Abd/doctors-pro) *(rename from `skincare-clinic-management` in GitHub Settings)*  
📋 **Full PRD & Spec:** See [DoctorsPro.md](DoctorsPro.md) for complete architecture, RBAC, specialty matrix, and database specifications.

---

## ✨ Core Features

### Multi-Tenant Clinics, Multi-Doctor & RBAC
- **Organizations & Branches:** `clinics` + `clinic_locations` + `clinic_memberships` with 1-click clinic switching in the header for visiting doctors.
- **9 Granular Roles:** `clinic_owner`, `clinic_admin`, `doctor`, `nurse`, `medical_assistant`, `receptionist`, `pharmacist`, `lab_tech`, and `accountant` — enforced in both Server Actions (`requireClinicContext`) and PostgreSQL RLS.
- **Self-Serve Signup & 4-Step Onboarding:** `/signup` and `/onboarding` let any doctor select 1+ specialties, configure region/currency/timezone/locale/`SUPPORTED_DIAL_CODES` country dial code (with custom code fallback & strict normalization), `GST`/tax settings, and auto-seed starter service catalogs, Rx templates, and consent libraries.
- **Staff Invitations:** Expiring hashed single-use invite links (`/team` → `/invite/[token]`) with `accept_clinic_invitation` RPC hardened against self-promotion and concurrent suspension races.

### Universal Core EHR
- **Live OP Waiting Queue (`/queue`):** Token board across Scheduled → Checked In / Waiting → In Consultation → Completed.
- **Clinical Encounters (`/encounters`):** Structured **SOAP** notes, live ICD-10 `code_catalog` diagnosis search (`IcdCodeSearch`), specialty fields/widgets, confidential provider notes (hidden from non-clinical staff), quick links to patient certificates & referrals, and **immutable signed encounters** with timestamped addenda.
- **Clinical Safety Engine:** Drug-allergy cross-reactivity checks (Penicillin, Sulfa, NSAID, Cephalosporin, Fluoroquinolone, Macrolide, Aspirin, Paracetamol) backed by fail-closed allergy loading (`fetchActivePatientAllergies`) across prescriptions and treatment medicines, documented override capture, and overlapping appointment double-booking prevention.
- **Vitals, Allergies, Clinical Records & Orders:** Generated BMI, structured ICD-10 problem list (`code_catalog`), lab/imaging orders (`/orders`), follow-up recalls (`/recalls`), and the **Clinical Records** tab on `/patients/[id]` covering dental charting, immunizations, pregnancy tracking, printable medical certificates (with verification codes), and specialist referrals.
- **Atomic Prescriptions:** `create_prescription_atomic` RPC saves header + items transactionally with public verification codes (`/rx/verify/[code]`, zero PHI leaked).
- **Private PHI Storage, Audit Logs & Hardening:** `patient-photos`, `treatment-photos`, and `clinical-attachments` are private buckets served via short-lived signed URLs (`upsert: false`, patient clinic ownership verified, uploads audited), backed by an append-only `audit_logs` table (only FK `ON DELETE SET NULL` anonymization of `actor_user_id` is permitted after `auth.users` deletion), CSP/HSTS security headers in middleware, and sanitized server-action error handling.

### 20 Specialty Packs + Interactive Widgets
Every clinic can enable one or multiple specialties simultaneously — the sidebar, intake forms, encounter charts, vitals, templates, and consents adapt dynamically:
- **Primary & Core:** General Medicine / Family, Dermatology & Aesthetics (Body Map), Dentistry & Orthodontics (FDI 32-Tooth Odontogram), Pediatrics & Neonatology (Growth & Immunizations), Cardiology (Echo & NYHA), OB/GYN (LMP → EDD/GA Calculator), Orthopedics & Sports Med (ROM), Ophthalmology & Optometry (OD/OS Refraction Grid), ENT, Psychiatry & Mental Health (Auto-Scored PHQ-9 & GAD-7).
- **Specialist & Custom:** Neurology, Physiotherapy, Endocrinology & Diabetology, Gastroenterology, Pulmonology (PFT), Urology & Nephrology, Oncology (TNM/ECOG), General Surgery, Nutrition & Dietetics (Auto BMI/Macros), and **Custom Specialty** (no-code extensible).

### Operations, Public Flows & Patient Portal
- **Dashboard & Role-Gated Analytics:** Clean operational dashboard (no revenue clutter) + `/analytics` for owners/admins/accountants (collections, receivables, no-show rate).
- **Billing, Inventory & Exports:** Multi-currency invoicing (`GST`/tax aware), atomic **split payments**, **treatment packages** with session tracking, **insurance claims** lifecycle (`/billing`, `/billing/[id]`), **append-only pharmacy inventory movement ledger** (`/medicines`), and formula-injection-safe CSV exports.
- **Public Landing, Pricing, FAQ, Legal & Tokenized Flows:** Public landing page (`/` with `#pricing`) plus 9 public info pages (`/privacy`, `/terms`, `/cookies`, `/disclaimer`, `/security`, `/support`, `/guide`, `/pricing`, `/faq` with `FAQPage` JSON-LD), online booking (`/book/[clinicSlug]`), remote digital consent signing (`/consent/[token]`), and zero-PHI Rx verification (`/rx/verify/[code]`), all backed by `SECURITY DEFINER` RPCs and rate limiting.
- **SaaS Subscriptions, Direct UPI/UTR Payments & ECDSA Licensing:** Plan catalog with 18% GST transparency and coupon checks, clinic owner order & UTR submission, ECDSA P-256 keyring verification/activation (`license_signing_keys`), read-only 7-day grace mode banner preserving clinical reads/CSV exports, transfer requests (`/settings/subscription`), `7/3/1`-day expiry reminder scanning via `/api/cron/reminders` (recorded in `cron_runs`), and a full **SaaS Admin Console** (`/admin/*`) covering Overview, Clinics 360° + internal notes + safe offboarding, Renewals & Onboarding Radar, Revenue/GST Analytics, Plans & Coupons lifecycle, Audit & Health (with `Unknown actor` attribution and CSV export), Governance & Key Rotation (`super_admin`, `billing_desk`, `support` RBAC + optional `aal2` MFA), and License Issuer Console (`/admin/subscriptions` + print-ready GST invoices).
- **Patient Portal (`/portal`):** Passwordless magic-link login linked via `patients.portal_user_id` for read-only access to Appointments, Prescriptions, Labs, and Invoices.
- **WhatsApp Reminders:** Zero-dependency click-to-chat links with clinic-configurable dial codes and specialty-neutral aftercare/recall templates.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | Next.js 16.1.6 (App Router, Server Components, Server Actions, Turbopack) |
| **Language** | TypeScript 5.x (Strict) |
| **Runtime** | Node.js ≥ 24.15.0 |
| **Database & Auth** | Supabase (PostgreSQL 17, Auth, Private Storage, RLS, `SECURITY DEFINER` RPCs) |
| **Styling & UI** | Tailwind CSS 4.x, `tw-animate-css`, shadcn/ui (Radix UI primitives) |
| **Charts & Calendar** | Recharts 3.x, `react-big-calendar`, `date-fns` 4.x |
| **Forms & Validation** | React Hook Form 7.x + Zod 4.x |
| **Observability & Safety** | Upstash Redis REST rate limiter (w/ in-memory fallback) + PHI-scrubbing Sentry hook |
| **Deployment** | Vercel (`doctors-pro`) |

---

## ⚡ Getting Started

### 1. Clone & Install

```bash
git clone https://github.com/Akai-Abd/doctors-pro.git
cd doctors-pro
npm install
```

### 2. Environment Variables

Create `.env.local` (see `.env.example`):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_APP_NAME="Doctor's Pro"

# Optional — Distributed rate limiting (Vercel Marketplace Upstash also supports KV_REST_API_*)
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Optional — Error tracking (use sentryBeforeSendPhiScrubber from src/lib/observability/phi-scrub.ts)
SENTRY_DSN=
NEXT_PUBLIC_SENTRY_DSN=

# Optional — Cron authentication & service-role access for /api/cron/reminders and SaaS actions
CRON_SECRET=
SUPABASE_SERVICE_ROLE_KEY=

# Optional — SaaS subscriptions, ECDSA P-256 licensing & operator console
LICENSE_VERIFIER_MODE=local
LICENSE_SIGNING_PRIVATE_KEY_PEM=
LICENSE_SIGNING_PUBLIC_KEY_PEM=
LICENSE_KEY_ID=
PLATFORM_ADMIN_EMAILS=
SAAS_UPI_VPA=
SAAS_UPI_PAYEE_NAME=
SAAS_SUPPORT_WHATSAPP=

# Optional — Only set to "true" if exposing /setup in production (404s by default in production)
# ALLOW_PUBLIC_SETUP=false
```

### 3. Database Migrations (Applied in Order)

1. `20260101_initial_schema.sql` — Baseline schema
2. `20260507_consent_forms.sql` — Consent forms
3. `20261118_low_stock_and_sessions.sql` — Low-stock alerts & multi-session tracking
4. `20261119_multi_tenant_rls.sql` — Initial RLS scoping
5. `20261222_sync_live_schema_and_harden_rls.sql` — Schema sync & storage hardening
6. `20261223_phase0_canonical_schema_and_security.sql` — Canonical `medicine_catalog`, immutable `audit_logs`, private PHI buckets
7. `20261224_phase1_multi_tenant_clinics.sql` — `clinics`, `clinic_locations`, `clinic_memberships` (9 roles), `clinic_invitations`, per-clinic `patient_code`
8. `20261225_phase2_core_ehr.sql` — `encounters`, `patient_vitals`, `patient_allergies`, `patient_conditions`, `diagnostic_orders`/`results`, `referrals`, `medical_certificates`, `follow_up_recalls`, `code_catalog`, `create_prescription_atomic`
9. `20261226_phase3_specialty_tables.sql` — `custom_form_definitions`, `consent_templates`, `dental_chart_entries`, `immunizations`, `pregnancies`, `anc_visits`
10. `20261227_phase4_to_6_ops_and_portal.sql` — `payments`, `packages`, `patient_packages`, `insurance_claims`, `inventory_movements`, `consent_signing_tokens`, `notification_templates`
11. `20261228_phase7_public_rpcs_and_portal_rls.sql` — Scoped public booking/consent/Rx-verify RPCs, invite acceptance, patient portal RLS
12. `20261229_phase7b_revoke_anon_auth_only_rpcs.sql` — Revoke `PUBLIC`/`anon` execute from authenticated-only RPCs
13. `20261230_security_hardening.sql` — Fix cross-tenant RLS fallback, owner escalation, encounter immutability, child-table RLS, cross-tenant FK triggers, audit poisoning, storage policies, and invite acceptance hardening
14. `20261231_important_hardening.sql` — Advisory locks/TZ/phone validation for bookings, atomic appointment creation & onboarding RPCs, `email_confirmed_at` checks, least-privilege RLS, append-only `encounter_addenda`/`inventory_movements`/signed `consent_forms`, active colleague RLS, empty Rx code guard, and `booking_settings` enforcement
15. `20261232_revoke_trigger_fn_execute.sql` — Revoke direct execute on `enforce_cross_tenant_fk_match()` trigger function
16. `20261233_review_fixes.sql` — Close `clinic_memberships` self-owner RLS hole & privilege override protection, enforce `clinic_id IS NULL` + child-table FK matching, block signed encounter `DELETE`/timestamp tampering, verb-split `treatments`/`invoices` RLS, timestamp overlap checks & working-hours enforcement, `reschedule_appointment_atomic` & `create_invoice_atomic` RPCs, consent signature guard, and legacy paid invoice backfill
17. `20261234_fix_critical_audit_findings.sql` — Fix `accept_clinic_invitation` trigger collision, protect `patients.clinic_id`/`portal_user_id`, revoke direct `encounters.confidential_notes` `SELECT` + add guarded RPC + enforce signing on `INSERT`/`UPDATE`, lock `create_prescription_atomic` against doctor impersonation, reconcile `treatments.current_session`/`doctor_notes`, and add `mark_invoice_paid_atomic` RPC
18. `20261235_fix_critical_and_important_audit_findings.sql` — Block spoofed `patients.portal_user_id` on `INSERT` (`BEFORE INSERT OR UPDATE` trigger), prevent non-owner self-promotion via `clinic_invitations` trigger + invite guard, fix `accept_clinic_invitation` suspension TOCTOU (`FOR UPDATE` + `ROW_COUNT`), and check `payment_status` for `cancelled`/`void`/`refunded` in `mark_invoice_paid_atomic`
19. `20261236_allow_audit_log_actor_null_on_user_delete.sql` — Keep `audit_logs` append-only while allowing `auth.users` `ON DELETE SET NULL` cascade to anonymize `actor_user_id` only after the referenced user row is deleted
20. `20261237_add_delete_test_clinic_and_owner_rpc.sql` — Add `service_role`-only `admin_delete_clinic_and_owner` RPC (fails closed if patient records exist unless `p_allow_with_patients => true`)
21. `20261238_align_rbac_defaults.sql` — Align Postgres RLS policies and `SECURITY DEFINER` RPCs (`create_appointment_atomic`, `reschedule_appointment_atomic`, `create_invoice_atomic`, `mark_invoice_paid_atomic`) with multi-doctor hospital RBAC defaults
22. `20261239_backfill_missing_hardening.sql` — Forward-only backfill of missing security & integrity hardening (`20261233`–`20261235`) for privilege field protection, cross-tenant FK triggers, encounter immutability, and `confidential_notes` isolation
23. `20261240_phase3_ops_rpcs_and_rls.sql` — Align `payments`, `patient_packages`, `insurance_claims`, and `inventory_movements` RLS with `20261238`, attach cross-tenant FK triggers, and add atomic RPCs (`record_invoice_payment_atomic`, `consume_patient_package_session_atomic`, `record_inventory_movement_atomic`)
24. `20261241_phase4_saas_subscriptions_and_licenses.sql` — Add `subscription_plans` (3 seeded tiers), `subscription_coupons` (`service_role`-only), `clinic_subscriptions`, `subscription_orders` (normalized unique UTR partial index), `clinic_licenses`, and `service_role`-only `approve_subscription_order_atomic` RPC
25. `20261242_phase4_followups_rls_and_rpc.sql` — Split `public.packages` write RLS to `clinic_owner`/`clinic_admin` only and harden `approve_subscription_order_atomic` (`FOR SHARE` plan lock + atomic `ON CONFLICT` expiry stacking)
26. `20261243_admin_license_metadata.sql` — Add `service_role`-only `admin_license_records` table for license type (`order`/`manual`/`transfer`), client metadata, and replacement lineage
27. `20261244_admin_panel_enhancements.sql` — Add `service_role`-only `cron_runs`, `platform_admins` (DB-managed RBAC + optional `require_aal2`), `admin_clinic_notes`, `license_signing_keys` (ECDSA P-256 public keyring), plus `get_admin_overview_metrics_v2` and `delete_unused_coupon_atomic` RPCs
28. `20261245_rename_clinic_annual_plan.sql` — Rename `clinic-annual` plan display copy from "Clinic Annual" to "Hospital Annual" while preserving the slug
29. `20261246_update_subscription_plans_hospital_copy.sql` — Update seeded `subscription_plans` descriptions and location bullets to "hospital" wording
30. `20261247_tighten_storage_limits_and_fix_attachment_default.sql` — Tighten private PHI bucket file size limits (`patient-photos` 1 MB, `treatment-photos` 2 MB, `clinical-attachments` 5 MB) and set `clinical_attachments.category` default to `'other'`
31. `20261248_consent_signatures_to_storage.sql` — Add private immutable `consent-signatures` Storage bucket, `consent_forms.signature_storage_path`, and `service_role`-only remote consent signing RPCs
32. `20261249_fix_consent_rpc_chr0.sql` — Remove `chr(0)` check in `submit_public_consent_with_storage_path` to avoid PostgreSQL error `54000`
33. `20261250_subscription_drift_transition_rpc.sql` — Add idempotent `service_role`-only `transition_drifted_subscriptions` RPC for `grace_read_only` and `expired` lifecycle transitions

### 4. Scripts

```bash
npm run dev      # Development server (http://localhost:3000)
npm test         # Run Node test suite (347 tests, 102 suites across 31 files via node --test)
npm run test:e2e # Run Playwright smoke suite (e2e/smoke.spec.ts)
npx tsc --noEmit # TypeScript strict typecheck
npm run lint     # ESLint check
npm run build    # Production Next.js build
```

CI workflows in `.github/workflows/`:
- `db-integration.yml` — Boots PostgreSQL 17 with `anon`, `authenticated`, and `service_role` stubs, applies all 33 migrations in order, and runs `tests/db-security-integration.sql`.
- `deploy.yml` — Deploys to Vercel.

---

## 📂 Project Structure

```bash
├── .github/workflows/       # CI DB security integration (Postgres 17) & Vercel deploy
├── src/
│   ├── actions/             # 30 Server Action modules (clinic, team, encounters, clinical, revenue-ops, inventory-ledger, anc-visits, custom-forms, subscriptions, platform-admin, saas-admin, admin-clinics, admin-renewals, admin-analytics, admin-governance, prescriptions, medicines, treatments, treatment-catalog, treatment-medicines, prescription-templates, consent-forms, invoices, public-flows, storage-signed, patients, appointments, ...)
│   ├── app/
│   │   ├── (dashboard)/     # Role- & specialty-adaptive routes (dashboard, queue, encounters, orders, recalls, results, analytics, team, patients, appointments, treatments, treatment-catalog, prescriptions, prescription-templates, billing, consent-forms, medicines, settings, settings/subscription)
│   │   ├── admin/           # SaaS Admin Console (login, overview, clinics/[id], renewals, analytics, plans, coupons, audit, settings, subscriptions, subscriptions/orders/[id]/invoice)
│   │   ├── page.tsx         # Public multi-specialty landing page with #pricing (authenticated users route to workspace)
│   │   ├── pricing/, faq/   # Standalone SaaS pricing & FAQ (with JSON-LD)
│   │   ├── privacy/, terms/, cookies/, disclaimer/, security/, support/, guide/ # 7 public legal, trust & documentation pages
│   │   ├── api/health/      # Readiness endpoint
│   │   ├── api/cron/reminders/ # Constant-time CRON_SECRET daily recall/appointment + 7/3/1-day expiry reminder endpoint
│   │   ├── book/[clinicSlug]/ # Public online booking
│   │   ├── consent/[token]/ # Public remote consent signing
│   │   ├── invite/[token]/  # Staff invitation acceptance
│   │   ├── onboarding/      # 4-step clinic & specialty wizard (with dial code selector)
│   │   ├── portal/          # Magic-link Patient Portal
│   │   ├── rx/verify/[code]/# Zero-PHI Rx verification
│   │   ├── setup/           # Dev/guarded initial setup (404 in prod unless ALLOW_PUBLIC_SETUP=true)
│   │   └── signup/, login/, forgot-password/, update-password/ # Authentication
│   ├── components/          # UI, encounters, specialties (DynamicFieldRenderer & widgets), portal, public, team, etc.
│   ├── lib/
│   │   ├── auth/            # 9-role / 32-permission RBAC matrix, active clinic context & platform-admin allowlist
│   │   ├── clinical/        # Fail-closed allergy loader (allergies.ts), drug-allergy & overlap safety engine (safety.ts), BMI, Naegele's Rule, PHQ-9/GAD-7
│   │   ├── licensing/       # ECDSA P-256 license engine, GST pricing math, grace-mode policy & Zod schemas
│   │   ├── notifications/   # Constant-time cron auth, recall planner & 7/3/1-day subscription expiry scanner
│   │   ├── observability/   # PHI-scrubbing hook for Sentry/logs (extended keys + Error serialization)
│   │   ├── specialties/     # 20-category Specialty Pack Registry
│   │   ├── brand.ts         # Centralized branding, locales, timezones, currencies & SUPPORTED_DIAL_CODES
│   │   ├── faq-data.ts      # Structured FAQ categories & XSS-safe FAQPage JSON-LD builder
│   │   ├── rate-limit.ts    # Upstash / KV REST / in-memory fixed-window limiter
│   │   ├── storage-urls.ts  # Private signed URL helpers
│   │   └── whatsapp.ts      # Dial code validation/normalization & WhatsApp click-to-chat links
├── e2e/                     # Playwright smoke test suite (smoke.spec.ts)
├── supabase/migrations/     # 33 ordered PostgreSQL migrations (55 RLS tables live)
├── tests/                   # 31 TypeScript suites (347 tests, 102 suites) + db-security-integration.sql
└── DoctorsPro.md            # Complete Product Requirements Document (PRD)
```

---

## ℹ️ Implementation Status (Phases 1–4 + SaaS Admin Console Complete)

- **UI-Wired in App:** Multi-tenant RBAC & team role management (`/team`), clinic settings sync (`/settings`), **Custom Form Builder** (`/settings` → Custom Forms tab) with runtime rendering inside encounters via `DynamicFieldRenderer`, onboarding with `SUPPORTED_DIAL_CODES` & custom dial code validation (`/onboarding`), public landing page (`/` with `#pricing`) & 9 public info pages (`/privacy`, `/terms`, `/cookies`, `/disclaimer`, `/security`, `/support`, `/guide`, `/pricing`, `/faq`), **SaaS direct UPI/UTR subscription ordering, ECDSA P-256 keyring license activation, read-only grace mode banner & transfer requests** (`/settings/subscription`), **unified RBAC SaaS Admin Console** (`/admin`, `/admin/clinics`, `/admin/clinics/[id]`, `/admin/renewals`, `/admin/analytics`, `/admin/plans`, `/admin/coupons`, `/admin/audit`, `/admin/settings`, `/admin/subscriptions`, `/admin/subscriptions/orders/[id]/invoice` with `PLATFORM_ADMIN_EMAILS` bootstrap + DB-managed `super_admin`/`billing_desk`/`support` roles and optional `aal2` MFA), encounters with draft save/sign/addenda and ICD-10 `code_catalog` diagnosis search (`/encounters`), patient Clinical Records tab on `/patients/[id]` (dental charting, immunizations, pregnancy tracker with lazy-loading **ANC follow-up visits**, printable medical certificates, and specialist referrals), **split invoice payments, treatment packages & insurance claims** (`/billing`, `/billing/[id]`), **append-only pharmacy inventory movement ledger** (`/medicines`), PHQ-9/GAD-7 scales with Q9 safety alert, fail-closed drug-allergy cross-reactivity checks across prescriptions & treatment medicines, medicine & treatment CRUD with strict validation, atomic prescription issuance & `/rx/verify/[code]`, tokenized public booking & remote consent signing, patient portal (`/portal`), treatment results gallery (`/results`), private signed photo uploads, fixed-window rate limiting (`src/lib/rate-limit.ts`), authenticated daily reminder cron (`/api/cron/reminders` with **7/3/1-day subscription expiry reminders** and `cron_runs` observability), PHI-scrubbed Sentry error tracking (`src/instrumentation.ts`), Playwright smoke tests (`e2e/smoke.spec.ts`), CSP/HSTS middleware headers, and server-side audit logging (`logAuditEvent`).

## 🪪 License

Licensed under the [MIT License](LICENSE).

---

<p align="center">
  <b>Built By ABDURRAHMAN ❤️</b>
</p>
