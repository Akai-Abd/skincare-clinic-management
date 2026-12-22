# Mobile Responsive Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Optimize every page and component in Doctor's Pro for responsive mobile viewing across `320px–768px` (portrait and landscape) without degrading desktop layout or existing tests.

**Architecture:** Fix global shell, viewport, CSS (`react-big-calendar` + safe areas), and shadcn UI primitives first so every downstream page inherits clean sizing, scrolling, and overflow containment. Then systematically update dashboard pages, management tables/forms, clinical/print/signature widgets, and public/auth/onboarding flows.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS v4, Radix/shadcn UI, `react-big-calendar`, Recharts, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-23-mobile-responsive-optimization-design.md`

## Global Constraints

- Preserve desktop (`md:`/`lg:`/`xl:`) visual layout and existing functionality.
- Do not modify backend actions, Supabase RLS/migrations, or middleware allowlists.
- Preserve hospital terminology and existing test assertions in `tests/landing-page.test.ts` and `tests/public-pages.test.ts`.
- Keep `@media print` A4 formatting intact on invoice and prescription print templates.

## Review Focus

1. `320px` width (iPhone SE 1st gen) — no horizontal page overflow, clipped buttons, or unreadable header items.
2. Tall dialogs/sheets on short landscape phones (`844x390`) — scrollable content with close and submit controls reachable.
3. `SignaturePad` touch drawing on resized mobile viewports — ink tracks the finger accurately with zero canvas overflow.
4. `react-big-calendar` on mobile (`< 768px`) — Agenda view default, wrapped toolbar buttons, horizontally scrollable Week/Month fallback.
5. Print templates on mobile screens — readable wrapped toolbar and horizontally scrollable tables on screen while printing full A4 unchanged.

---

### Task 1: Root viewport, global CSS, dashboard shell, and UI primitives

**Files:**
- Modify: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/(dashboard)/layout.tsx`, `src/components/app/Header.tsx`, `src/components/app/MobileSidebar.tsx`, `src/components/ui/tabs.tsx`, `src/components/ui/dialog.tsx`, `src/components/ui/sheet.tsx`

- [ ] Add `viewportFit: 'cover'` in `src/app/layout.tsx` and mobile base/calendar CSS rules in `src/app/globals.css`.
- [ ] Update `DashboardLayout` to `h-dvh`, `min-w-0`, and `p-3 sm:p-4 md:p-6`.
- [ ] Update `Header` with expandable mobile search toggle (`< sm`) and `MobileSidebar` with responsive width (`w-[min(86vw,320px)]`) and multi-hospital switcher.
- [ ] Update `TabsList`, `DialogContent`, and `SheetContent` for horizontal scroll / `dvh` height containment / safe-area insets.

### Task 2: Dashboard pages (dedupe padding, responsive headers, grids, headings)

**Files:**
- Modify: All pages under `src/app/(dashboard)/` that apply duplicate `p-6`/`p-8`, non-wrapping `flex items-center justify-between` headers, rigid `grid-cols-2+`, or unscaled `text-3xl` headings.
- Modify: `src/components/dashboard/WelcomeBanner.tsx`, `src/components/dashboard/DashboardCharts.tsx`, `src/components/dashboard/KPICard.tsx`, `src/components/dashboard/QuickActions.tsx`, `src/components/dashboard/TopTreatmentsChart.tsx`

- [ ] Remove duplicate outer padding inside dashboard child pages (relying on shell `p-3 sm:p-4 md:p-6`).
- [ ] Make all page headers stack cleanly on narrow phones (`flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`) and headings scale (`text-2xl sm:text-3xl`).
- [ ] Ensure KPI, chart, queue, billing, analytics, recall, encounter, treatment, medicine, catalog, template, consent, team, and settings grids collapse cleanly on `320–430px`.

### Task 3: Calendar, tables, forms, signature pad, and clinical views

**Files:**
- Modify: `src/components/appointments/CalendarView.tsx`, `src/components/appointments/AppointmentDialog.tsx`
- Modify: `src/components/consent-forms/SignaturePad.tsx`, `src/components/consent-forms/ConsentFormsTable.tsx`, `src/components/consent-forms/ConsentFormViewer.tsx`
- Modify: `src/components/billing/InvoicesTable.tsx`, `src/components/billing/InvoiceForm.tsx`, `src/components/billing/RevenueChart.tsx`
- Modify: `src/components/patients/*`, `src/components/treatments/*`, `src/components/treatment-catalog/*`, `src/components/medicines/*`, `src/components/prescription-templates/*`, `src/components/prescriptions/PrescriptionForm.tsx`, `src/components/team/TeamManagerClient.tsx`, `src/components/encounters/EncounterWorkspaceClient.tsx`, `src/components/specialties/widgets/SpecialtyWidgets.tsx`, `src/components/specialties/DynamicFieldRenderer.tsx`

- [ ] Default `CalendarView` to `Views.AGENDA` on `< 768px` with responsive header and `h-[calc(100dvh-11rem)]`.
- [ ] Fix `SignaturePad` responsive canvas sizing and coordinate scaling via `ResizeObserver`.
- [ ] Make filter toolbars, `SelectTrigger`s (`w-full sm:w-[...]`), action rows, and form grids wrap/stack cleanly across all table & clinical form components.
- [ ] Ensure every data table and specialty chart scrolls cleanly inside `overflow-x-auto`.

### Task 4: Print templates, preview, public, portal, auth, onboarding & setup pages

**Files:**
- Modify: `src/components/billing/InvoicePrintTemplate.tsx`, `src/components/prescriptions/PrescriptionPrintTemplate.tsx`, `src/components/settings/PrintPreview.tsx`
- Modify: `src/components/landing/HeroPreview.tsx`, `src/components/landing/LandingNavbar.tsx`, `src/components/landing/LandingSections.tsx`, `src/components/landing/SpecialtyShowcase.tsx`, `src/components/landing/RoleSecuritySection.tsx`
- Modify: `src/components/public/PublicInfoShell.tsx`, `src/components/public/PublicBookingClient.tsx`, `src/components/portal/PatientPortalClient.tsx`
- Modify: `src/app/onboarding/page.tsx`, `src/app/setup/setup-client.tsx`, `src/app/login/page.tsx`, `src/app/signup/page.tsx`, `src/app/forgot-password/page.tsx`, `src/app/update-password/page.tsx`, `src/app/consent/[token]/page.tsx`, `src/app/rx/verify/[code]/page.tsx`, `src/app/invite/[token]/page.tsx`

- [ ] Fix screen padding, toolbar wrapping, and table overflow in print templates and `PrintPreview` while preserving A4 print CSS.
- [ ] Tighten `HeroPreview`, `LandingSections`, `PublicBookingClient`, `PatientPortalClient`, onboarding, and auth/setup pages for `320px+` clarity and zero overflow.

### Task 5: Automated responsive regression tests & full verification

**Files:**
- Create: `tests/mobile-responsive.test.ts`

- [ ] Write targeted tests verifying `viewportFit`, `h-dvh`, shell padding, responsive `TabsList`/`DialogContent`/`SheetContent`, `SignaturePad` coordinate scaling, `CalendarView` mobile default view, print template overflow protection, and header/mobile sidebar responsiveness.
- [ ] Run `npm test`, `npm run lint`, `npm run build`.
- [ ] If Chromium/Playwright is available, run a headless mobile viewport sweep across `320x568`, `375x812`, `390x844`, `430x932`, `768x1024`, and `844x390` verifying zero horizontal overflow.
