# 📋 Product Requirements Document (PRD)

## Doctor's Pro — Global Multi-Specialty Doctor's Platform

| Field               | Value                                                |
| ------------------- | ---------------------------------------------------- |
| **Product Name**    | Doctor's Pro                                         |
| **Package / Slug**  | `doctors-pro`                                        |
| **Version**         | 1.0.0                                                |
| **Repository**      | https://github.com/Akai-Abd/doctors-pro              |
| **Author**          | Akai-Abd                                             |
| **Last Updated**    | 2026-12-25                                           |
| **Default Region**  | India / INR (`en-IN`, `Asia/Kolkata`, `+91`, `GST`)  |
| **Status**          | Active — Production Ready                            |
| **License**         | MIT                                                  |
| **Deployment**      | Vercel (`doctors-pro`) + Supabase (`ap-south-1`)     |

---

## 1. Executive Summary

**Doctor's Pro** is a production-grade, **multi-tenant, multi-specialty clinic and EHR platform** engineered for **every doctor category** — from solo practitioners and visiting consultants working across multiple clinics to full multi-doctor polyclinics.

Built on a **Modular Core EHR + Declarative 20-Category Specialty Pack Registry**, Doctor's Pro eliminates one-size-fits-all clutter: each clinic enables only the specialties it practices, and each staff member sees only the modules and PHI permitted by their RBAC role.

---

## 2. Architecture

```mermaid
flowchart TB
    subgraph Client["Next.js 16 App Router (Turbopack)"]
        CoreUI["Core EHR Workspace\n(Queue, SOAP, Rx, Labs, Billing)"]
        SpecHost["Specialty Registry Host\n(20 Packs + Interactive Widgets)"]
        PublicUI["Public & Portal Flows\n(/book, /consent, /rx/verify, /portal)"]
    end

    subgraph Domain["Domain & Safety Layer (src/lib/)"]
        RBAC["RBAC & Clinic Context\n(9 Roles, 32 Permissions, Switcher)"]
        Safety["Clinical Safety Engine\n(Fail-Closed Allergy, Overlap, BMI, PHQ-9/GAD-7)"]
        Specs["Specialty Pack Registry\n(Dynamic Fields, Templates, Terminologies)"]
        Comp["Compliance Utilities\n(Audit Logger, PHI Scrubber, Rate Limiter)"]
    end

    subgraph Data["Supabase PostgreSQL 17 (55 RLS Tables + Service-Role RPCs)"]
        Tenant["Multi-Tenant Core\n(clinics, locations, memberships, invites)"]
        EHR["Universal Core EHR\n(encounters, vitals, allergies, ICD-10, orders)"]
        Ext["Specialty, Ops & SaaS Tables\n(odontogram, vaccines, ANC, payments, subscriptions, licenses)"]
        Storage["Private PHI Buckets\n(Signed URLs Only)"]
    end

    CoreUI --> RBAC
    SpecHost --> Specs
    PublicUI --> Safety
    RBAC --> Tenant
    Safety --> EHR
    Specs --> Ext
    Comp --> Storage
```

### Multi-Tenant Model & 9 Roles
- Every clinical/financial table is scoped by `clinic_id`, enforced in Server Actions (`requireClinicContext(permission)`) **and** PostgreSQL RLS (`is_clinic_member`, `has_clinic_role`).
- Visiting doctors belong to multiple clinics via `clinic_memberships` and switch workspaces directly from the header.
- **Roles (9 Roles, 32 Granular Permissions):** `clinic_owner`, `clinic_admin`, `doctor`, `nurse`, `medical_assistant`, `receptionist`, `pharmacist`, `lab_tech`, `accountant`.
- **Patient Role:** Magic-link authentication mapped via `patients.portal_user_id` (protected against spoofing on both `INSERT` and `UPDATE` by `trg_protect_patient_tenant_and_portal`) with read-only RLS strictly scoped to the patient's own records.
- **Regional Onboarding Defaults:** Defaults to India (`IN`, `en-IN`, `Asia/Kolkata`, `INR`, `+91`, `GST`) with clinic-level selection for currencies, timezones, locales, and `SUPPORTED_DIAL_CODES` (plus custom dial code entry validated and normalized via `normalizeDialCode` / `isValidDialCode`).

---

## 3. Complete 20-Category Specialty Matrix

