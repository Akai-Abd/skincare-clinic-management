# Public Legal, Trust & User Guide Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 7 publicly accessible, unauthenticated legal, trust, support, and user guide pages tailored for Indian hospitals (`Abdurrahman`, `313.abdurrahman@gmail.com`, India jurisdiction), linked from `/login`, `/signup`, and each other.

**Architecture:** Centralize operator/legal metadata (`APP_LEGAL` in `src/lib/brand.ts`) and the single route registry (`PUBLIC_INFO_PAGES` / `PUBLIC_INFO_PATHS` in `src/lib/public-pages.ts`) with zero Next.js runtime imports so middleware, UI components, and Node unit tests share one source of truth. Render all 7 Server Component routes inside a reusable dark-glass `PublicInfoShell` matching `/login` and `/signup`, and add a compact `PublicLinksFooter` beneath both auth forms while allowlisting all 7 paths in `src/lib/supabase/middleware.ts`.

**Tech Stack:** Next.js 16.1.6 (App Router, Server Components), React 19, TypeScript 5, Tailwind CSS 4, Lucide React, Node 24 built-in test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-23-public-legal-and-guide-pages-design.md`

## Global Constraints

- Operator / Legal Owner: `Abdurrahman`
- Support & Grievance Email: `313.abdurrahman@gmail.com`
- Jurisdiction: `India` (DPDP Act 2023, IT Act 2000 & IT (SPDI) Rules 2011, Clinical Establishments Act 2010, NMC regulations & Telemedicine Practice Guidelines, EHR Standards for India)
- Effective Date: `2026-12-23` | Version: `1.0`
- User-facing copy must use **hospital** (not "clinic") matching commit `22190e4`.
- Zero new npm dependencies.
- Do not modify database schemas, migrations, RLS policies, auth logic, or `src/app/layout.tsx` `robots` metadata.
- Do not mention or prompt about Supabase `auth_leaked_password_protection` (per `AGENTS.md`).
- Must pass `npx tsc --noEmit`, `npm test`, `npm run lint`, and `npm run build`.

## Review Focus

- Unauthenticated route prefix matching: `/privacy-admin` or `/guides` must **not** match `isPublicInfoPath`, while `/privacy` and `/guide#section` or `/privacy/sub` behave cleanly.
- Short-viewport clipping on `/login`: replacing `h-screen overflow-hidden` with `min-h-screen overflow-x-hidden py-8 px-4 flex-col gap-6` ensures the sign-in card and footer links remain reachable via scrolling on mobile/small laptops.
- Overclaiming compliance or wrong terminology: none of the 7 pages may claim formal HIPAA/DPDP certification without noting vendor DPA/BAA and counsel-review caveats, and none may reference `auth_leaked_password_protection` or use outdated placeholder emails.
- Accurate feature & role representation in `/guide` and `/security`: all 9 RBAC role labels, 20 specialty packs, and key routes (`/book/[clinicSlug]`, `/consent/[token]`, `/rx/verify/[code]`, `/portal`, `/queue`, `/encounters`, `/billing`) must match the actual codebase (`src/lib/auth/permissions.ts`, `src/lib/specialties/`).
- Active-link & print accessibility: `PublicInfoShell` must mark the active nav link with `aria-current="page"`, include semantic landmarks (`<header>`, `<nav>`, `<main>`, `<article>`, `<footer>`), and use `scroll-mt-24` on section anchors so sticky headers do not cover jumped headings.

---

### Task 1: Shared Legal Metadata, Public Route Registry & Middleware Allowlist

**Files:**
- Modify: `src/lib/brand.ts`
- Create: `src/lib/public-pages.ts`
- Modify: `src/lib/supabase/middleware.ts`
- Create: `tests/public-pages.test.ts`

**Interfaces:**
- Produces in `src/lib/brand.ts`:
  - `APP_LEGAL` with readonly fields: `operatorName`, `contactEmail`, `grievanceOfficerName`, `grievanceOfficerEmail`, `jurisdiction`, `effectiveDate`, `version`.
- Produces in `src/lib/public-pages.ts`:
  - `export interface PublicInfoPage { href: string; label: string; shortLabel: string; description: string; category: 'legal' | 'trust' | 'docs' }`
  - `export const PUBLIC_INFO_PAGES: readonly PublicInfoPage[]` (7 entries: `/privacy`, `/terms`, `/disclaimer`, `/security`, `/cookies`, `/guide`, `/support`)
  - `export const PUBLIC_INFO_PATHS: readonly string[]`
  - `export function isPublicInfoPath(pathname: string): boolean`
