# Doctor's Pro Public Landing Page — Design

## Intent & Why

Give **Doctor's Pro** a polished, modern public landing page at `/` that clearly communicates what the platform does, who it serves, and why it is built differently—multi-specialty clinical workflows, 9-role hospital RBAC, zero-login patient flows, and India/global readiness—while routing returning authenticated staff directly to their dashboard.

## Goals

- Make `/` publicly accessible (allowlisted in `src/lib/supabase/middleware.ts`) while keeping all dashboard, onboarding, and authenticated routes protected.
- Redirect already-authenticated users visiting `/` to their role's post-login route (`getPostLoginRoute()`), failing open to the landing page if Supabase env vars are missing or unconfigured.
- Keep Doctor's Pro's signature **obsidian + teal/blue frosted-glass** aesthetic in dark mode and clean clinical light styling in light mode (via existing `next-themes` + `ModeToggle`), with zero new npm dependencies.
- Derive real product data directly from existing registries so copy stays truthful and maintainable:
  - `APP_BRAND`, `APP_LEGAL`, `SUPPORTED_CURRENCIES`, `SUPPORTED_LOCALES` from `src/lib/brand.ts`
  - `ALL_SPECIALTY_PACKS` (20 packs + widget counts) from `src/lib/specialties/registry.ts`
  - `CLINIC_ROLES`, `ROLE_LABELS`, `ROLE_PERMISSIONS`, `PERMISSION_KEYS` from `src/lib/auth/permissions.ts`
  - `PublicLinksFooter` from `src/components/public/PublicLinksFooter.tsx`
- Deliver a responsive, accessible, semantic landing page composed of focused sections:
  1. **Sticky Navbar** — Brand logo, section links (`Features`, `Specialties`, `Workflows`, `Security`), `ModeToggle`, `Sign In` (`/login`), and primary `Start Free Setup` (`/signup`).
  2. **Hero Section** — Headline (*"One Platform. Every Specialty. Total Clinical Control."*), concise subtitle highlighting multi-specialty & India/GST + global readiness, CTAs (`Start Your Hospital` → `/signup`, `Explore User Guide` → `/guide`, `Patient Portal` → `/portal`), and an interactive floating product preview mockup switching between **OP Queue**, **SOAP Encounter**, and **Allergy Safety Check**.
  3. **Live Trust Strip** — Real counts derived from code: **20** Specialty Packs, **9** Granular Roles, **32** RBAC Permissions, **45** RLS-Protected Tables, and **8** Supported Currencies (India/GST default).
  4. **Interactive Specialty Showcase** — Filterable grid (`All`, `Primary & Core`, `Specialist & Custom`, `With Interactive Widgets`) rendering all 20 packs from `ALL_SPECIALTY_PACKS` with widget labels mapped from `SpecialtyWidgetKey`.
  5. **Core Workflow Bento Grid** — Live OP Waiting Queue (`/queue`), SOAP Encounters with immutable signatures & addenda, fail-closed Drug-Allergy Safety Engine, Atomic Rx with zero-PHI verification, GST-aware Billing & Role-Gated Analytics, and multi-hospital switching.
  6. **Patient & Public Flows** — Step cards for online booking (`/book/[clinicSlug]`), remote digital consent (`/consent/[token]`), zero-PHI Rx verification (`/rx/verify/[code]`), passwordless Patient Portal (`/portal`), and WhatsApp click-to-chat reminders.
  7. **9-Role Team & Honest Security Section** — Interactive role pills derived from `CLINIC_ROLES` / `ROLE_LABELS` showing real permission counts and capabilities from `ROLE_PERMISSIONS`, paired with honest security posture (PostgreSQL RLS across 45 tables, private signed PHI URLs, append-only `audit_logs`, CSP/HSTS headers, DPDP Act 2023 / IT Act 2000 readiness notes—never claiming "HIPAA certified").
  8. **Final CTA Band + Dark Footer** — High-contrast closing banner (`/signup`, `/login`, `/support`) above a dark footer surface wrapping the existing `PublicLinksFooter` (guaranteeing sharp contrast in both light and dark modes without modifying `/login` or `/signup`).
- Override `metadata` on `/` with `robots: { index: true, follow: true }`, clean absolute title, description, and Open Graph tags while leaving `src/app/layout.tsx`'s global `noindex, nofollow` untouched for all other routes.

## Non-Goals

- Do not alter database schemas, migrations, RLS policies, server actions, or authentication flows.
- Do not modify `src/app/layout.tsx` global `robots` defaults or `PublicLinksFooter` (reused as-is inside a dark footer band).
- Do not add new npm packages (no Framer Motion, no extra icon libraries).
- Do not invent fake customer testimonials, fabricated user counts, or unsupported compliance certifications.

## Anti-Goals