| # | Key | Specialty | Highlighted Widget / Extension |
|---|---|---|---|
| 1 | `general_medicine` | General Medicine / Family | Chronic disease & preventive tracking |
| 2 | `dermatology` | Dermatology & Aesthetics | Body Site Map, Fitzpatrick, photo comparison |
| 3 | `dentistry` | Dentistry & Orthodontics | Interactive FDI 32-tooth Odontogram |
| 4 | `pediatrics` | Pediatrics & Neonatology | Growth metrics & Immunization tracker |
| 5 | `cardiology` | Cardiology | LVEF, NYHA class, ECG/Echo metrics |
| 6 | `obgyn` | Obstetrics & Gynecology | Naegele's Rule LMP → EDD/GA/Trimester calculator |
| 7 | `orthopedics` | Orthopedics & Sports Med | Joint pain & ROM tracker |
| 8 | `ophthalmology` | Ophthalmology & Optometry | OD/OS Refraction & IOP grid |
| 9 | `ent` | ENT (Otolaryngology) | Otoscopy, nasal/throat, SNOT-22 |
| 10 | `psychiatry` | Psychiatry & Mental Health | Auto-scored PHQ-9 & GAD-7 + confidential notes |
| 11 | `neurology` | Neurology | GCS, MMSE, cranial nerves |
| 12 | `physiotherapy` | Physiotherapy & Rehab | Modalities, ROM progression, exercise plans |
| 13 | `endocrinology` | Endocrinology & Diabetology | HbA1c, TSH, diabetic foot exam |
| 14 | `gastroenterology` | Gastroenterology | Bristol scale, endoscopy summary |
| 15 | `pulmonology` | Pulmonology | Spirometry / PFT (FEV1, FEV1/FVC, PEFR) |
| 16 | `urology_nephrology` | Urology & Nephrology | eGFR, creatinine, IPSS |
| 17 | `oncology` | Oncology | TNM staging, ECOG, cycle planner |
| 18 | `general_surgery` | General Surgery | ASA grade, operative & wound logs |
| 19 | `nutrition_dietetics` | Nutrition & Dietetics | Auto BMI, body fat %, macro targets |
| 20 | `custom` | Custom / Integrative | Extensible via `custom_form_definitions` |

---

## 4. Security, Privacy & Compliance Readiness

- **Row Level Security:** Enabled on **55/55** tables across the 33 migrations in live Supabase (`ap-south-1`, Mumbai, PostgreSQL 17.12).
- **Private PHI Storage:** `patient-photos`, `treatment-photos`, and `clinical-attachments` are private buckets accessed solely via short-lived signed URLs (`src/lib/storage-urls.ts`, `src/actions/storage-signed.ts`) with patient clinic ownership checks, `upsert: false`, and upload audit logging.
- **Immutable & Append-Only Records:** Append-only `audit_logs` (mutation trigger blocked; `20261236` permits only the `auth.users` `ON DELETE SET NULL` FK cascade to anonymize `actor_user_id` after user deletion), signed `encounters` (corrections only via append-only `encounter_addenda`), append-only `inventory_movements`, and immutable signed `consent_forms`.
- **Hardened Access Control & Anti-Escalation:**
  - `trg_protect_patient_tenant_and_portal` (`BEFORE INSERT OR UPDATE`) blocks cross-tenant patient moves and spoofed `portal_user_id` on both insert and update.
  - `trg_prevent_self_clinic_invitation` and TOCTOU-hardened `accept_clinic_invitation` (`FOR UPDATE` + `ROW_COUNT` check) block non-owner self-promotion and concurrent suspension races.
  - `encounters.confidential_notes` is protected by revoked direct `SELECT` + guarded `get_encounter_confidential_notes` RPC.
  - `mark_invoice_paid_atomic` rejects `cancelled`/`void`/`refunded` invoices on both `status` and `payment_status`, and avoids duplicate audit logs for already-paid invoices.
- **20 Database RPCs (Least-Privilege):**
  - *Public tokenized (rate-limited):* `get_public_clinic_for_booking`, `get_public_booked_slots`, `create_public_booking`, `get_public_consent_by_token`, `submit_public_consent_by_token`, `verify_prescription_code`.
  - *Authenticated-only (`anon` revoked):* `accept_clinic_invitation`, `create_clinic_and_onboard`, `create_appointment_atomic`, `reschedule_appointment_atomic`, `create_prescription_atomic`, `create_invoice_atomic`, `mark_invoice_paid_atomic`, `record_invoice_payment_atomic`, `consume_patient_package_session_atomic`, `record_inventory_movement_atomic`, `get_encounter_confidential_notes`, `link_patient_portal_user`.
  - *Service-role-only (`PUBLIC`/`anon`/`authenticated` revoked):* `admin_delete_clinic_and_owner` (fails closed when patient records exist unless `p_allow_with_patients => true`), `approve_subscription_order_atomic` (atomic order approval, coupon redemption cap check, expiry stacking, subscription upsert, and ECDSA-signed license issuance), `get_admin_overview_metrics_v2` (drift-aware, multi-currency, GST-split overview KPIs), `delete_unused_coupon_atomic` (row-locked `FOR UPDATE` deletion guard).
