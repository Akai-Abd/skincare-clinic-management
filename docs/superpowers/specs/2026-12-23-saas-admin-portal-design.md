# SaaS Admin Portal Design

**Date:** 2026-12-23
**Status:** Approved by user

## Intent & Why

Give the platform operator a dedicated, standalone `/admin` SaaS console separate from the clinic dashboard, with dedicated `/admin/login` routing, operational overview metrics, tenant management, plans/coupons CRUD, audit log visibility, and environment readiness checks—while keeping the existing ECDSA P-256 License Issuer Console intact at `/admin/subscriptions`.

## Goals

- Standalone `/admin` layout & navigation (`AdminShell`) completely separate from the clinic `(dashboard)` layout.
- Dedicated `/admin/login` sign-in page that redirects unauthenticated `/admin/*` requests to `/admin/login?next=...` and returns authorized operators to their requested `/admin/*` page.
- SaaS Overview (`/admin`): active/trial/grace/suspended/expiring-7d clinic counts, pending UTR review count, monthly collected revenue, estimated MRR, recent orders, and recent admin activity.
- Existing License Issuer Console (`/admin/subscriptions`): preserved at its exact path inside `AdminShell` (orders review queue, manual key issuance, Subscription ID transfer, license history/revoke).
- Clinics / Tenants (`/admin/clinics`): searchable directory with plan, status, expiry, provider/staff counts, and audited actions to extend/activate subscription expiry or suspend/reactivate.
- Plans & Pricing (`/admin/plans`): list, create, and edit `subscription_plans` with server-side Zod validation and audit logging.
- Coupons (`/admin/coupons`): list, create, edit, and toggle `subscription_coupons` with server-side Zod validation and audit logging.
- Audit & Health (`/admin/audit`): filterable `audit_logs` feed plus boolean-only env var readiness checklist (never exposes secret values or PII).

## Non-Goals

- Multi-admin RBAC roles (keeps existing `PLATFORM_ADMIN_EMAILS` confirmed-email allowlist).
- Database migrations (all required tables already exist).
- Support ticket system or promo announcement banners.

## Constraints

- Reuse existing Supabase tables: `clinics`, `clinic_memberships`, `subscription_plans`, `subscription_coupons`, `clinic_subscriptions`, `subscription_orders`, `clinic_licenses`, `admin_license_records`, `audit_logs`.
- Keep all service-role writes server-side, guarded by confirmed email + `PLATFORM_ADMIN_EMAILS`.
- Never expose secrets, private keys, raw UTRs in logs, or `PLATFORM_ADMIN_EMAILS` values to client components or logs.
- Preserve existing `src/app/admin/subscriptions/page.tsx` contract tested by `tests/phase4-saas-licensing-and-faq.test.ts`.
- Do not add new npm dependencies.

## Approaches Considered

1. **Multi-page standalone `/admin/(console)` route group + shared `AdminShell` (Chosen):** Clean separation from `/admin/login`, fast server-rendered pages, keeps `/admin/subscriptions` intact for existing tests/bookmarks, zero migrations.
2. **Single monolithic tabbed page:** Rejected because adding clinics, plans, coupons, overview, and audit tabs would bloat `SubscriptionAdminClient.tsx` (already 811 lines) and mix concerns.
3. **Separate subdomain/app:** Rejected as unnecessary operational and deployment overhead for the same Supabase/Vercel project.

## Decisions Left to Builder

- UI component polish reusing existing shadcn/ui primitives (`Card`, `Table`, `Dialog`, `Badge`, `Button`, `Input`, `Label`, `Select`, `Switch`, `Textarea`).
- Pagination/limits capped at sensible bounds (200 clinics/audit rows, 100 orders/plans/coupons).
