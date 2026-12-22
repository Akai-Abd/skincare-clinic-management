# Public Legal, Trust & User Guide Pages — Design

## Intent & Why

Make **Doctor's Pro**'s Privacy Policy, Terms & Conditions, User Guide, and all essential supporting legal/trust pages publicly readable directly from the login screen (and signup screen) so any visitor—hospital owner, doctor, staff member, or patient—can review how the platform works and how data is governed under Indian law before signing in.

## Goals

- Provide **7 publicly accessible, unauthenticated pages** linked from `/login`, `/signup`, and each other:
  1. **Privacy Policy (`/privacy`)** — data governance tailored for hospitals in India under the Digital Personal Data Protection Act, 2023 (DPDP Act 2023), Information Technology Act, 2000, and IT (SPDI) Rules, 2011, with explicit notes on private PHI storage, signed URLs, audit logs, sub-processors (Supabase, Vercel, optional Upstash/Sentry), retention/deletion, Grievance Officer details, and DPDP rights (plus readiness note for GDPR/HIPAA).
  2. **Terms & Conditions (`/terms`)** — hospital/provider SaaS terms, account & RBAC duties, acceptable use, Clinical Establishments Act / NMC practitioner compliance responsibilities, IP, availability, limitation of liability, indemnity, suspension/termination, and Indian governing law & jurisdiction.
  3. **Medical Disclaimer (`/disclaimer`)** — Doctor's Pro is practice management & documentation software, not medical advice; clinical judgment rests solely with licensed practitioners (NMC / applicable State Medical Council regulations); limits of automated drug-allergy checks and clinical calculators (BMI, Naegele's Rule, PHQ-9/GAD-7); non-emergency notice.
  4. **Security & Data Protection (`/security`)** — plain-language summary of RLS isolation across 45 tables, 9-role/32-permission RBAC, private PHI buckets with short-lived signed URLs, immutable signed encounters & append-only audit logs, CSP/HSTS edge headers, rate limiting, PHI-scrubbing hook status, and honest compliance note that formal DPDP/GDPR/HIPAA compliance requires vendor DPAs/BAAs and applicable paid hosting/security tiers.
  5. **Cookie Policy (`/cookies`)** — strictly necessary authentication/session cookies (Supabase SSR), theme preference, no advertising or cross-site tracking cookies, optional Vercel Speed Insights telemetry, and how to manage cookies in browsers.
  6. **User Guide (`/guide`)** — anchored walkthrough grounded in actual platform features: signup & 4-step hospital onboarding, 9 RBAC roles & staff invites, 20 specialty packs & widgets, OP waiting queue, SOAP encounters (draft/sign/addenda/confidential notes), fail-closed drug-allergy checks, atomic prescriptions & public Rx verification (`/rx/verify/[code]`), billing & GST invoicing, online booking (`/book/[clinicSlug]`), remote consent signing (`/consent/[token]`), passwordless Patient Portal (`/portal`), and WhatsApp click-to-chat reminders.
  7. **Support & Contact (`/support`)** — support and grievance contact (`Abdurrahman`, `313.abdurrahman@gmail.com`), password-reset guidance, hospital onboarding checklist, FAQs, and incident/data-deletion request instructions.
- Share one reusable dark-glass layout (`PublicInfoShell`) matching `/login` and `/signup`, with sticky back-to-login navigation, current-page navigation bar, section table of contents, operator/effective-date metadata, and a subtle counsel-review notice on legal pages.
- Centralize operator/legal metadata and the single list of public info page routes in pure TypeScript modules (`src/lib/brand.ts` and `src/lib/public-pages.ts`) reused by `src/lib/supabase/middleware.ts`, `PublicInfoShell`, `/login`, `/signup`, and unit tests.
- Update `/login` and `/signup` to use `min-h-screen` (so links never clip on shorter viewports) and show a clean footer row linking to all 7 pages.
- Add all 7 routes to `getPublicPaths()` in `src/lib/supabase/middleware.ts` so unauthenticated visitors are never redirected to `/login`.

## Non-Goals

- Do not alter database schemas, migrations, RLS policies, auth flows, or server actions.
- Do not change global `robots: { index: false, follow: false }` in `src/app/layout.tsx` (out of scope for this request).
- Do not add a cookie consent banner (only strictly necessary cookies and privacy-friendly performance metrics are used; no ad/tracking cookies exist).
- Do not add new npm dependencies.

## Anti-Goals