- **SaaS Operator RBAC & Key Rotation:** `requirePlatformAdminPage` / `requirePlatformAdminAction` (`src/lib/auth/require-platform-admin.ts`) combine env-allowlist bootstrap (`PLATFORM_ADMIN_EMAILS` → `super_admin`) with DB-managed `platform_admins` roles (`super_admin`, `billing_desk`, `support`) and optional `require_aal2` MFA enforcement. All `/admin/*` pages including `/admin/subscriptions` enforce least-privilege RBAC consistently (`subscriptions:read`, `subscriptions:approve`, `licenses:issue`, `licenses:revoke`, `governance:manage`, `keys:manage`, etc.). ECDSA P-256 verification uses `license_signing_keys` via `loadKeyringVerifier` (retired keys strictly rejected; fails closed on DB outages).
- **Clinical Safety & Error Hygiene:** Fail-closed allergy verification (`fetchActivePatientAllergies` in `src/lib/clinical/allergies.ts`) blocks prescription and treatment-medicine saves on database lookup errors; all Server Actions sanitize errors (regression-tested so raw `error.message` never leaks); invalid times are rejected by `findOverlappingAppointment`.
- **Edge Headers, Setup Guard, Rate Limiting & Error Scrubbing:**
  - `src/lib/supabase/middleware.ts` enforces exact/boundary public-path matching, `Content-Security-Policy`, `Strict-Transport-Security` (production), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
  - `/setup` returns `404` in production unless `ALLOW_PUBLIC_SETUP === 'true'`.
  - Upstash / Vercel `KV_REST_API_*` fixed-window limiter (with in-memory fallback) and `sentryBeforeSendPhiScrubber` (redacts emails, phones, names, clinical notes/content/reasons, allergies, license/tax IDs, medicine names, base64 signatures, and scrubs `Error` fields).

### Implementation Status: UI-Wired (Phases 1–4 + SaaS Admin Console Complete)
- **UI-Wired:** Clinic onboarding (including `SUPPORTED_DIAL_CODES` + custom dial code validation), RBAC team invites & role editing, encounter draft/sign/addenda, ICD-10 `code_catalog` diagnosis search (`IcdCodeSearch` in `/encounters`), Patient Clinical Records tab on `/patients/[id]` (dental charting, immunizations, pregnancy tracker with lazy-loading **ANC follow-up visits**, printable medical certificates with verification codes, and specialist referrals), PHQ-9/GAD-7 with Q9 safety alert, fail-closed drug-allergy checks across prescriptions & treatment medicines, medicine & treatment CRUD with validation, **split invoice payments, treatment packages & insurance claims** (`/billing`, `/billing/[id]`), **append-only pharmacy inventory movement ledger** (`/medicines`), **Custom Form Builder** (`/settings` → Custom Forms tab) with runtime rendering inside encounters via `DynamicFieldRenderer`, atomic Rx + `/rx/verify/[code]` (with `rateLimited` state handling), public landing page (`/` with `#pricing`) & 9 public info/legal/pricing/FAQ pages (`/privacy`, `/terms`, `/cookies`, `/disclaimer`, `/security`, `/support`, `/guide`, `/pricing`, `/faq`), **SaaS direct UPI/UTR subscription orders, ECDSA P-256 keyring verification/activation, read-only grace mode banner, and transfer requests** (`/settings/subscription`), **unified RBAC SaaS Admin Console** (`/admin`, `/admin/clinics`, `/admin/clinics/[id]`, `/admin/renewals`, `/admin/analytics`, `/admin/plans`, `/admin/coupons`, `/admin/audit`, `/admin/settings`, `/admin/subscriptions`, `/admin/subscriptions/orders/[id]/invoice`), public booking & remote consent, magic-link patient portal, treatment results gallery (`/results`), signed photo uploads, fixed-window rate limiting, authenticated daily reminder cron (`/api/cron/reminders` including **7/3/1-day subscription expiry reminders** and `cron_runs` logging), PHI-scrubbed Sentry error tracking, Playwright smoke tests (`e2e/smoke.spec.ts`), and audit logging (with redacted-actor attribution distinguishing `Unknown actor` from `System`).

> **Compliance Notice:** Legal compliance for **India DPDP Act 2023**, **GDPR**, or **US HIPAA** requires executing vendor DPAs/BAAs and enabling appropriate paid backup/password-security tiers (e.g., Supabase Pro PITR, Vercel Pro/Enterprise for commercial use).