- Using `pathname.startsWith('//')` or loosening middleware allowlist matching in a way that accidentally exposes protected routes.
- Hardcoding stale specialty lists or role labels instead of reading `ALL_SPECIALTY_PACKS`, `CLINIC_ROLES`, `ROLE_LABELS`, and `ROLE_PERMISSIONS`.
- Using "clinic" instead of **hospital** in new user-facing copy (consistent with `22190e4` and `ROLE_LABELS`).
- Making claims like "HIPAA certified" or "100% DPDP compliant out of the box".
- Breaking contrast in light mode or hiding animations/content permanently behind `opacity: 0` when `prefers-reduced-motion` is enabled or JS is slow.
- Showing a blank/error page on `/` when Supabase env vars are missing locally or in CI.

## Constraints

- **Framework:** Next.js 16.1.6 (App Router, Server Components + minimal focused Client Components), React 19.2.3, TypeScript 5 strict, Tailwind CSS v4.
- **Branding & Legal:** Use `APP_BRAND` / `APP_LEGAL` from `src/lib/brand.ts`; user-facing copy uses **hospital** (not clinic).
- **Zero-PHI Mockups:** Hero preview cards use clearly illustrative sample data (e.g., `"Token #12 — Consultation"` / generic placeholder clinical labels) with no real patient data.
- **Accessibility:** Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<section>`, `<footer>`), keyboard-accessible tabs/filters with `aria-pressed` / `aria-selected`, sufficient contrast in both light and dark modes, `motion-safe:` animation gating.
- **Dependencies:** Zero new packages.
- **Verification:** Must pass `npx tsc --noEmit`, `npm test`, `npm run lint`, and `npm run build`.
- **Rule compliance:** Never mention or prompt the user to enable Supabase `auth_leaked_password_protection` (per `AGENTS.md`).

## Approaches

1. **Single monolithic Client Component in `src/app/page.tsx` (rejected):** Fast to draft, but prevents server-side auth redirect, prevents exporting page `metadata`, and ships the entire landing page copy and registries unnecessarily as client JS.
2. **External static marketing site / third-party builder (rejected):** Separates branding and live registries from the codebase, adds deployment complexity, and duplicates auth links.
3. **Server Component `src/app/page.tsx` composing modular landing sections + small interactive islands (chosen):** `page.tsx` owns SEO metadata and the signed-in redirect; static sections render purely on the server; only the navbar scroll/menu + `ModeToggle`, hero preview switcher, specialty filter grid, and role capability selector are `'use client'` components receiving serialized plain data from the server registries. Clean, fast, zero bloat, easy to test and maintain.

## Decided Implementation Details

- `src/lib/supabase/middleware.ts`: Allow `pathname === '/'` explicitly inside `updateSession` without widening prefix matching.
- `src/lib/landing-data.ts`: Pure TypeScript module (zero Next.js imports so Node tests can import it directly) defining `WIDGET_LABELS`, `PRIMARY_SPECIALTY_KEYS`, `CORE_WORKFLOWS`, `PATIENT_FLOW_STEPS`, `SECURITY_PILLARS`, `ROLE_HIGHLIGHTS` (derived from `CLINIC_ROLES`, `ROLE_LABELS`, `ROLE_PERMISSIONS`), and `getSerializedSpecialtySummaries()` (derived from `ALL_SPECIALTY_PACKS`).
- `src/components/landing/`:
  - `LandingNavbar.tsx` (`'use client'` — sticky glass nav, responsive mobile sheet/drawer menu, `ModeToggle`, Login/Signup CTAs)
  - `HeroPreview.tsx` (`'use client'` — interactive 3-tab product preview: Live OP Queue, SOAP Encounter, Drug-Allergy Safety Check)
  - `SpecialtyShowcase.tsx` (`'use client'` — filterable 20-specialty grid using serialized pack summaries & widget badges)
  - `RoleSecuritySection.tsx` (`'use client'` — interactive 9-role selector + permission count/category breakdown paired with honest security pillars)
  - `LandingSections.tsx` (Server Component helpers: `HeroSection`, `TrustStrip`, `WorkflowBento`, `PatientFlowsSection`, `FinalCtaBand`)
- `src/app/page.tsx`: Server Component with `export const dynamic = 'force-dynamic'`, SEO `metadata` (`robots: { index: true, follow: true }`), safe authenticated redirect (`getAuthUser()` → `getPostLoginRoute()` only when Supabase env vars exist), composing the full landing page + dark footer housing `<PublicLinksFooter />`.
- `tests/landing-page.test.ts`: Node test suite verifying middleware allows `/` strictly, `src/app/page.tsx` handles auth redirect safely and sets indexing metadata, `landing-data.ts` derives all 20 specialties and 9 roles accurately with honest security copy and hospital terminology, zero forbidden phrases (`HIPAA certified`, `auth_leaked_password_protection`, `TODO`, `example.com`), and all landing components wire to real routes (`/signup`, `/login`, `/portal`, `/guide`, `/security`, `/support`).

## Left to the Builder

- Exact visual micro-details (spacing, gradients, border opacities, responsive breakpoints, Lucide icon choices) matching Doctor's Pro's obsidian + teal/blue theme in dark mode and clean clinical light styling in light mode.
- Verification execution (`npx tsc --noEmit`, `npm test`, `npm run lint`, `npm run build`).