- Forgetting to allowlist any new route in `src/lib/supabase/middleware.ts`, causing unauthenticated visitors to be bounced back to `/login`.
- Overclaiming formal legal certification (e.g., claiming Doctor's Pro is "HIPAA certified" or "100% DPDP compliant out of the box") without noting vendor DPA/BAA and counsel-review requirements.
- Using outdated "clinic" wording where user-facing copy should say **hospital** (matching the latest rebrand commit `22190e4`).
- Leaving dead/placeholder emails or fictional corporate entity names instead of the supplied details (`Abdurrahman`, `313.abdurrahman@gmail.com`, India jurisdiction).
- Clipping the login card or footer on smaller laptop/mobile viewports due to `h-screen overflow-hidden`.

## Constraints

- **Operator / Legal Owner:** `Abdurrahman`
- **Support & Grievance Email:** `313.abdurrahman@gmail.com`
- **Jurisdiction:** India — Indian laws applicable to hospitals and digital health records (DPDP Act 2023, IT Act 2000 & IT (SPDI) Rules 2011, Clinical Establishments Act 2010, NMC regulations & Telemedicine Practice Guidelines, EHR Standards for India).
- **Effective Date & Version:** `2026-12-23` (`Version 1.0`)
- **Terminology:** Use **hospital** in user-facing copy (consistent with `22190e4`).
- **Styling:** Reuse existing Tailwind CSS v4 classes, Lucide icons, and shadcn/ui components (`Button`, `Badge`, `Card`). Dark-glass theme matching `/login` and `/signup`.
- **Dependencies:** Zero new packages.
- **Verification:** Must pass `npx tsc --noEmit`, `npm test`, `npm run lint`, and `npm run build`.
- **Rule compliance:** Do not mention or prompt the user to enable Supabase `auth_leaked_password_protection` (per `AGENTS.md`). Note: even on `/security`, keep the compliance note general ("applicable paid backup and authentication-hardening tiers") without prompting the user to toggle Supabase `auth_leaked_password_protection`.

## Approaches

1. **Modal dialogs inside `/login` only (rejected):** Render Privacy/Terms/Guide as popups on `/login`. Trade-off: avoids adding routes, but cannot be linked directly, bookmarked, printed cleanly, or shared with patients/hospitals, and bloats the client login bundle.
2. **Single mega-page with tabs (rejected):** One `/legal` route containing every document in client tabs. Trade-off: fewer route files, but weak URL semantics (`/privacy`, `/terms`, `/guide` are standard expectations for hospitals and app stores), worse readability, and larger payload.
3. **7 dedicated App Router Server Component pages sharing `PublicInfoShell` (chosen):** Dedicated routes (`/privacy`, `/terms`, `/disclaimer`, `/security`, `/cookies`, `/guide`, `/support`) backed by centralized `APP_LEGAL` metadata and `PUBLIC_INFO_PAGES` registry, sharing one clean dark-glass shell with sticky navigation and table of contents. Trade-off: more small files, but zero client bloat, shareable URLs, print-friendly structure, and trivial maintenance.

## Decided Implementation Details

- `src/lib/brand.ts`: Add `APP_LEGAL` constant (`operatorName: 'Abdurrahman'`, `contactEmail: '313.abdurrahman@gmail.com'`, `grievanceOfficerName: 'Abdurrahman'`, `grievanceOfficerEmail: '313.abdurrahman@gmail.com'`, `jurisdiction: 'India'`, `effectiveDate: '2026-12-23'`, `version: '1.0'`).
- `src/lib/public-pages.ts`: Export `PublicInfoPage` type, `PUBLIC_INFO_PAGES` (all 7 routes with `href`, `label`, `shortLabel`, `description`, `category`), `PUBLIC_INFO_PATHS`, and `isPublicInfoPath(pathname)` helper. Zero Next.js imports so Node unit tests can import it directly.
- `src/lib/supabase/middleware.ts`: Spread `PUBLIC_INFO_PATHS` into `getPublicPaths()` so all 7 routes remain publicly accessible.
- `src/components/public/PublicInfoShell.tsx`: Shared dark-glass reading layout with ambient teal/blue glow matching `/login`, sticky top header (brand + "Back to Login" + "Create Account"), horizontal pill nav across all 7 pages, responsive left/top table of contents from `sections`, title/subtitle/badge/effective-date header, optional counsel-review alert for legal documents (`showLegalNotice`), main article content, and compact footer linking all 7 pages plus `mailto:` contact.
- `src/components/public/PublicLinksFooter.tsx`: Compact accessible footer component displaying links to all 7 `PUBLIC_INFO_PAGES` for `/login` and `/signup`.
- Pages (Server Components with per-page `metadata.title` & `metadata.description`):
  - `src/app/privacy/page.tsx`
  - `src/app/terms/page.tsx`
  - `src/app/disclaimer/page.tsx`
  - `src/app/security/page.tsx`
  - `src/app/cookies/page.tsx`
  - `src/app/guide/page.tsx`
  - `src/app/support/page.tsx`
- `src/app/login/page.tsx` & `src/app/signup/page.tsx`: Switch `/login` outer container from `h-screen overflow-hidden` to `min-h-screen overflow-x-hidden py-8 px-4 flex-col gap-6` (and matching layout polish on `/signup`) and render `<PublicLinksFooter />` below the card.
- `tests/public-pages.test.ts`: Verify `APP_LEGAL` values, `PUBLIC_INFO_PAGES` completeness/uniqueness, `isPublicInfoPath` boundary matching, `middleware.ts` referencing `PUBLIC_INFO_PATHS`, all 7 route files existing, `/login` & `/signup` importing `PublicLinksFooter`, and accurate hospital/India/email copy across the pages (plus verifying no mention of `auth_leaked_password_protection`).

## Left to the Builder

- Exact section copy and visual spacing inside each of the 7 pages (grounded strictly in real repository facts from `README.md`, `DoctorsPro.md`, `src/lib/auth/permissions.ts`, and `src/lib/specialties/`).
- Optional lightweight `scroll-mt-24` anchor styling and `print:`-friendly utility classes on `PublicInfoShell`.
- Verification execution (`npx tsc --noEmit`, `npm test`, `npm run lint`, `npm run build`).