---

## 5. Key Routes

| Route | Purpose | Access |
|---|---|---|
| `/` | Public multi-specialty landing page with `#pricing` section (authenticated users route to workspace) | Public |
| `/pricing`, `/faq` | Standalone SaaS pricing plans (filter tabs, GST transparency, coupon bar) & structured FAQ with `FAQPage` JSON-LD | Public |
| `/privacy`, `/terms`, `/cookies`, `/disclaimer`, `/security`, `/support`, `/guide` | Legal policies, security overview, user guide & support | Public |
| `/signup`, `/login`, `/forgot-password`, `/update-password`, `/onboarding` | Authentication & 4-step hospital/specialty setup | Public / Authenticated |
| `/setup` | Initial setup (404 in production unless `ALLOW_PUBLIC_SETUP=true`) | Dev / Flag-gated |
| `/dashboard` | Clean operational overview (no revenue cards) | Clinic members |
| `/queue` | Live OP waiting room & token board | Clinical & Reception |
| `/encounters`, `/encounters/new`, `/encounters/[id]` | SOAP notes, specialty widgets, lock & addenda | Clinical roles |
| `/orders`, `/recalls` | Labs/imaging inbox & follow-up reminders | Clinic roles |
| `/patients`, `/appointments`, `/treatments`, `/treatment-catalog`, `/results` | Core patient, scheduling, procedure, catalog & signed-photo gallery workflows | Scoped by RBAC |
| `/prescriptions/*`, `/prescription-templates`, `/medicines`, `/consent-forms` | Rx issuance/print, reusable templates, inventory & signed consents | Scoped by RBAC |
| `/billing`, `/analytics` | GST/tax invoicing & role-gated clinic analytics | Finance / Owner / Admin |
| `/team`, `/invite/[token]`, `/settings`, `/settings/subscription` | Staff RBAC invites/acceptance, clinic configuration, custom forms & SaaS subscription/UPI/license management | Owner / Admin / Invited |
| `/admin`, `/admin/login`, `/admin/clinics`, `/admin/clinics/[id]` | SaaS Admin Console overview, operator login, clinic directory & Clinic 360° (quotas, notes, offboarding) | Platform Operator (RBAC) |
| `/admin/renewals`, `/admin/analytics`, `/admin/plans`, `/admin/coupons` | Renewals/onboarding radar, revenue & GST analytics, plan/coupon lifecycle management | Platform Operator (RBAC) |
| `/admin/audit`, `/admin/settings` | Audit logs (CSV export, health, drift reconcile, cron history), multi-admin RBAC/MFA & ECDSA key rotation | Platform Operator (`audit:read` / `super_admin`) |
| `/admin/subscriptions`, `/admin/subscriptions/orders/[id]/invoice` | License Issuer Console (UTR approval, manual issuance, transfers, revocations) & print-ready GST invoices | Platform Operator (`subscriptions:read` / scoped mutations) |
| `/book/[clinicSlug]`, `/consent/[token]`, `/rx/verify/[code]` | Public tokenized flows (rate-limited) | Public |
| `/portal` | Passwordless magic-link Patient Portal | Linked patients |
| `/api/health`, `/api/cron/reminders` | Service readiness endpoint & `CRON_SECRET`-authenticated daily recall/appointment + 7/3/1-day subscription expiry cron | Public / Bearer cron secret |

---

## 6. Verification Baseline (Phases 1–4 + SaaS Admin Console Complete)

- **TypeScript:** `npx tsc --noEmit --incremental false` — 0 errors
- **Tests:** `npm test` (`node --test tests/*.test.ts`) — 347/347 passed (102 suites across 31 test files)
- **Lint:** `npm run lint` — 0 errors
- **Build:** `npm run build` — passed (exit 0; 77 `page.tsx`/`route.ts` files under `src/app/`)
- **Database:** 33 ordered migrations (`20260101` → `20261250_subscription_drift_transition_rpc.sql`), 55/55 live RLS tables in Supabase (`ap-south-1`, PostgreSQL 17.12), including `admin_clinic_notes`, `cron_runs`, `license_signing_keys`, `platform_admins`, `get_admin_overview_metrics_v2`, `delete_unused_coupon_atomic`, `validate_public_consent_token_for_signing`, `submit_public_consent_with_storage_path`, and `transition_drifted_subscriptions` (all strictly `service_role`-only)
- **CI:** `.github/workflows/db-integration.yml` runs all migrations against PostgreSQL 17 (with `anon`, `authenticated`, and `service_role` stubs) + `tests/db-security-integration.sql`.

---

<p align="center"><b>Built By ABDURRAHMAN ❤️</b></p>
