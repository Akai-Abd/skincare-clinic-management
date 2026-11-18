# 🩺 SkinCare Clinic Pro

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16.1.6-black?style=for-the-badge&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19.2.3-61DAFB?style=for-the-badge&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-blue?style=for-the-badge&logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4.x-38B2AC?style=for-the-badge&logo=tailwind-css" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Supabase-Auth_%26_Postgres-3ECF8E?style=for-the-badge&logo=supabase" alt="Supabase" />
  <img src="https://img.shields.io/badge/shadcn%2Fui-3.8.4-black?style=for-the-badge" alt="shadcn/ui" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Deploy-Vercel-black?style=for-the-badge&logo=vercel" alt="Vercel" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="MIT License" />
  <img src="https://img.shields.io/badge/Version-0.2.3-blue?style=for-the-badge" alt="Version 0.2.3" />
</p>

A production-grade, full-stack clinic management system purpose-built for dermatologists and skincare practices. Built with Next.js 16 (App Router, Server Actions) and Supabase (PostgreSQL, Auth, Storage, RLS).

🔗 **Repository:** [https://github.com/Akai-Abd/skincare-clinic-management](https://github.com/Akai-Abd/skincare-clinic-management)  
📋 **Full PRD & Spec:** See [Skincare.md](Skincare.md) for complete architecture and functional specifications.

---

## ✨ Features

- **📊 Analytics Dashboard:** Glassmorphism UI with 4 KPI cards (Patients, Today's Appointments, Treatments, Revenue in ₹ INR with native currency icon), 7-week sparklines, revenue area charts, procedure breakdowns, and live activity feeds.
- **👤 Patient Management:** Complete records with auto-generated patient codes (`PT-xxx`), server-side pagination with Next.js 16 `searchParams`, Server Actions for secure mutations, skin types, medical history, allergies, and tabbed histories.
- **📅 Appointment Scheduling:** Interactive calendar (`react-big-calendar`) with booking dialog, status tracking (scheduled, completed, cancelled, no-show), date-bounded query optimization, and patient quick-search.
- **💬 1-Click WhatsApp Reminders:** Deep-linked personalized WhatsApp appointment notifications from the appointment schedule with automated international phone sanitization.
- **💉 Treatment Tracking & Medicines:** Clinical treatment logs with skin concerns, multi-session course counters (`session_number` of `total_sessions`), granular medicine administration (dosage, frequency, timing, duration), and before/after photo tracking.
- **🖼️ Results & Photo Gallery:** Secure before/after clinical photo management stored in Supabase Storage (`treatment-photos`) with database-level array filtering.
- **📋 Consent Forms:** Digital consent forms (general, procedure, photography, anesthesia) with integrated HTML5 canvas signature pad capture.
- **💊 Prescriptions & Rx Templates:** Reusable prescription templates by skin concern and printable Rx layouts featuring clinic branding.
- **🏷️ Treatment Catalog & Medicine Inventory:** Configurable service catalog with duration/pricing and medicine stock inventory tracking with low-stock threshold alerts (`min_stock_alert`) and notification center badges.
- **💰 Invoicing & Billing:** Line-item invoice generation, payment method and status tracking, INR currency formatting, and dedicated print views.
- **📤 Data Export (CSV):** Zero-dependency browser CSV export across Patients, Invoices, Medicines, and Treatments with formula injection sanitization (`=`, `+`, `-`, `@`) for secure accounting and reporting.
- **📞 Communication Logs:** Patient contact logs across calls, WhatsApp, email, and SMS.
- **⚙️ Clinic Branding & Print Settings:** Doctor profile, clinic logo upload, custom print headers/footers, and live print preview.
- **🔒 Multi-Tenant Authentication & Security:** Supabase Auth (SSR session cookies), password reset/recovery, dedicated auth error handling, and PostgreSQL Row Level Security (RLS) policies scoped per doctor across all clinical, inventory, and billing tables.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | Next.js 16.1.6 (App Router, Server Components, Server Actions) |
| **Language** | TypeScript 5.x (Strict) |
| **Runtime** | Node.js ≥ 24.15.0 |
| **Database & Auth** | Supabase (PostgreSQL + Auth + Storage + RLS) |
| **Styling** | Tailwind CSS 4.x + `tw-animate-css` |
| **UI Components** | shadcn/ui (Radix UI primitives) |
| **Charts** | Recharts 3.x |
| **Calendar** | react-big-calendar 1.x + date-fns 4.x |
| **Forms & Validation** | React Hook Form 7.x + Zod 4.x |
| **Testing** | Vitest 5.x (Automated unit test suite) |
| **Deployment** | Vercel (Edge & Serverless) |

---

## 📸 Preview

<p align="center">
  <img src="https://github.com/user-attachments/assets/c44555ba-b0c8-4302-9ba4-bbd4f292f77d" alt="SkinCare Clinic Pro Interface" width="850" />
</p>

---

## ⚡ Getting Started

### Prerequisites

- **Node.js** ≥ 24.15.0 (pinned in `.nvmrc`)
- A **Supabase** project (free tier works)

### 1. Clone & Install

```bash
git clone https://github.com/Akai-Abd/skincare-clinic-management.git
cd skincare-clinic-management
npm install
```

### 2. Environment Setup

Create a `.env.local` file in the project root:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

### 3. Database Setup

Apply the SQL migrations to your Supabase project in order (via Supabase SQL Editor or CLI):

1. `supabase/migrations/20260101_initial_schema.sql` — Core tables, foreign keys, indexes, and RLS policies
2. `supabase/migrations/20260507_consent_forms.sql` — Consent forms table and RLS policies
3. `supabase/migrations/20261118_low_stock_and_sessions.sql` — Low-stock threshold alerts and multi-session course counters
4. `supabase/migrations/20261119_multi_tenant_rls.sql` — Multi-tenant doctor isolation, legacy backfill, and strict RLS scoping

Ensure the following Supabase Storage buckets exist:
- `treatment-photos` (Public or signed access for treatment before/after images)
- `clinic-assets` (Public for clinic logos)

### 4. Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first run, complete initial clinic setup at `/setup`.

---

## 📂 Project Structure

```bash
.
├── src/
│   ├── actions/                  # Server Actions (mutations & data fetching)
│   ├── app/                      # Next.js App Router routes
│   │   ├── (dashboard)/          # Authenticated clinic dashboard routes
│   │   ├── auth/                 # Auth callback & error handling
│   │   ├── forgot-password/      # Password reset request
│   │   ├── login/                # Doctor login
│   │   ├── setup/                # Initial onboarding wizard
│   │   └── update-password/      # Password recovery update
│   ├── components/               # React components
│   │   ├── app/                  # Shell components (Header, Sidebar, Notifications)
│   │   ├── dashboard/            # KPI cards & dynamic chart widgets
│   │   ├── patients/             # Patient list, forms, detail tabs
│   │   ├── appointments/         # BigCalendar & appointment dialogs
│   │   ├── consent-forms/        # Table, viewer & signature pad
│   │   ├── treatments/           # Treatment table & medicine administration
│   │   ├── ui/                   # shadcn/ui primitives
│   │   └── ...                   # Billing, prescriptions, inventory
│   ├── lib/
│   │   ├── export-csv.ts         # Zero-dependency browser CSV export utility
│   │   ├── supabase/             # Supabase SSR client, server, and middleware
│   │   └── utils.ts              # Styling & helper utilities
│   └── types/                    # TypeScript interfaces
├── supabase/
│   └── migrations/               # SQL schema & RLS migrations
├── public/                       # Static assets
├── Skincare.md                   # Full Product Requirements Document (PRD)
└── package.json
```

---

## 🧪 Scripts

```bash
npm run dev      # Start development server
npm run build    # Production build
npm run start    # Start production server
npm run lint     # Run ESLint check
npm test         # Run Vitest unit tests
```

---

## 🗄️ Database Schema Overview

The database runs on PostgreSQL with Supabase Row Level Security (RLS) enforcing single-tenant doctor isolation across 12 tables:

```mermaid
erDiagram
    DOCTORS ||--o{ PATIENTS : manages
    DOCTORS ||--o{ APPOINTMENTS : schedules
    DOCTORS ||--o{ TREATMENTS : performs
    DOCTORS ||--o{ PRESCRIPTIONS : writes
    DOCTORS ||--o{ CONSENT_FORMS : issues
    DOCTORS ||--o{ INVOICES : generates

    PATIENTS ||--o{ APPOINTMENTS : books
    PATIENTS ||--o{ TREATMENTS : receives
    PATIENTS ||--o{ PRESCRIPTIONS : receives
    PATIENTS ||--o{ CONSENT_FORMS : signs
    PATIENTS ||--o{ INVOICES : billed
    PATIENTS ||--o{ COMMUNICATION_LOGS : records

    TREATMENTS ||--o{ TREATMENT_MEDICINES : prescribes
    TREATMENTS ||--o{ CONSENT_FORMS : requires
```

*Tables:* `doctors`, `patients`, `appointments`, `treatments`, `treatment_medicines`, `treatment_catalog`, `medicines`, `prescriptions`, `prescription_templates`, `invoices`, `consent_forms`, `communication_logs`.

---

## 🪪 License

This project is licensed under the [MIT License](LICENSE).

---

<p align="center">
  <b>Built By ABDURRAHMAN ❤️</b>
</p>