- Consumes in `src/lib/supabase/middleware.ts`: `PUBLIC_INFO_PATHS` spread into `getPublicPaths()`.

- [ ] **Step 1: Write the failing test in `tests/public-pages.test.ts`**

  Test:
  - `APP_LEGAL` contains exact values (`operatorName: 'Abdurrahman'`, `contactEmail: '313.abdurrahman@gmail.com'`, `grievanceOfficerName: 'Abdurrahman'`, `grievanceOfficerEmail: '313.abdurrahman@gmail.com'`, `jurisdiction: 'India'`, `effectiveDate: '2026-12-23'`, `version: '1.0'`).
  - `PUBLIC_INFO_PAGES` has exactly 7 unique `href` values: `/privacy`, `/terms`, `/disclaimer`, `/security`, `/cookies`, `/guide`, `/support`, all with non-empty `label`, `shortLabel`, and `description`.
  - `isPublicInfoPath` returns `true` for each exact path and nested sub-paths (`/privacy/v1`), and `false` for `/dashboard`, `/privacy-admin`, `/guides`, and `/login`.
  - `src/lib/supabase/middleware.ts` imports and spreads `PUBLIC_INFO_PATHS` in `getPublicPaths()`.

- [ ] **Step 2: Run test to verify it fails**

  Run: `node --test tests/public-pages.test.ts`
  Expected: FAIL (`Cannot find module '../src/lib/public-pages.ts'` / `APP_LEGAL` not exported).

- [ ] **Step 3: Implement `APP_LEGAL`, `src/lib/public-pages.ts`, and update `src/lib/supabase/middleware.ts`**

  - Add `APP_LEGAL` export to `src/lib/brand.ts` (keeping `APP_BRAND` and existing exports untouched).
  - Create `src/lib/public-pages.ts` with pure TypeScript (no Next.js imports) defining the 7 pages, `PUBLIC_INFO_PATHS`, and boundary-safe `isPublicInfoPath(pathname)` matching `pathname === path || pathname.startsWith(`${path}/`)`.
  - Import `PUBLIC_INFO_PATHS` in `src/lib/supabase/middleware.ts` and include `...PUBLIC_INFO_PATHS` inside `getPublicPaths()`.

- [ ] **Step 4: Run test to verify it passes**

  Run: `node --test tests/public-pages.test.ts`
  Expected: PASS (all assertions pass).

- [ ] **Step 5: Commit**

  ```bash
  git add src/lib/brand.ts src/lib/public-pages.ts src/lib/supabase/middleware.ts tests/public-pages.test.ts
  git commit -m "feat: add public legal metadata, route registry, and middleware allowlist"
  ```

---

### Task 2: Reusable Public Reading Shell & Auth Footer Links

**Files:**
- Create: `src/components/public/PublicInfoShell.tsx`
- Create: `src/components/public/PublicLinksFooter.tsx`
- Modify: `src/app/login/page.tsx`
- Modify: `src/app/signup/page.tsx`

**Interfaces:**
- Produces in `src/components/public/PublicInfoShell.tsx`:
  - `export interface InfoSection { id: string; title: string }`
  - `export function PublicInfoShell(props: { currentPath: string; badge: string; title: string; subtitle: string; sections: readonly InfoSection[]; showLegalNotice?: boolean; children: React.ReactNode })`
  - `export function InfoSectionCard(props: { id: string; title: string; children: React.ReactNode })` (applies `scroll-mt-24` and consistent dark-glass card styling)
- Produces in `src/components/public/PublicLinksFooter.tsx`:
  - `export function PublicLinksFooter(props: { className?: string })`
- Consumes in `src/app/login/page.tsx` & `src/app/signup/page.tsx`: `<PublicLinksFooter />`.

- [ ] **Step 1: Extend `tests/public-pages.test.ts` with component & auth-page wiring tests**

  Assert:
  - `src/components/public/PublicInfoShell.tsx` uses semantic `<header>`, `<nav`, `<main>`, `<article>`, `<footer>`, `aria-current`, `scroll-mt-24`, and references `APP_LEGAL`.
  - `src/components/public/PublicLinksFooter.tsx` renders links from `PUBLIC_INFO_PAGES`.
  - `src/app/login/page.tsx` imports `PublicLinksFooter`, renders `<PublicLinksFooter`, and uses `min-h-screen` (no `h-screen overflow-hidden`).
  - `src/app/signup/page.tsx` imports `PublicLinksFooter` and renders `<PublicLinksFooter`.

