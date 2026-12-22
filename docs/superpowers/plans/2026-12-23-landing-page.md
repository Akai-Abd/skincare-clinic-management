# Doctor's Pro Public Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a modern, responsive, light/dark-capable public landing page at `/` that accurately showcases Doctor's Pro's 20 specialties, 9 hospital RBAC roles, clinical EHR workflows, public patient flows, and honest security posture while redirecting signed-in staff directly to their dashboard.

**Architecture:** `src/app/page.tsx` is a dynamic Server Component owning SEO indexing metadata and an env-guarded authenticated redirect (`getAuthUser()` → `getPostLoginRoute()`). A pure TypeScript module (`src/lib/landing-data.ts`) derives specialty, role, permission, and currency metrics straight from existing registries without Next.js imports so Node unit tests import it directly. Static sections render on the server (`LandingSections.tsx`); four small `'use client'` islands handle the sticky navbar/theme toggle, interactive hero preview tabs, specialty filter grid, and 9-role capability selector.

**Tech Stack:** Next.js 16.1.6 (App Router), React 19.2.3, TypeScript 5 (strict, `allowImportingTsExtensions: true`), Tailwind CSS v4, `shadcn/ui` (`Button`, `Badge`, `Sheet`, `ModeToggle`), `lucide-react`, `next-themes`, Node built-in test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-23-landing-page-design.md`

## Global Constraints

- Zero new npm dependencies; reuse existing `lucide-react`, `shadcn/ui`, `next-themes`, `APP_BRAND`, `APP_LEGAL`, `SUPPORTED_CURRENCIES`, `ALL_SPECIALTY_PACKS`, `CLINIC_ROLES`, `ROLE_LABELS`, `ROLE_PERMISSIONS`, `PERMISSION_KEYS`, and `PublicLinksFooter`.
- Use **hospital** (not clinic) in all new user-facing copy (consistent with commit `22190e4` and `ROLE_LABELS`).
- Never claim `"HIPAA certified"` or `"100% DPDP compliant"`, and never mention `auth_leaked_password_protection` (per `AGENTS.md`).
- Do not modify `src/app/layout.tsx`, `src/components/public/PublicLinksFooter.tsx`, database migrations, or server actions.
- Preserve obsidian + teal/blue frosted-glass aesthetic in dark mode and high-contrast clinical light styling in light mode, gating animations behind `motion-safe:` so `prefers-reduced-motion` stays accessible.
- All mock preview content must be clearly illustrative zero-PHI sample data.
- Must pass `npx tsc --noEmit`, `npm test`, `npm run lint`, and `npm run build`.

## Review Focus

1. **Middleware `/` path matching edge case:** Allowing `/` must match exact `pathname === '/'` only — never `pathname.startsWith('/')` or `'//'` — so `/dashboard`, `/patients`, and `/settings` remain strictly protected when unauthenticated.
2. **Missing Supabase env vars on `/`:** Visiting `/` locally or in CI without `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` must render the landing page cleanly without redirecting to `/login` or throwing.
3. **Auth redirect error resilience on `/`:** If `getAuthUser()` fails transiently (e.g., invalid cookie or offline Supabase), `/` must still render the public landing page rather than crashing with a 500.
4. **Light-mode footer contrast:** `PublicLinksFooter` uses dark-theme grays (`text-gray-400`); placing it inside an always-dark footer container (`bg-[#05080f]`) ensures crisp contrast in both light and dark modes without modifying `/login` or `/signup`.
5. **Specialty & role filter empty/reset state and keyboard navigation:** Every specialty pack maps a human-readable label for every `SpecialtyWidgetKey`, the `"With Interactive Widgets"` filter excludes packs with `widgetKeys.length === 0`, and all interactive tabs/filters expose `aria-pressed` or `role="tab"`/`aria-selected` for keyboard and screen-reader users.

---

### Task 1: Allowlist `/` in Middleware & Create Pure Landing Data Module

**Files:**
- Modify: `src/lib/supabase/middleware.ts`
- Create: `src/lib/landing-data.ts`
- Test: `tests/landing-page.test.ts`

**Interfaces:**
- Consumes:
  - `ALL_SPECIALTY_PACKS` from `src/lib/specialties/registry.ts`
  - `PRIMARY_SPECIALTY_PACKS` from `src/lib/specialties/packs-primary.ts`
  - `SpecialtyWidgetKey` from `src/lib/specialties/types.ts`
  - `CLINIC_ROLES`, `ROLE_LABELS`, `ROLE_PERMISSIONS`, `PERMISSION_KEYS`, `ClinicRole` from `src/lib/auth/permissions.ts`
  - `SUPPORTED_CURRENCIES` from `src/lib/brand.ts`
- Produces (from `src/lib/landing-data.ts`):
  - `SpecialtyTier = 'primary' | 'specialist'`
  - `SpecialtySummary`: `{ key: string; label: string; shortLabel: string; description: string; iconName: string; accentColor: string; tier: SpecialtyTier; widgetLabels: string[] }`
  - `RoleSummary`: `{ role: ClinicRole; label: string; permissionCount: number; totalPermissions: number; summary: string; domains: string[] }`
  - `TrustMetric`: `{ value: string; label: string; detail: string }`
  - `WorkflowItem`: `{ id: string; title: string; route: string; badge: string; description: string; highlights: string[]; iconName: string; accent: 'teal' | 'blue' | 'purple' | 'amber' }`
  - `PatientFlowStep`: `{ step: string; title: string; routeLabel: string; description: string; iconName: string; href?: string }`
  - `SecurityPillar`: `{ title: string; description: string; iconName: string }`
  - `WIDGET_LABELS: Record<SpecialtyWidgetKey, string>`
  - `getSerializedSpecialtySummaries(): SpecialtySummary[]`
  - `getRoleSummaries(): RoleSummary[]`
  - `TRUST_METRICS: readonly TrustMetric[]`
  - `CORE_WORKFLOWS: readonly WorkflowItem[]`
  - `PATIENT_FLOW_STEPS: readonly PatientFlowStep[]`
  - `SECURITY_PILLARS: readonly SecurityPillar[]`

- [ ] **Step 1: Write failing tests in `tests/landing-page.test.ts`**

Create `tests/landing-page.test.ts` verifying:
- `src/lib/supabase/middleware.ts` checks `pathname === '/'` explicitly (not `startsWith('/')` and not putting `'/'` directly inside `publicPaths` where `${path}/` would form `'//'`).
- `getSerializedSpecialtySummaries()` returns all 20 packs with unique `key`, valid `tier` (`'primary'` or `'specialist'`), non-empty `shortLabel`/`description`, and every widget key mapped to a readable label (not raw snake_case).
- `getRoleSummaries()` returns all 9 `CLINIC_ROLES` matching `ROLE_LABELS`, with accurate `permissionCount === ROLE_PERMISSIONS[role].size` and `totalPermissions === PERMISSION_KEYS.length`.
- `TRUST_METRICS` reflects exact dynamic counts (`20`, `9`, `32`, `45`, `8`).
- `CORE_WORKFLOWS`, `PATIENT_FLOW_STEPS`, and `SECURITY_PILLARS` contain real routes (`/queue`, `/encounters`, `/billing`, `/analytics`, `/book/[clinicSlug]`, `/consent/[token]`, `/rx/verify/[code]`, `/portal`), use `"hospital"` instead of standalone `"clinic"` in user-facing descriptions (route template `[clinicSlug]` excluded), and contain no `"HIPAA certified"`, `"auth_leaked_password_protection"`, `"TODO"`, or `"example.com"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/landing-page.test.ts`
Expected: FAIL because `src/lib/landing-data.ts` does not exist and `middleware.ts` does not allow `pathname === '/'`.

- [ ] **Step 3: Update `src/lib/supabase/middleware.ts`**

Change the `isPublic` check on line 84 to:
```ts
const isPublic =
    pathname === '/' ||
    publicPaths.some(path => pathname === path || pathname.startsWith(`${path}/`))
```
This keeps missing-env fail-closed behavior for all private routes while allowing exact `/` publicly.

- [ ] **Step 4: Create `src/lib/landing-data.ts`**

Use relative `.ts` imports (`./specialties/registry.ts`, `./specialties/packs-primary.ts`, `./auth/permissions.ts`, `./brand.ts`) so both Next.js and Node's test runner import it cleanly without extra tooling. Group `ROLE_PERMISSIONS[role]` prefixes into readable `domains` labels (e.g., `Patients`, `Encounters`, `Prescriptions`, `Orders`, `Billing`, `Analytics`, `Audit`, `Staff & Settings`, `Queue`, `Consents`, `Inventory`, `Treatments`, `Templates`, `Portal`, `Catalog`). Keep all user-facing copy aligned with **hospital** terminology and honest compliance wording (DPDP Act 2023 / IT Act 2000 readiness; vendor DPA/BAA required for formal certification).

- [ ] **Step 5: Run tests to verify Task 1 passes**

Run: `node --test tests/landing-page.test.ts tests/public-pages.test.ts`
Expected: PASS for all assertions.

- [ ] **Step 6: Commit Task 1**

```bash
git add -- "src/lib/supabase/middleware.ts" "src/lib/landing-data.ts" "tests/landing-page.test.ts"
git commit -m "feat: allowlist root route and add pure landing page data module"
```

---

### Task 2: Build Interactive Landing UI Islands

**Files:**
- Create: `src/components/landing/LandingNavbar.tsx`
- Create: `src/components/landing/HeroPreview.tsx`
- Create: `src/components/landing/SpecialtyShowcase.tsx`
- Create: `src/components/landing/RoleSecuritySection.tsx`
- Test: `tests/landing-page.test.ts` (append interactive component checks)

**Interfaces:**
- Consumes:
  - `SpecialtySummary`, `RoleSummary`, `SecurityPillar` from `@/lib/landing-data`
  - `APP_BRAND` from `@/lib/brand`
  - `Button`, `Badge`, `Sheet`, `SheetContent`, `SheetTrigger`, `SheetHeader`, `SheetTitle`, `ModeToggle` from `@/components/ui/*`
- Produces:
  - `LandingNavbar(): JSX.Element` — sticky glass navbar with brand mark, anchor links (`#features`, `#specialties`, `#workflows`, `#security`), `ModeToggle`, `Sign In` (`/login`), `Start Free Setup` (`/signup`), and responsive mobile `Sheet` menu.
  - `HeroPreview(): JSX.Element` — accessible 3-tab product preview (`role="tablist"`, `role="tab"`, `aria-selected`, `role="tabpanel"`) switching between **OP Queue** (illustrative tokens #10–#12), **SOAP Encounter** (illustrative signed-note state + immutable lock badge), and **Safety Check** (illustrative Penicillin allergy cross-reactivity alert with override reason field). Explicitly labeled `"Illustrative preview — zero patient data"`.
  - `SpecialtyShowcase({ specialties }: { specialties: SpecialtySummary[] }): JSX.Element` — filter buttons (`All`, `Primary & Core`, `Specialist & Custom`, `With Interactive Widgets`) with `aria-pressed`, dynamic count readout, and responsive grid displaying pack label, description, tier pill, accent indicator, and widget badges.
  - `RoleSecuritySection({ roles, pillars }: { roles: RoleSummary[]; pillars: SecurityPillar[] }): JSX.Element` — interactive 9-role selector (`aria-pressed`) showing selected role's permission count (`permissionCount / totalPermissions`), visual coverage bar, summary, and domain pills; paired alongside the honest security pillar cards and link to `/security`.

- [ ] **Step 1: Add failing assertions for the 4 interactive components in `tests/landing-page.test.ts`**

Check that each component file exists, includes `'use client'`, uses proper accessibility attributes (`role="tablist"` / `aria-selected` in `HeroPreview`, `aria-pressed` in `SpecialtyShowcase` and `RoleSecuritySection`, `aria-label` in `LandingNavbar`), links to real routes (`/login`, `/signup`, `/security`), marks `HeroPreview` as illustrative/zero-PHI, and avoids forbidden text (`HIPAA certified`, `auth_leaked_password_protection`, `TODO`, `example.com`).

- [ ] **Step 2: Run test to verify new assertions fail**

Run: `node --test tests/landing-page.test.ts`
Expected: FAIL because the 4 component files do not exist yet.

- [ ] **Step 3: Implement `LandingNavbar.tsx`, `HeroPreview.tsx`, `SpecialtyShowcase.tsx`, and `RoleSecuritySection.tsx`**

Use consistent light + dark adaptive Tailwind v4 classes (`bg-white/80 dark:bg-white/[0.03]`, `border-slate-200/80 dark:border-white/10`, teal-to-blue gradients `from-teal-500 to-blue-600 dark:from-teal-400 dark:to-blue-500`, `motion-safe:` animation gating). Map `iconName` strings via small local icon lookup records backed by `lucide-react` (no dynamic imports or unsafe lookups). Keep each file focused, readable, and strictly typed.

- [ ] **Step 4: Run test to verify Task 2 passes**

Run: `node --test tests/landing-page.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```bash
git add -- "src/components/landing/LandingNavbar.tsx" "src/components/landing/HeroPreview.tsx" "src/components/landing/SpecialtyShowcase.tsx" "src/components/landing/RoleSecuritySection.tsx" "tests/landing-page.test.ts"
git commit -m "feat: add interactive landing navbar, hero preview, specialty filter, and role security UI"
```

---

### Task 3: Server Landing Sections, `src/app/page.tsx` Wiring & Full Verification

**Files:**
- Create: `src/components/landing/LandingSections.tsx`
- Modify: `src/app/page.tsx`
- Test: `tests/landing-page.test.ts` (append `page.tsx` & `LandingSections` checks)

**Interfaces:**
- Consumes:
  - `LandingNavbar`, `HeroPreview`, `SpecialtyShowcase`, `RoleSecuritySection` from `@/components/landing/*`
  - `TRUST_METRICS`, `CORE_WORKFLOWS`, `PATIENT_FLOW_STEPS`, `SECURITY_PILLARS`, `getSerializedSpecialtySummaries`, `getRoleSummaries` from `@/lib/landing-data`
  - `PublicLinksFooter` from `@/components/public/PublicLinksFooter`
  - `APP_BRAND`, `SUPPORTED_CURRENCIES`, `SUPPORTED_LOCALES` from `@/lib/brand`
  - `getAuthUser` from `@/lib/supabase/server`
  - `getPostLoginRoute` from `@/actions/clinic`
- Produces:
  - `HeroSection()`, `TrustStrip({ metrics })`, `WorkflowBento({ workflows })`, `PatientFlowsSection({ steps })`, `FinalCtaBand()` in `src/components/landing/LandingSections.tsx`
  - Public `/` page in `src/app/page.tsx` with `export const dynamic = 'force-dynamic'`, indexing `metadata`, safe env-guarded authenticated redirect, full semantic landmarks (`<main>`, `<section>`, `<footer>`), and dark footer container housing `<PublicLinksFooter />`.

- [ ] **Step 1: Add failing assertions for `LandingSections.tsx` and `src/app/page.tsx` in `tests/landing-page.test.ts`**

Verify:
- `src/app/page.tsx` exports `dynamic = 'force-dynamic'`, defines `metadata` with `robots: { index: true, follow: true }` and `openGraph`, checks `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` before calling `getAuthUser()` inside `try/catch`, redirects authenticated users to `await getPostLoginRoute()`, keeps `redirect(...)` outside the `try/catch` (so Next.js `NEXT_REDIRECT` isn't swallowed!), and renders `LandingNavbar`, `HeroSection`, `TrustStrip`, `SpecialtyShowcase`, `WorkflowBento`, `PatientFlowsSection`, `RoleSecuritySection`, `FinalCtaBand`, and `PublicLinksFooter` inside a dark footer wrapper.
- `LandingSections.tsx` is a Server Component (no `'use client'`), links to `/signup`, `/login`, `/portal`, `/guide`, `/support`, and contains no forbidden strings.

- [ ] **Step 2: Run test to verify new assertions fail**

Run: `node --test tests/landing-page.test.ts`
Expected: FAIL because `LandingSections.tsx` does not exist and `src/app/page.tsx` still only redirects to `/login`.

- [ ] **Step 3: Implement `src/components/landing/LandingSections.tsx`**

Build:
- `HeroSection`: Ambient teal/blue radial glows (light-subtle, dark-rich), eyebrow badge (`India & GST Ready · Globally Configurable`), gradient headline *"One Platform. Every Specialty. Total Clinical Control."*, concise subtitle, CTAs (`Start Your Hospital` → `/signup`, `Explore User Guide` → `/guide`, `Patient Portal` → `/portal`), small global locale/currency pill row derived from `SUPPORTED_CURRENCIES`/`SUPPORTED_LOCALES`, and `<HeroPreview />`.
- `TrustStrip`: Responsive grid of `TRUST_METRICS` cards (`20`, `9`, `32`, `45`, `8`).
- `WorkflowBento`: Asymmetric modern bento grid (`id="features"`) showcasing `CORE_WORKFLOWS` with badge, route tag, description, and bullet highlights.
- `PatientFlowsSection`: Horizontal/grid step flow (`id="workflows"`) for `PATIENT_FLOW_STEPS` linking `/portal` directly and labeling tokenized URLs cleanly.
- `FinalCtaBand`: High-contrast obsidian/teal gradient closing banner with CTAs to `/signup`, `/login`, and `/support`.

- [ ] **Step 4: Update `src/app/page.tsx`**

Implement `resolveAuthenticatedRedirect(): Promise<string | null>`:
- Return `null` immediately if `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` is missing.
- Inside `try/catch`, call `getAuthUser()`; if user exists, return `await getPostLoginRoute()`, else `null`. On error, log a brief warning and return `null`.
- In `Home()`: call `const target = await resolveAuthenticatedRedirect(); if (target) redirect(target);` (crucial so Next.js `redirect()` throws cleanly outside `try/catch`).
- Render the semantic landing shell (`overflow-x-hidden min-h-screen bg-slate-50 text-slate-900 dark:bg-[#05080f] dark:text-slate-100`) with `<LandingNavbar />`, `<main>` containing all sections in order, and `<footer className="border-t border-white/10 bg-[#05080f] py-10 px-4"><PublicLinksFooter /></footer>`.

- [ ] **Step 5: Run full verification suite**

Run: `npx tsc --noEmit && npm test && npm run lint && npm run build`
Expected: Zero TypeScript errors, all unit tests passing, zero ESLint errors, clean Next.js production build with `/` listed as dynamic (`ƒ`).

- [ ] **Step 6: Commit Task 3**

```bash
git add -- "src/components/landing/LandingSections.tsx" "src/app/page.tsx" "tests/landing-page.test.ts"
git commit -m "feat: add Doctor's Pro public landing page with auth redirect and SEO metadata"
```
