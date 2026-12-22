# Mobile Responsive Optimization Design

**Date:** 2026-12-23
**Status:** Approved (user selected Option 1 / proceeded with design)

## Intent & Why

Make every page and interactive flow in Doctor's Pro—public landing and legal pages, authentication, onboarding/setup, patient booking/consent/portal/Rx-verification flows, and the full authenticated hospital dashboard—work comfortably and without layout breakage across all mobile resolutions (`320px` through `768px`, portrait and landscape) while preserving the existing desktop experience.

## Goals

- Zero horizontal page overflow from `320px` to `768px` (and up).
- Proper mobile viewport height handling (`h-dvh` / `min-h-dvh`) and safe-area padding for notched devices.
- Eliminate double outer padding inside the dashboard shell.
- Readable typography, wrapped headers/toolbars, full-width mobile controls (`Select`, buttons, filters), and accessible `>= 40–44px` touch targets on key actions.
- Adaptive mobile UX for `CalendarView` (default Agenda view on `< md`, responsive `react-big-calendar` toolbar/grid CSS) and usable horizontal scrolling for data-dense tables.
- Make `TabsList`, `DialogContent`, `SheetContent`, `SignaturePad`, `PrintPreview`, and print templates mobile-safe without breaking `@media print` output.
- Preserve existing desktop (`md:`/`lg:`/`xl:`) visual layout, accessibility attributes, security logic, and hospital terminology rules.

## Non-Goals

- Redesigning desktop visual aesthetics or adding new business features.
- Rewriting every table into stacked mobile cards (kept horizontally scrollable with responsive toolbars/headers per Option 1).
- Changing backend actions, database schemas, or middleware auth rules.

## Approaches Considered

1. **Adaptive mobile UX (Selected):** Default calendar to Agenda view on small screens with compact toolbar CSS; keep data tables horizontally scrollable with responsive toolbars, stacked headers, and fixed-width controls converted to `w-full sm:w-[...]`; fix shell padding, `dvh`, header crowding, mobile clinic switcher, dialogs, tabs, signature pad, and print previews. Best balance of usability, minimal regression risk, and zero lost columns.
2. **Full card-view conversion:** Rebuild every management table into mobile cards on `< md`. Rejected due to much larger scope and harder clinical row scanning.
3. **Pure CSS/scroll containment:** Only fix overflows, padding, and wrapping while leaving Month view and controls unchanged. Rejected because `react-big-calendar` Month view and `500px` canvas remain cramped/broken on `320–390px` phones.

## Decisions

- **Shell (`DashboardLayout`, `Header`, `MobileSidebar`):** Use `h-dvh` on dashboard container and `p-3 sm:p-4 md:p-6` on `<main>`. Remove duplicate outer `p-6`/`p-8` from dashboard child pages. On `< sm`, collapse the header search bar into an expandable toggle button (or full-width bar when opened) so the mobile top bar never cramps; expose the multi-hospital switcher inside `MobileSidebar` when `memberships.length > 1`. Set `MobileSidebar` drawer width to `w-[min(86vw,320px)]`.
- **Globals (`globals.css`):** Add `viewportFit: 'cover'` in `layout.tsx`, safe-area utility helpers, `-webkit-text-size-adjust: 100%`, and responsive `@media (max-width: 767px)` overrides for `react-big-calendar` (`.rbc-toolbar`, `.rbc-month-view`, `.rbc-time-view`, `.rbc-agenda-view`).
- **UI Primitives (`tabs.tsx`, `dialog.tsx`, `sheet.tsx`, `button.tsx`):** Make `TabsList` `max-w-full overflow-x-auto justify-start sm:justify-center` (wrapping scroll safely without breaking desktop). Add `max-h-[calc(100dvh-2rem)] overflow-y-auto` and tighter mobile padding (`p-4 sm:p-6`) to `DialogContent`. Add safe-area bottom/top padding to `SheetContent`.
- **Clinical & Interactive Views:**
  - `CalendarView`: Default to `Views.AGENDA` on `< 768px` (user can still switch to Day/Week/Month), responsive header/button layout, and `min-h-[520px] h-[calc(100dvh-11rem)]`.
  - `SignaturePad`: Remove hardcoded `canvas.style.width = `${width}px``, measure container width with `ResizeObserver`, and properly scale mouse/touch coordinates to logical canvas space.
  - `PrintPreview`, `InvoicePrintTemplate`, `PrescriptionPrintTemplate`: Responsive screen padding (`p-3 sm:p-6 md:p-8`), wrapped action bars, horizontally scrollable invoice/Rx tables on screen, `print:` styles preserving exact A4 output.
  - `HeroPreview`, `LandingNavbar`, `LandingSections`, `SpecialtyShowcase`, `RoleSecuritySection`, `PublicInfoShell`, `PublicBookingClient`, `PatientPortalClient`, auth/onboarding/setup pages: Wrap tight headers/badges/rows, prevent 320px clipping, keep touch targets comfortable.
- **Dashboard Pages & Tables:** Remove duplicate `p-6`/`p-8` wrappers, change rigid headers to `flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`, scale `text-3xl` to `text-2xl sm:text-3xl`, make filter `SelectTrigger`s `w-full sm:w-[...]`, collapse tight `grid-cols-2` where needed on `320px`, and ensure every table wrapper has `overflow-x-auto`.

## Verification Strategy

- Static/unit test suite (`tests/mobile-responsive.test.ts` + existing `npm test`).
- `npm run lint` and `npm run build` exit 0.
- Headless Playwright/browser viewport verification across `320x568`, `375x812`, `390x844`, `430x932`, `640x960`, `768x1024`, and `844x390` (landscape) checking for zero horizontal overflow (`scrollWidth <= innerWidth`) and clean visual rendering if Chromium is available.
