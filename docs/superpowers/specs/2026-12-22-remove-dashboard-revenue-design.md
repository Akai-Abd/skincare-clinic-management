# Remove Revenue from Dashboard — Design

## Intent & Why

Remove the Revenue KPI card, the Revenue Trend chart, and all income/cost figures from the main dashboard so the doctor's income is not visible on the dashboard screen.

## Goals

- Remove the **Revenue** KPI card from the dashboard and reflow the KPI grid to 3 balanced columns (`Total Patients`, `Appointments`, `Treatments`).
- Match the dashboard loading skeleton to 3 KPI card placeholders instead of 4.
- Remove the **Revenue Trend** chart from the dashboard and delete its unused component (`src/components/dashboard/RevenueAreaChart.tsx`).
- Let **Top Treatments** span the full width of its row instead of occupying 3 of 7 columns.
- Remove the `+₹...` cost display from **Recent Treatments** on the dashboard so no rupee figures appear on the page.
- Stop querying `invoices` and treatment `cost` on the dashboard server page so financial amounts are neither queried nor serialized to the browser for `/dashboard`.

## Non-Goals

- Do not remove, alter, or restrict access to the `/billing` page or its `src/components/billing/RevenueChart.tsx` component.
- Do not remove the Quick Actions shortcut to `/billing/new`.
- Do not change database schemas, RLS policies, or role-based access control.
- Do not remove `IndianRupee` support from the shared `KPICard` component (keeping the change minimal).

## Anti-Goals

- Leaving `invoices` or treatment `cost` queries running on the dashboard while only hiding the UI, which would still leak financial data in the RSC payload and waste DB queries.
- Leaving an orphaned 4-column grid or narrow 3/7-column chart card creating broken visual alignment.
- Breaking `/billing`, `/treatments`, `/appointments`, or `/patients`.

## Constraints

- Reuse existing dependencies and styling (`tailwindcss`, existing glass-card styles, existing `KPICard`, `TopTreatmentsChart`, and `DashboardCharts`).
- Follow existing repository conventions (Next.js App Router, strict TypeScript, ESLint, `node --test`).
- No new packages.

## Approaches

1. **Hide revenue UI only (rejected):** Simply stop rendering the Revenue card and `RevenueAreaChart`. Trade-off: fastest edit, but leaves `invoices` and `cost` queried and serialized to the client, leaves `+₹` amounts visible in Recent Treatments, and leaves unbalanced 4-col/7-col grids. Rejected because it undermines the security intent and breaks layout.
2. **Full dashboard financial removal with layout reflow (chosen):** Remove the Revenue card, `RevenueAreaChart` (and file), Recent Treatments `+₹` amount, and all `invoices` / `cost` queries & props from the dashboard, while reflowing the KPI grid and loading skeleton to 3 columns and expanding `TopTreatmentsChart` to full width. Trade-off: slightly wider edit across 4 files, leaves `/billing` and RBAC separate. Chosen because it cleanly eliminates income exposure on the dashboard with minimal scope.
3. **Role-based visibility gating (rejected for now):** Add doctor/staff roles and conditionally render revenue and restrict `/billing`. Trade-off: stronger security across the whole app, but requires schema, auth, and user-management changes far beyond the requested dashboard change. Noted as a follow-up if staff accounts exist.

## Decided Implementation Details

- `src/app/(dashboard)/dashboard/page.tsx`:
  - Remove the `invoices` Supabase query and `cost` from both `treatments` selects.
  - Remove `paidInvoices`, `totalRevenue`, `revenueSparkline`, `revThisMonth`, `revLastMonth`, `isRevenue` parameter on `mkWeekly`, the Revenue KPI card entry, `formatINR`, and the `invoices` prop passed to `DashboardCharts`.
  - Change KPI grid from `lg:grid-cols-4` to `lg:grid-cols-3` (`grid gap-4 md:grid-cols-3`).
- `src/components/dashboard/DashboardCharts.tsx`:
  - Remove the dynamic `RevenueAreaChart` import, `InvoiceData` interface, and `invoices` prop from `DashboardChartsProps` and destructuring (also remove unused `PatientData` / `appointments` / `patients`? Leave unrelated props alone unless directly unused by this change — keep diff focused on revenue removal).
  - Replace the 7-column row with a full-width wrapper for `TopTreatmentsChart` (and update its loading placeholder from `col-span-3` to `w-full`).
  - Remove the `+₹{(treatment.cost || 0).toLocaleString('en-IN')}` span inside Recent Treatments while keeping the formatted `treatment_date`.
- `src/components/dashboard/RevenueAreaChart.tsx`: delete (no other callers in `src/` or `tests/`).
- `src/app/(dashboard)/loading.tsx`: change skeleton grid from `md:grid-cols-2 lg:grid-cols-4` with `[1, 2, 3, 4]` to `md:grid-cols-3` with `[1, 2, 3]`.

## Left to the Builder

- Exact class details for the full-width `TopTreatmentsChart` container and date alignment in `Recent Treatments` rows (ensure clean vertical centering when the rupee span is removed).
- Verification command ordering (`tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`).
