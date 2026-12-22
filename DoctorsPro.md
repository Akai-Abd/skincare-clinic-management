# 📋 Product Requirements Document (PRD)

## Doctor's Pro — Global Multi-Specialty Doctor's Platform

| Field               | Value                                                |
| ------------------- | ---------------------------------------------------- |
| **Product Name**    | Doctor's Pro                                         |
| **Package / Slug**  | `doctors-pro`                                        |
| **Version**         | 1.0.0                                                |
| **Repository**      | https://github.com/Akai-Abd/doctors-pro              |
| **Author**          | Akai-Abd                                             |
| **Last Updated**    | 2026-12-22                                           |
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
        RBAC["RBAC & Clinic Context\n(9 Roles, Multi-Clinic Switcher)"]
        Safety["Clinical Safety Engine\n(Drug-Allergy, Overlap, BMI, PHQ-9/GAD-7)"]
        Specs["Specialty Pack Registry\n(Dynamic Fields, Templates, Terminologies)"]
        Comp["Compliance Utilities\n(Audit Logger, PHI Scrubber, Rate Limiter)"]
    end

    subgraph Data["Supabase PostgreSQL 17 (45 RLS Tables + 11 RPCs)"]
        Tenant["Multi-Tenant Core\n(clinics, locations, memberships, invites)"]
        EHR["Universal Core EHR\n(encounters, vitals, allergies, ICD-10, orders)"]
        Ext["Specialty & Ops Tables\n(odontogram, vaccines, ANC, payments, tokens)"]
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
- **Roles:** `clinic_owner`, `clinic_admin`, `doctor`, `nurse`, `medical_assistant`, `receptionist`, `pharmacist`, `lab_tech`, `accountant`.
- **Patient Role:** Magic-link authentication mapped via `patients.portal_user_id` with read-only RLS strictly scoped to the patient's own records.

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

- **Row Level Security:** Enabled on **45/45** public tables in Supabase (`ap-south-1`, Mumbai).
- **Private PHI Storage:** `patient-photos`, `treatment-photos`, and `clinical-attachments` are private buckets accessed solely via short-lived signed URLs (`src/lib/storage-urls.ts`, `src/actions/storage-signed.ts`).
- **Immutable Records:** Append-only `audit_logs` (mutation trigger blocked) and signed `encounters` (corrections allowed only via `encounter_addenda`).
- **Zero-PHI Public Endpoints:** Scoped `SECURITY DEFINER` RPCs for `/book/[clinicSlug]`, `/consent/[token]`, `/rx/verify/[code]` with `anon` revoked from authenticated-only RPCs (`accept_clinic_invitation`, `create_prescription_atomic`, `link_patient_portal_user`).
- **Rate Limiting & Error Scrubbing:** Upstash / Vercel `KV_REST_API_*` fixed-window limiter (with in-memory fallback) and `sentryBeforeSendPhiScrubber` for redacting emails, phones, names, notes, allergies, and base64 signatures.

### Implementation Status: UI-Wired vs Library-Ready
- **UI-Wired:** Clinic onboarding, RBAC team invites & role editing, encounter draft/sign/addenda, PHQ-9/GAD-7 with Q9 safety alert, drug-allergy checks, atomic Rx + `/rx/verify/[code]`, public booking & remote consent, magic-link patient portal, signed photo uploads, fixed-window rate limiting, and audit logging.
- **Library-Ready / Schema-Ready:** `sentryBeforeSendPhiScrubber` (pass to Sentry SDK when `SENTRY_DSN` is enabled), plus DB schema & actions for `packages`/`patient_packages`, `insurance_claims`, `inventory_movements`, `code_catalog`, `custom_form_definitions`, `medical_certificates`, and `referrals`.

> **Compliance Notice:** Legal compliance for **India DPDP Act 2023**, **GDPR**, or **US HIPAA** requires executing vendor DPAs/BAAs and enabling appropriate paid backup/password-security tiers (e.g., Supabase Pro PITR + Leaked Password Protection, Vercel Pro/Enterprise for commercial use).

---

## 5. Key Routes

| Route | Purpose | Access |
|---|---|---|
| `/signup`, `/login`, `/onboarding` | Auth & 4-step clinic/specialty setup | Public / Authenticated |
| `/dashboard` | Clean operational overview (no revenue cards) | Clinic members |
| `/queue` | Live OP waiting room & token board | Clinical & Reception |
| `/encounters`, `/encounters/new`, `/encounters/[id]` | SOAP notes, specialty widgets, lock & addenda | Clinical roles |
| `/orders`, `/recalls` | Labs/imaging inbox & follow-up reminders | Clinic roles |
| `/patients`, `/appointments`, `/treatments`, `/medicines` | Core clinic workflows | Scoped by RBAC |
| `/billing`, `/analytics` | GST/tax invoicing & role-gated clinic analytics | Finance / Owner / Admin |
| `/team`, `/invite/[token]` | Staff RBAC invites & acceptance | Owner / Admin / Invited |
| `/book/[clinicSlug]`, `/consent/[token]`, `/rx/verify/[code]` | Public tokenized flows (rate-limited) | Public |
| `/portal` | Passwordless magic-link Patient Portal | Linked patients |
| `/api/health` | Service readiness endpoint | Public |

---

## 6. Verification Baseline (v1.0.0)

- **TypeScript:** `npx tsc --noEmit` — 0 errors
- **Tests:** `npm test` — 55/55 passed (19 suites)
- **Lint:** `npm run lint` — 0 errors
- **Build:** `npm run build` — 41/41 routes built
- **Live DB:** 17 ordered migrations (`phase0` → `20261234_fix_critical_audit_findings`), plus CI SQL security integration tests (`tests/db-security-integration.sql`).

---

<p align="center"><b>Built By ABDURRAHMAN ❤️</b></p>