- [ ] **Step 2: Run test to verify the new assertions fail**

  Run: `node --test tests/public-pages.test.ts`
  Expected: FAIL (`PublicInfoShell.tsx` does not exist).

- [ ] **Step 3: Create `PublicInfoShell.tsx`, `PublicLinksFooter.tsx`, and update `/login` and `/signup`**

  - `PublicInfoShell.tsx`: Server Component (no `'use client'` needed). Matches `/login` dark-glass aesthetic (black ground + subtle teal/blue radial gradients), sticky header with brand link to `/login`, "Back to Login" and "Create Account" buttons, horizontal pill nav over `PUBLIC_INFO_PAGES` with `aria-current="page"` on `currentPath`, responsive Table of Contents (`<nav aria-label="On this page">`) sticky on `lg:`, page header showing `badge`, `title`, `subtitle`, `APP_LEGAL.effectiveDate`, `APP_LEGAL.version`, `APP_LEGAL.jurisdiction`, optional legal-counsel review banner when `showLegalNotice` is `true`, `<article>` content slot, and compact footer listing all 7 pages plus operator name and `mailto:` link. Print-friendly contrast (`print:bg-white print:text-black`).
  - `PublicLinksFooter.tsx`: Compact centered wrapping link row iterating `PUBLIC_INFO_PAGES` with `shortLabel`, subtle separators, and operator copyright line (`© 2026 Doctor's Pro · Abdurrahman · India`).
  - `src/app/login/page.tsx`: Update outer div from `flex h-screen items-center justify-center bg-black overflow-hidden relative` to `flex min-h-screen flex-col items-center justify-center gap-6 bg-black overflow-x-hidden px-4 py-8 relative`, keeping the sign-in card intact, and append `<PublicLinksFooter className="relative z-10 w-full max-w-2xl" />`.
  - `src/app/signup/page.tsx`: Update outer div to `flex min-h-screen flex-col items-center justify-center gap-6 bg-black overflow-x-hidden px-4 py-8 relative`, append `<PublicLinksFooter className="relative z-10 w-full max-w-2xl" />`.

- [ ] **Step 4: Run test to verify it passes**

  Run: `node --test tests/public-pages.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/components/public/PublicInfoShell.tsx src/components/public/PublicLinksFooter.tsx src/app/login/page.tsx src/app/signup/page.tsx tests/public-pages.test.ts
  git commit -m "feat: add shared public reading shell and footer links on auth pages"
  ```

---

### Task 3: Legal & Governance Pages (`/privacy`, `/terms`, `/disclaimer`, `/cookies`)

**Files:**
- Create: `src/app/privacy/page.tsx`
- Create: `src/app/terms/page.tsx`
- Create: `src/app/disclaimer/page.tsx`
- Create: `src/app/cookies/page.tsx`

**Interfaces:**
- Consumes: `PublicInfoShell`, `InfoSectionCard` from `src/components/public/PublicInfoShell.tsx`, `APP_BRAND`, `APP_LEGAL` from `src/lib/brand.ts`.
- Produces: Next.js App Router pages with exported `metadata: Metadata` for each route.

- [ ] **Step 1: Extend `tests/public-pages.test.ts` for legal pages**

  Assert each of `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`, `src/app/disclaimer/page.tsx`, and `src/app/cookies/page.tsx`:
  - Exists and exports `metadata`.
  - Uses `PublicInfoShell` with the matching `currentPath`.
  - References `APP_LEGAL` (no hardcoded placeholder emails like `example.com` or `TODO`).
  - Does not contain `auth_leaked_password_protection`.
  - `/privacy` mentions `DPDP` and `Information Technology Act` and `Grievance`.
  - `/terms` mentions `Clinical Establishments` and `India`.
  - `/disclaimer` mentions `not medical advice` (case-insensitive) and `emergency` and `allergy`.
  - `/cookies` mentions `Supabase` and `advertising` (confirming no ad/tracking cookies).

- [ ] **Step 2: Run test to verify the new assertions fail**

  Run: `node --test tests/public-pages.test.ts`
  Expected: FAIL (`privacy/page.tsx` does not exist).

