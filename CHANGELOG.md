# 📝 Changelog

All notable changes to the **SkinCare Clinic Pro** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.2.1] - 2026-11-18

### 🔒 Security & Authentication
- **Password Recovery Page:** Added dedicated `/update-password` page for completing password resets via Supabase Auth (`updateUser`).
- **Auth Error Handling:** Added `/auth/auth-code-error` route with user-facing recovery guidance for invalid or expired auth codes.
- **Sanitized Credentials:** Removed hardcoded default passwords and placeholders from `/login` and `/setup` pages.
- **Baseline Migration:** Added `supabase/migrations/20260101_initial_schema.sql` defining 11 core tables, foreign keys, cascades, indexes, and comprehensive Row Level Security (RLS) policies.

### ⚡ Performance & Dashboard Refactor
- **Streamlined Dashboard UI:** Removed redundant `TreatmentStatistics` widget to simplify layout and improve initial render speed.
- **Optimized Chart Loading:** Implemented dynamic Next.js imports (`ssr: false`) with pulsing skeleton loaders for `RevenueAreaChart` and `TopTreatmentsChart`.
- **KPI Sparklines:** Added 7-week weekly-aggregated sparklines to KPI cards (Patients, Appointments, Treatments, Revenue).
- **Responsive Sizing:** Fixed Recharts `ResponsiveContainer` dimension calculations to prevent layout shift during renders.

### 🛠️ Runtime & Tooling
- **Node.js Engine:** Updated runtime requirement to `>= 24.15.0` (pinned via `.nvmrc`).
- **ESLint Configuration:** Updated `eslint.config.mjs` for Next.js 16 flat config compatibility.

### 📚 Documentation
- **PRD (`Skincare.md`):** Updated complete specification to v0.2.1 including new auth routes, streamlined dashboard spec, and database migrations.
- **README (`README.md`):** Complete redesign with accurate stack badges, setup instructions, SQL migration guidelines, and updated ERD.

---

## [0.2.0] - 2026-05-07

### ✨ Major Features
- **UI/UX Overhaul:** Introduced glassmorphism aesthetic with dark-first theme, ambient glows, and CSS animations.
- **Interactive Analytics:** Added Recharts widgets with live Supabase aggregation (Revenue Area Chart, Top Treatments, Treatment Breakdown, Patient Growth, Heatmap).
- **Digital Consent Forms:** Added consent form creation, status tracking, and digital signature capture with HTML5 canvas pad (`/consent-forms`, `20260507_consent_forms.sql`).
- **Prescription Templates:** Added reusable prescription templates grouped by skin concern (`/prescription-templates`).
- **Treatment Catalog:** Added configurable service catalog with default duration and pricing (`/treatment-catalog`).
- **Treatment Medicines:** Added granular medicine tracking linked to treatments (dosage, frequency, timing, instructions).
- **Communication Logs:** Added logging for patient calls, WhatsApp, email, and SMS inside patient detail tabs.
- **Header Notifications:** Added notification dropdown with automatic lookup of today's/tomorrow's appointments.

---

## [0.1.2] - 2026-03-19

### 🚀 Improvements & Fixes
- **INR Currency Support:** Standardized billing and revenue formatting to Indian Rupee (INR / ₹) with compact Intl formatting.
- **Invoice Management:** Added invoice delete action and fixed invoice line-item calculations.
- **Profile Photos:** Added patient photo upload capability to `PatientForm`.
- **Gallery Deletion Fixes:** Fixed Supabase Storage photo deletion by adding storage DELETE policy and absolute URL resolution.
- **Mobile Navigation:** Added responsive mobile drawer (`MobileSidebar`) with hamburger trigger.
- **Clinic Branding:** Added custom sidebar logo display.

---

## [0.1.1] - 2026-02-17

### 🎉 Initial Release
- **Core Architecture:** Next.js 16 App Router + Supabase (PostgreSQL, Auth, Storage).
- **Patient Records:** Patient creation, search, filtering, and detail tabs.
- **Appointment Scheduling:** Interactive calendar powered by `react-big-calendar`.
- **Clinical Records:** Treatment recording, medicine inventory, and printable prescriptions and invoices.
- **Performance:** Integrated `@vercel/speed-insights`.
