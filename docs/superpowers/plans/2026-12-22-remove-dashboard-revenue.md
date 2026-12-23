# Remove Revenue from Dashboard Implementation Plan

> **Status:** Shipped — verified against the repository on 2026-12-23 (`RevenueAreaChart.tsx` deleted; zero lingering dashboard revenue/cost/invoice references). Historical task checkboxes are preserved as authored.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the Revenue KPI card, Revenue Trend chart, Recent Treatments rupee cost, and all invoice/cost queries from the dashboard while reflowing the remaining cards cleanly.

**Architecture:** Edit the dashboard server page, `DashboardCharts` client component, and dashboard loading skeleton together so the `invoices` prop and financial queries are removed cleanly in one atomic TypeScript-consistent change, and delete the now-unused `RevenueAreaChart.tsx`. Keep `/billing`, its chart, and `KPICard.tsx` unchanged.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Supabase JS, ESLint 9, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-22-remove-dashboard-revenue-design.md`

## Global Constraints

- Zero new dependencies.
- Keep `/billing`, `src/components/billing/RevenueChart.tsx`, and Quick Actions `/billing/new` untouched.
- Keep `src/components/dashboard/KPICard.tsx` untouched.
- Do not leave any `invoices` query or treatment `cost` select on `src/app/(dashboard)/dashboard/page.tsx`.
- No rupee (`₹`) or revenue figures rendered anywhere on `/dashboard`.
- Match the repository's existing TypeScript, ESLint, and Tailwind conventions.

## Review Focus

- `Recent Treatments` row alignment after removing the `+₹` span — when `treatment_date` is present it must stay right-aligned cleanly; when `treatment_date` is missing, the empty container should not push or clip layout.
- `Top Treatments` loading skeleton must match the full-width layout instead of keeping `col-span-3`.
- `mkWeekly` in `dashboard/page.tsx` must work without `isRevenue` and still compute 7-week sparklines for patients, appointments, and treatments accurately.
- Dashboard loading skeleton (`src/app/(dashboard)/loading.tsx`) must display 3 cards to match the updated 3-column KPI grid across breakpoints (`md:grid-cols-3`).
- `RevenueAreaChart` must have zero lingering imports or references anywhere in `src/` or `tests/`.

---

### Task 1: Remove Revenue Card, Chart, Cost Display, and Financial Queries from Dashboard

**Files:**
- Delete: `src/components/dashboard/RevenueAreaChart.tsx`
- Modify: `src/app/(dashboard)/dashboard/page.tsx`
- Modify: `src/components/dashboard/DashboardCharts.tsx`
- Modify: `src/app/(dashboard)/loading.tsx`

**Interfaces:**
- Produces:
  - `DashboardChartsProps` without `invoices: InvoiceData[]`
  - `DashboardPage` rendering 3 KPI cards (`Total Patients`, `Appointments`, `Treatments`) in `grid gap-4 md:grid-cols-3`
  - `DashboardLoading` rendering 3 skeleton cards in `grid gap-4 md:grid-cols-3`

- [ ] **Step 1: Delete `src/components/dashboard/RevenueAreaChart.tsx`**

Confirm via grep that no file outside `DashboardCharts.tsx` and `dashboard/page.tsx` references `RevenueAreaChart`, then remove `src/components/dashboard/RevenueAreaChart.tsx`.

- [ ] **Step 2: Update `src/components/dashboard/DashboardCharts.tsx`**

- Remove the dynamic `RevenueAreaChart` import and the `InvoiceData` interface.
- Remove `invoices: InvoiceData[]` from `DashboardChartsProps` and from the `DashboardCharts` parameter destructuring.
- Update the `TopTreatmentsChart` dynamic loading fallback class from `col-span-3 h-[350px]` to `w-full h-[240px]` (matching `TopTreatmentsChart`'s compact height instead of the removed Recharts area chart height).
- Replace the `grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-7` row with a single full-width `<TopTreatmentsChart treatments={allTreatments} />` wrapper.
- Remove the `+₹{(treatment.cost || 0).toLocaleString('en-IN')}` `<span>` inside **Recent Treatments**, keeping `treatment.treatment_date` formatted as `dd MMM` right-aligned (only rendering the right-hand container when `treatment.treatment_date` is truthy).

- [ ] **Step 3: Update `src/app/(dashboard)/dashboard/page.tsx`**

- Update the comment on `sixMonthWindow` so it no longer mentions the KPI card subtitle or `RevenueAreaChart` (it still bounds the `treatments` query for `TopTreatmentsChart`).
- Remove `{ data: invoices }` and its `supabase.from('invoices')...` query from `Promise.all`.
- Remove `cost` from both `supabase.from('treatments').select(...)` column lists.
- Remove `paidInvoices`, `totalRevenue`, `revenueSparkline`, `revThisMonth`, `revLastMonth`, `formatINR`, and the `Revenue` entry in `kpiCards`.
- Simplify `mkWeekly(data: Record<string, unknown>[], dateKey: string)` by removing the `isRevenue` flag and sum branch (always returning `filtered.length`).
- Change the KPI grid wrapper from `grid gap-4 md:grid-cols-2 lg:grid-cols-4` to `grid gap-4 md:grid-cols-3`, and pass `value={card.value}` directly to `<KPICard />`.
- Remove the `invoices={paidInvoices}` prop passed to `<DashboardCharts />`.

- [ ] **Step 4: Update `src/app/(dashboard)/loading.tsx`**

Change the KPI skeleton grid from `md:grid-cols-2 lg:grid-cols-4` with `[1, 2, 3, 4]` to `md:grid-cols-3` with `[1, 2, 3]`.

- [ ] **Step 5: Verify no lingering revenue/cost/invoice references on dashboard**

Run: `rg -n "RevenueAreaChart|invoices|totalRevenue|revenueSparkline|revThisMonth|revLastMonth|IndianRupee|formatINR|\bcost\b|₹" src/app/\(dashboard\)/dashboard/ src/components/dashboard/ src/app/\(dashboard\)/loading.tsx`
Expected: Only unrelated matches if any — zero matches for `RevenueAreaChart`, `invoices`, `totalRevenue`, `revenueSparkline`, `revThisMonth`, `revLastMonth`, `formatINR`, `cost`, or `₹` in `dashboard/page.tsx`, `DashboardCharts.tsx`, and `loading.tsx` (note `KPICard.tsx` intentionally keeps its unused `IndianRupee` icon import per Global Constraints).

---

### Task 2: Verify Types, Lint, Tests, and Production Build, then Commit

**Files:**
- Verify: entire repository build, lint, tests, and diff.

- [ ] **Step 1: Run typecheck, lint, and unit tests**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: Exit code 0 with zero TypeScript errors, zero ESLint errors (report any pre-existing warnings), and all unit tests in `tests/core.test.ts` passing.

- [ ] **Step 2: Run production Next.js build**

Run: `npm run build`
Expected: Exit code 0 with `/dashboard` compiled cleanly as a route.

- [ ] **Step 3: Review diff and commit**

Run: `git status -s && git diff --stat`
Confirm only the 4 intended code files are modified/deleted (no unrelated files). Commit with:
```bash
git add -A -- src/app/\(dashboard\)/dashboard/page.tsx src/app/\(dashboard\)/loading.tsx src/components/dashboard/DashboardCharts.tsx src/components/dashboard/RevenueAreaChart.tsx
git commit -m "Remove revenue card, chart, and income data from dashboard"
```
