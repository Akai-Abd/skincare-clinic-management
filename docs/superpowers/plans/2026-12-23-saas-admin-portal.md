# SaaS Admin Portal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone `/admin` SaaS Admin Portal with dedicated `/admin/login`, overview metrics, clinics management, plans & coupons CRUD, audit log viewer, and env readiness checklist while preserving `/admin/subscriptions`.

**Architecture:** Use a Next.js App Router route group `src/app/admin/(console)/` for new admin pages sharing `AdminShell`, keep `src/app/admin/login/page.tsx` public outside `(console)`, keep `src/app/admin/subscriptions/page.tsx` at its exact path wrapped in `AdminShell`, and back all data/mutations with server-only Zod-validated actions in `src/actions/saas-admin.ts` reusing existing Supabase tables.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, shadcn/ui (Radix), Zod v4, Supabase JS (`service_role`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-saas-admin-portal-design.md`

## Global Constraints
- Zero new npm packages and zero database migrations.
- Every `/admin/**` page (except `/admin/login`) returns `notFound()` unless authenticated with confirmed email matching `PLATFORM_ADMIN_EMAILS`.
- Never expose `LICENSE_SIGNING_PRIVATE_KEY_PEM`, `SUPABASE_SERVICE_ROLE_KEY`, or `PLATFORM_ADMIN_EMAILS` values in client components or logs.
- Keep `src/app/admin/subscriptions/page.tsx` passing existing `tests/phase4-saas-licensing-and-faq.test.ts` checks.

## Review Focus
1. Open redirect via `/admin/login?next=//evil.com` or `?next=/dashboard` -> `buildSafeAdminNextPath` must return `/admin`.
2. Non-admin confirmed user signing in at `/admin/login` -> `verifyPlatformAdminAccess()` returns false, client signs out and shows error.
3. Coupon percent discount > 100 or `validUntil < validFrom` -> rejected by Zod schema before DB write.
4. Plan negative price, zero duration/quotas, or invalid slug -> rejected by Zod schema before DB write.
5. Env readiness checklist -> returns boolean flags only, never any env var values.

---

### Task 1: Pure schemas, helpers & unit tests
**Files:**
- Create: `src/lib/licensing/saas-admin-schema.ts`
- Test: `tests/saas-admin-portal.test.ts`
- [ ] Write failing unit tests for `buildSafeAdminNextPath`, `adminPlanInputSchema`, `adminCouponInputSchema`, `extendClinicSubscriptionSchema`, `updateClinicSubscriptionStatusSchema`, `computeAdminOverviewMetrics`, and `getPlatformEnvReadiness`.
- [ ] Run `node --test tests/saas-admin-portal.test.ts` to verify FAIL.
- [ ] Implement `src/lib/licensing/saas-admin-schema.ts`.
- [ ] Run `node --test tests/saas-admin-portal.test.ts` to verify PASS.

### Task 2: Auth guard, middleware redirect, and `/admin/login`
**Files:**
- Create: `src/lib/auth/require-platform-admin.ts`
- Modify: `src/lib/supabase/middleware.ts`
- Create: `src/app/admin/login/page.tsx`
- Create: `src/components/admin/AdminLoginClient.tsx`
- [ ] Implement `requirePlatformAdminPage()`, `getServiceSupabaseClient()`, and `requirePlatformAdminAction()`.
- [ ] Update `src/lib/supabase/middleware.ts` to treat `/admin/login` as public and redirect unauthenticated `/admin` / `/admin/*` requests to `/admin/login?next=<encoded path>`.
- [ ] Implement `/admin/login` checking `verifyPlatformAdminAccess()` after sign-in.

### Task 3: Server actions (`src/actions/saas-admin.ts`)
**Files:**
- Create: `src/actions/saas-admin.ts`
- [ ] Implement `verifyPlatformAdminAccess`, `getAdminOverviewData`, `listAdminClinics`, `extendClinicSubscription`, `setClinicSubscriptionStatus`, `listAdminPlans`, `upsertAdminPlan`, `listAdminCoupons`, `upsertAdminCoupon`, `toggleAdminCouponActive`, `listAdminAuditAndHealth`.

### Task 4: Standalone `AdminShell` + Console Layout + `/admin/subscriptions` integration
**Files:**
- Create: `src/components/admin/AdminShell.tsx`
- Create: `src/app/admin/(console)/layout.tsx`
- Modify: `src/app/admin/subscriptions/page.tsx`
- Modify: `src/components/app/Sidebar.tsx` (link to `/admin`)
- [ ] Build responsive `AdminShell` with sidebar nav, mobile menu, signed-in email, Sign Out, and Back to Clinic App link.
- [ ] Wrap `/admin/subscriptions` in `AdminShell` keeping all existing guards and `SubscriptionAdminClient`.

### Task 5: Dedicated SaaS Admin Pages & Client Components
**Files:**
- Create: `src/app/admin/(console)/page.tsx` (Overview)
- Create: `src/app/admin/(console)/clinics/page.tsx` + `src/components/admin/ClinicsAdminClient.tsx`
- Create: `src/app/admin/(console)/plans/page.tsx` + `src/components/admin/PlansAdminClient.tsx`
- Create: `src/app/admin/(console)/coupons/page.tsx` + `src/components/admin/CouponsAdminClient.tsx`
- Create: `src/app/admin/(console)/audit/page.tsx` + `src/components/admin/AuditHealthClient.tsx`
- [ ] Implement all 5 pages with loading/error/empty states, responsive tables (`overflow-x-auto`), and accessible dialogs/forms.

### Task 6: Security Contract Tests & Full Verification
- [ ] Extend `tests/saas-admin-portal.test.ts` with route/action guard and secret-leakage assertions.
- [ ] Run `npm test`, `npx tsc --noEmit`, `npm run lint`, and `npm run build`.
- [ ] Fix any issues found.