- [ ] **Step 3: Author all 4 Server Component legal pages tailored to Indian hospitals**

  - **`/privacy`**: Who we are (`APP_LEGAL.operatorName`, India); Hospital Data Fiduciary vs Platform Data Processor roles; categories of data collected (account/staff, hospital setup, patient demographics & health records, billing, technical/audit logs); purpose & lawful basis under DPDP Act 2023 & IT (SPDI) Rules 2011; storage & security (Supabase `ap-south-1`, private buckets + signed URLs, RLS, append-only audit logs); sub-processors (Supabase, Vercel, optional Upstash Redis, optional Sentry with PHI scrubbing); public tokenized flows (`/book/[clinicSlug]`, `/consent/[token]`, `/rx/verify/[code]` zero-PHI); retention & account/hospital deletion requests; data principal rights (access, correction, erasure, grievance redressal, nomination under DPDP Act 2023); children's data (entered by parent/guardian via hospitals); cross-border & compliance note (GDPR/HIPAA require separate DPAs/BAAs); Grievance Officer (`Abdurrahman`, `313.abdurrahman@gmail.com`, acknowledgment within 72 hours / resolution target 30 days). `showLegalNotice={true}`.
  - **`/terms`**: Acceptance & eligibility (licensed practitioners & registered hospitals); Hospital account & 9-role RBAC responsibility; authorized medical practice compliance (Clinical Establishments Act 2010, NMC regulations, Telemedicine Practice Guidelines 2020); permitted & prohibited acceptable use (no unlawful sharing of credentials, no unauthorized PHI access, no abuse of public booking/verification links); patient data ownership (hospitals/patients retain ownership; Doctor's Pro processes on instructions); immutable signed encounters & audit logs; service availability & updates; pricing/third-party hosting dependencies; IP rights; disclaimer of warranties; limitation of liability; indemnification; suspension/termination & data export; governing law & Indian court jurisdiction; changes to terms & contact (`313.abdurrahman@gmail.com`). `showLegalNotice={true}`.
  - **`/disclaimer`**: Not medical advice; clinical judgment remains solely with licensed doctors; limitations of automated decision-support tools (drug-allergy cross-reactivity checks depend on entered allergy data and are not exhaustive; BMI, Naegele's Rule, PHQ-9/GAD-7 scores are aids only); not for emergency care (direct to local emergency services, e.g. 112 in India); prescription verification (`/rx/verify/[code]`) confirms record authenticity without exposing patient details; external links (WhatsApp click-to-chat opens external WhatsApp service). `showLegalNotice={true}`.
  - **`/cookies`**: What cookies are; strictly necessary authentication/session cookies set by Supabase SSR (`sb-*`); local UI preference (`theme` via `next-themes` localStorage); no advertising, retargeting, or cross-site tracking cookies; optional Vercel Speed Insights performance telemetry; public flows & browser controls; note that disabling essential cookies prevents signing in; contact details. `showLegalNotice={true}`.

- [ ] **Step 4: Run test to verify it passes**

  Run: `node --test tests/public-pages.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/app/privacy/page.tsx src/app/terms/page.tsx src/app/disclaimer/page.tsx src/app/cookies/page.tsx tests/public-pages.test.ts
  git commit -m "feat: add privacy policy, terms, medical disclaimer, and cookie policy pages"
  ```

---

### Task 4: Security, User Guide & Support Pages (`/security`, `/guide`, `/support`)

**Files:**
- Create: `src/app/security/page.tsx`
- Create: `src/app/guide/page.tsx`
- Create: `src/app/support/page.tsx`

**Interfaces:**
- Consumes: `PublicInfoShell`, `InfoSectionCard` from `src/components/public/PublicInfoShell.tsx`, `APP_BRAND`, `APP_LEGAL` from `src/lib/brand.ts`, `CLINIC_ROLES`, `ROLE_LABELS`, `getDefaultRouteForRole` from `src/lib/auth/permissions.ts`, `ALL_SPECIALTY_PACKS` from `src/lib/specialties/registry.ts`.
- Produces: Next.js App Router pages with exported `metadata: Metadata` for each route.

- [ ] **Step 1: Extend `tests/public-pages.test.ts` for `/security`, `/guide`, and `/support`**

  Assert:
  - All 3 files exist, export `metadata`, use `PublicInfoShell` with exact `currentPath`, and contain no `auth_leaked_password_protection` and no `example.com` placeholder emails.
  - `/security` covers RLS, signed URLs, audit logs, and honest DPA/BAA readiness note (does not falsely claim HIPAA certification).
  - `/guide` pulls real role labels (`ROLE_LABELS`) and real specialty packs (`ALL_SPECIALTY_PACKS`) instead of duplicating hardcoded lists, and documents `/book`, `/consent`, `/rx/verify`, `/portal`, `/queue`, `/encounters`, `/billing`.
  - `/support` references `APP_LEGAL` contact details, password reset (`/forgot-password`), and data-deletion/grievance process.

- [ ] **Step 2: Run test to verify the new assertions fail**

  Run: `node --test tests/public-pages.test.ts`
  Expected: FAIL (`security/page.tsx` does not exist).

- [ ] **Step 3: Author `/security`, `/guide`, and `/support` Server Component pages**

  - **`/security`**: Architecture overview (Next.js App Router + Supabase PostgreSQL 17 in `ap-south-1` + Vercel); Tenant isolation & 45-table RLS; 9-role/32-permission RBAC (`CLINIC_ROLES` / `ROLE_LABELS`); Private PHI buckets (`patient-photos`, `treatment-photos`, `clinical-attachments`) served via short-lived signed URLs (`upsert: false`); Immutable records (signed encounters + append-only addenda, signed consent forms, append-only `audit_logs`); Edge security headers (CSP, HSTS in production, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`); Rate limiting & PHI-scrubbing telemetry readiness (clearly distinguishing UI-wired vs library-ready Sentry hook); Honest compliance readiness note (formal India DPDP Act 2023, GDPR, or HIPAA compliance requires vendor DPAs/BAAs and applicable paid backup/authentication-hardening tiers); Responsible vulnerability disclosure (`313.abdurrahman@gmail.com`).
  - **`/guide`**: Dynamic live tables powered directly by `CLINIC_ROLES`/`ROLE_LABELS`/`getDefaultRouteForRole` (all 9 roles + default post-login workspace) and `ALL_SPECIALTY_PACKS` (all 20 specialty categories). Anchored sections:
    1. Getting Started & 4-Step Hospital Onboarding (`/signup` → `/onboarding`, region/currency/timezone/dial code/GST defaults)
    2. Roles, Permissions & Staff Invitations (`/team` → `/invite/[token]`, 9 roles table, multi-hospital workspace switching)
    3. 20 Specialty Packs & Adaptive Modules (rendered directly from `ALL_SPECIALTY_PACKS`)
    4. Patients, Appointments & Live OP Waiting Queue (`/patients`, `/appointments`, `/queue`)
    5. Clinical Encounters, Signing & Confidential Notes (`/encounters`, SOAP, addenda, immutable signed records)
    6. Clinical Safety Checks & Prescriptions (fail-closed allergy cross-reactivity check, PHQ-9/GAD-7/BMI/Naegele's Rule, atomic Rx, `/rx/verify/[code]`)
    7. Billing, GST Invoicing & Analytics (`/billing`, `/analytics`, CSV exports)
    8. Public Patient Flows, Portal & WhatsApp Reminders (`/book/[clinicSlug]`, `/consent/[token]`, `/portal`, WhatsApp click-to-chat)
    9. Tips, Printing & Troubleshooting (browser print for Rx/invoices, password reset, role permissions)
  - **`/support`**: Primary contact card (`Abdurrahman`, `313.abdurrahman@gmail.com`, India), Grievance & privacy escalation (DPDP Act 2023 requests: access, correction, erasure, consent withdrawal), Password reset & login help (`/forgot-password`, email verification), Hospital onboarding checklist, Frequently Asked Questions (multi-hospital doctors, visiting consultants, patient portal access, deleting a hospital/account, public Rx verification), Legal & Trust links.

- [ ] **Step 4: Run test to verify it passes**

  Run: `node --test tests/public-pages.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/app/security/page.tsx src/app/guide/page.tsx src/app/support/page.tsx tests/public-pages.test.ts
  git commit -m "feat: add security, user guide, and support public pages"
  ```

---

### Task 5: Full Verification Suite

**Files:**
- Verify only (no new files unless fixing a real issue surfaced by verification).

- [ ] **Step 1: Run TypeScript typecheck, unit tests, lint, and production build**

  Run: `npx tsc --noEmit && npm test && npm run lint && npm run build`
  Expected:
  - `npx tsc --noEmit`: exit 0 (0 errors)
  - `npm test`: exit 0 (all existing 58 tests + new `public-pages.test.ts` tests pass)
  - `npm run lint`: exit 0 (0 errors)
  - `npm run build`: exit 0, with `/privacy`, `/terms`, `/disclaimer`, `/security`, `/cookies`, `/guide`, `/support` all listed as static/dynamic routes in build output.

- [ ] **Step 2: Sanity-check no unintended changes or sensitive strings**

  Run: `git status --short && git log -n 6 --oneline`
  Expected: Clean working tree, focused atomic commits.
