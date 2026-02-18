# 📋 Product Requirements Document (PRD)

## Skincare Clinic Management System

**Version:** 0.1.1  
**Author:** Akai-Abd  
**Last Updated:** February 18, 2026  
**Repository:** [skincare-clinic-management](https://github.com/Akai-Abd/skincare-clinic-management)  
**Live URL:** Deployed on Vercel

---

## 1. Executive Summary

The **Skincare Clinic Management System** is a production-ready web application designed to digitize and streamline daily operations for dermatology and skincare clinics. It provides a unified platform for managing patient records, appointment scheduling, treatment tracking, billing/invoicing, prescriptions, medicine inventory, and clinical result documentation — all within a modern, responsive dashboard.

The system is built as a **single-doctor/single-clinic** application, with the database architecture ready to scale to multi-doctor, multi-clinic configurations in the future.

---

## 2. Product Vision

### 2.1 Problem Statement

Skincare clinics in India and similar markets face operational challenges:
- **Paper-based or fragmented** patient records scattered across files and spreadsheets
- **No centralized scheduling** — double bookings and missed appointments
- **Manual billing** — hand-written invoices prone to errors
- **Difficulty tracking treatment progress** — before/after comparisons, session counts, and follow-ups
- **No clinical documentation** — lack of digital prescriptions and treatment history

### 2.2 Solution

A modern, cloud-based clinic management system that:
- Centralizes all patient, appointment, treatment, and billing data
- Provides visual scheduling via calendar views
- Generates invoices and prescriptions with customizable print layouts
- Tracks treatment progress with session management and photo galleries
- Operates securely with authentication and role-based access

### 2.3 Target Users

| Role | Description |
|------|-------------|
| **Doctor / Clinic Owner** | Primary user — manages patients, treatments, prescriptions, and clinic settings |
| **Reception / Staff** | Books appointments, registers patients, handles billing (future RBAC) |

### 2.4 Market Context

- **Region Focus:** India (INR currency, IST timezone, Indian address formats with pincode/state)
- **Clinic Size:** Small to medium single-doctor skincare/dermatology clinics
- **Deployment:** Cloud-hosted SaaS (Vercel + Supabase)

---

## 3. Tech Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Next.js 16 (App Router, Server Components) |
| **Language** | TypeScript |
| **Styling** | Tailwind CSS v4, tw-animate-css |
| **UI Library** | shadcn/ui (Radix UI primitives), Lucide Icons |
| **Forms** | React Hook Form + Zod validation |
| **Charts** | Recharts |
| **Calendar** | react-big-calendar |
| **Backend** | Supabase (PostgreSQL 17, Auth, Storage, RLS) |
| **Authentication** | Supabase Auth (email/password) |
| **File Storage** | Supabase Storage (`clinic-assets` bucket) |
| **Theme** | next-themes (dark/light/system) |
| **Notifications** | Sonner (toast notifications) |
| **Fonts** | Inter (Google Fonts via next/font) |
| **Deployment** | Vercel (with Speed Insights) |
| **Monitoring** | Vercel Speed Insights |

---

## 4. System Architecture

```mermaid
flowchart LR
    subgraph Client["Browser (Client)"]
        UI["Next.js Frontend<br/>(React Server Components + Client Components)"]
    end

    subgraph Vercel["Vercel Platform"]
        SSR["Server-Side Rendering"]
        SA["Server Actions"]
        MW["Auth Middleware"]
    end

    subgraph Supabase["Supabase Cloud (ap-south-1)"]
        AUTH["Supabase Auth"]
        DB["PostgreSQL 17<br/>(14 tables, RLS enabled)"]
        STOR["Supabase Storage<br/>(clinic-assets bucket)"]
    end

    UI --> SSR
    UI --> SA
    SSR --> MW
    MW --> AUTH
    SA --> DB
    SSR --> DB
    SA --> STOR
```

### 4.1 Key Architecture Decisions

- **Server Components by default** — Pages fetch data directly via Supabase server client, eliminating API route boilerplate
- **Server Actions** — Mutations (create appointment, upload logo) use `'use server'` functions with `revalidatePath`
- **Supabase middleware** — Session management via `updateSession()` middleware on all routes
- **Row-Level Security (RLS)** — Enabled on all 14 database tables
- **Parallel data fetching** — Dashboard uses `Promise.all()` for concurrent queries
- **Mock user fallback** — Dashboard layout tolerates auth failures gracefully for development

---

## 5. Database Schema

### 5.1 Entity-Relationship Diagram

```mermaid
erDiagram
    DOCTORS ||--o{ PATIENTS : manages
    DOCTORS ||--o{ APPOINTMENTS : attends
    DOCTORS ||--o{ TREATMENTS : performs
    DOCTORS ||--o{ INVOICES : creates
    DOCTORS ||--o{ PRESCRIPTIONS : writes
    DOCTORS ||--o{ MEDICINE_CATALOG : maintains
    DOCTORS ||--o{ TREATMENT_CATALOG : defines
    DOCTORS ||--o{ PRESCRIPTION_TEMPLATES : saves
    DOCTORS ||--o{ COMMUNICATION_LOGS : records

    PATIENTS ||--o{ APPOINTMENTS : books
    PATIENTS ||--o{ TREATMENTS : receives
    PATIENTS ||--o{ INVOICES : pays
    PATIENTS ||--o{ PRESCRIPTIONS : receives
    PATIENTS ||--o{ PATIENT_RESULTS : has
    PATIENTS ||--o{ TREATMENT_MEDICINES : prescribed
    PATIENTS ||--o{ COMMUNICATION_LOGS : about

    TREATMENTS ||--o{ TREATMENT_MEDICINES : uses
    TREATMENTS ||--o{ PATIENT_RESULTS : produces
    TREATMENTS ||--o{ APPOINTMENTS : linked_to
    TREATMENTS ||--o{ INVOICES : billed_for

    APPOINTMENTS ||--o{ PRESCRIPTIONS : generates

    PRESCRIPTIONS ||--o{ PRESCRIPTION_ITEMS : contains
    MEDICINE_CATALOG ||--o{ PRESCRIPTION_ITEMS : referenced_by

    INVOICES ||--o{ INVOICE_ITEMS : contains
```

### 5.2 Tables Overview

| # | Table | Rows | Purpose |
|---|-------|------|---------|
| 1 | `doctors` | 1 | Clinic doctor profiles, branding, print settings |
| 2 | `patients` | 4 | Patient demographics, medical history, emergency contacts |
| 3 | `appointments` | 4 | Scheduled visits with date, time, duration, status |
| 4 | `treatments` | 6 | Treatment records with sessions, costs, before photos |
| 5 | `invoices` | 1 | Bills with subtotal, discount, tax, payment status |
| 6 | `invoice_items` | 1 | Line items per invoice (auto-computed total) |
| 7 | `prescriptions` | 4 | Prescription headers linked to patient/doctor/appointment |
| 8 | `prescription_items` | 4 | Individual medicines in a prescription |
| 9 | `medicine_catalog` | 4 | Clinic's medicine inventory with defaults |
| 10 | `treatment_catalog` | 0 | Reusable treatment templates (not yet populated) |
| 11 | `treatment_medicines` | 0 | Medicines used during treatments |
| 12 | `patient_results` | 0 | Before/after photo results with ratings |
| 13 | `communication_logs` | 0 | Patient communication history |
| 14 | `prescription_templates` | 0 | Saved prescription templates per skin concern |

---

## 6. Feature Specifications

### 6.1 Authentication & Security

| Feature | Status | Details |
|---------|--------|---------|
| Email/password login | ✅ Implemented | Supabase Auth with `signInWithPassword` |
| Forgot password | ✅ Implemented | Email-based password reset via Supabase |
| Session middleware | ✅ Implemented | All routes protected except static assets |
| Logout | ✅ Implemented | `signOut()` with redirect to `/login` |
| Password change | ✅ Implemented | Security tab in Settings |
| Role-based access (RBAC) | 🔮 Planned | Schema supports `doctor_id` FK on all tables |

### 6.2 Dashboard (`/dashboard`)

| Feature | Status | Details |
|---------|--------|---------|
| KPI cards | ✅ Implemented | Total Patients, Today's Appointments, Total Treatments, Total Revenue (₹) |
| Treatment statistics chart | ✅ Implemented | Recharts-based visualization of treatment data over time |
| Recent treatments list | ✅ Implemented | Last 5 treatments with patient avatars and costs |
| Card navigation | ✅ Implemented | Each KPI card links to its corresponding module |

### 6.3 Patient Management (`/patients`)

| Feature | Status | Details |
|---------|--------|---------|
| Patient listing | ✅ Implemented | Sortable table with search, code, status |
| Add new patient | ✅ Implemented | Comprehensive form with demographics, medical info, emergency contacts |
| Edit patient | ✅ Implemented | Full profile editing at `/patients/[id]` |
| Patient detail view | ✅ Implemented | Tabs: Overview, Appointments, Treatments, Prescriptions |
| Delete patient | ✅ Implemented | With confirmation dialog |
| Export patients | 🎨 UI Only | Export button present, functionality not wired |
| Profile photo | ✅ Schema Ready | `profile_photo_url` field exists |
| Patient fields | ✅ Implemented | Name, code, DOB, age, gender, blood group, phone, WhatsApp, email, address (street/city/state/pincode), skin type, allergies (array), existing conditions, medical history, current medications, emergency contact, referral source, notes |

### 6.4 Appointment Scheduling (`/appointments`)

| Feature | Status | Details |
|---------|--------|---------|
| Calendar view | ✅ Implemented | react-big-calendar with month/week/day views |
| List view | ✅ Implemented | Table view with filtering |
| Create appointment | ✅ Implemented | Dialog with patient search, date/time picker, type, notes |
| Edit appointment | ✅ Implemented | Update via dialog |
| Delete appointment | ✅ Implemented | Server action with revalidation |
| Status tracking | ✅ Implemented | Scheduled, Completed, Cancelled, No-show |
| Duration | ✅ Implemented | Default 30 minutes, configurable |

### 6.5 Treatment Management (`/treatments`)

| Feature | Status | Details |
|---------|--------|---------|
| Treatment listing | ✅ Implemented | Table with patient info, date, status |
| New treatment | ✅ Implemented | Form at `/treatments/new` |
| Edit treatment | ✅ Implemented | At `/treatments/[id]` |
| Session tracking | ✅ Schema Ready | `total_sessions`, `current_session` fields |
| Treatment areas | ✅ Schema Ready | `treated_areas` array field |
| Before photos | ✅ Schema Ready | `before_photos` array field |
| Treatment costs | ✅ Implemented | Per-treatment cost tracking |
| Export treatments | 🎨 UI Only | Export button present |

### 6.6 Billing & Invoicing (`/billing`)

| Feature | Status | Details |
|---------|--------|---------|
| Invoice listing | ✅ Implemented | Table with patient name, amount, status |
| Create invoice | ✅ Implemented | Form at `/billing/new` |
| Invoice detail | ✅ Implemented | View at `/billing/[id]` |
| Revenue chart | ✅ Implemented | Last 7 days bar chart via Recharts |
| Revenue summary | ✅ Implemented | Total revenue card |
| Payment tracking | ✅ Implemented | Status: Paid, Pending, Unpaid; method field |
| Line items | ✅ Implemented | `invoice_items` with auto-computed totals |
| Invoice fields | ✅ Implemented | Invoice number (unique), subtotal, discount, tax, total, amount_paid, payment method, notes |

### 6.7 Medicine Catalog (`/medicines`)

| Feature | Status | Details |
|---------|--------|---------|
| Medicine listing | ✅ Implemented | Alphabetical table |
| Add medicine | ✅ Implemented | Form at `/medicines/new` |
| Edit medicine | ✅ Implemented | At `/medicines/[id]` |
| Inventory tracking | ✅ Schema Ready | `stock` and `unit_price` fields |
| Default dosage | ✅ Schema Ready | `default_dosage`, `default_frequency`, `default_instructions` |

### 6.8 Prescriptions (`/prescriptions`)

| Feature | Status | Details |
|---------|--------|---------|
| Create prescription | ✅ Implemented | Form at `/prescriptions/new` |
| View prescription | ✅ Implemented | Detail at `/prescriptions/[id]` |
| Print prescription | ✅ Implemented | Print view at `/prescriptions/[id]/print` |
| Prescription items | ✅ Implemented | Multiple medicines with dosage, frequency, duration, instructions |
| Link to appointment | ✅ Schema Ready | `appointment_id` FK |
| Prescription templates | 🔮 Planned | `prescription_templates` table exists but UI not built |

### 6.9 Results Gallery (`/results`)

| Feature | Status | Details |
|---------|--------|---------|
| Before/after gallery | ✅ Implemented | Grid view with photo comparisons |
| Satisfaction rating | ✅ Schema Ready | 1–5 scale on `patient_results` |
| Improvement % | ✅ Schema Ready | 0–100% field |
| Progress notes | ✅ Schema Ready | Text field for notes |

### 6.10 Settings (`/settings`)

| Feature | Status | Details |
|---------|--------|---------|
| **General tab** | ✅ Implemented | Doctor name, specialization, clinic name/address/phone |
| **Printing tab** | ✅ Implemented | Logo upload, brand color picker, header/footer text, show/hide logo toggle, live print preview |
| **Security tab** | ✅ Implemented | Password change form |
| Clinic logo upload | ✅ Implemented | Supabase Storage via server action |
| Live preview | ✅ Implemented | Real-time print layout preview as settings change |
| Zod validation | ✅ Implemented | All form fields validated |

---

## 7. UI/UX Design

### 7.1 Layout

- **Sidebar navigation** (desktop, hidden on mobile): Dashboard, Patients, Appointments, Treatments, Medicines, Gallery, Billing, Settings
- **Top header** bar
- **Main content area** with scrollable content

### 7.2 Design System

| Element | Value |
|---------|-------|
| **Primary colors** | Teal-to-blue gradient (`from-teal-400 to-blue-500`) |
| **Font** | Inter (Google Fonts) |
| **Dark mode** | Full support via `next-themes` (system/light/dark) |
| **Animations** | `tw-animate-css`, hover scale transitions on cards |
| **Icons** | Lucide React |
| **Component library** | 25 shadcn/ui components (dialog, table, form, tabs, calendar, etc.) |

### 7.3 Login Page

- Dark, premium design with radial gradient backgrounds
- Animated teal ambient glow
- Glassmorphism card (`backdrop-blur-xl`)
- Gradient CTA button

---

## 8. Data Flow

### 8.1 Authentication Flow

```mermaid
flowchart TD
    A["User visits any page"] --> B["Middleware runs<br/>(updateSession)"]
    B --> C{"Session valid?"}
    C -->|Yes| D["Render dashboard page"]
    C -->|No| E["Redirect to /login"]
    E --> F["Email + Password"]
    F --> G["Supabase signInWithPassword"]
    G -->|Success| H["Redirect to /dashboard"]
    G -->|Failure| I["Show error toast"]
```

### 8.2 Patient Data Flow

```mermaid
flowchart LR
    A["Patients Page<br/>(Server Component)"] --> B["createClient()"]
    B --> C["supabase.from('patients')<br/>.select('*')"]
    C --> D["PatientsTable<br/>(Client Component)"]
    D --> E["Row click → /patients/id"]
    E --> F["Patient Detail<br/>(Server Component)"]
    F --> G["Tabs: Appointments,<br/>Treatments, Prescriptions"]
```

---

## 9. Non-Functional Requirements

| Requirement | Specification |
|-------------|--------------|
| **Performance** | Vercel Speed Insights monitoring, parallel Supabase queries, Server Components |
| **Security** | RLS on all 14 tables, Supabase Auth, middleware-protected routes |
| **Scalability** | Multi-doctor ready via `doctor_id` FK on all entities |
| **Accessibility** | Radix UI primitives (ARIA-compliant), semantic HTML |
| **Responsive** | Mobile-responsive via Tailwind breakpoints (sidebar hidden on mobile) |
| **SEO** | `Metadata` export with title/description, semantic HTML |
| **Timezone** | IST (Asia/Kolkata) for date display |
| **Currency** | INR (₹) via `Intl.NumberFormat('en-IN')` |
| **Deployment** | Vercel with automatic CI/CD |
| **Database** | Supabase PostgreSQL 17 in `ap-south-1` (Mumbai) |

---

## 10. Current Status & Metrics

| Metric | Value |
|--------|-------|
| Version | 0.1.1 |
| Database tables | 14 |
| UI components | 25 (shadcn/ui) |
| Feature components | 21+ custom components |
| Pages/routes | 20+ |
| RLS coverage | 100% |
| Tables with data | 8 of 14 |

---

## 11. Future Roadmap

| Priority | Feature | Schema Ready? |
|----------|---------|---------------|
| 🔴 High | Mobile-responsive sidebar (sheet/drawer) | N/A |
| 🔴 High | Prescription templates UI | ✅ Yes |
| 🔴 High | Treatment catalog UI | ✅ Yes |
| 🟡 Medium | Patient export (CSV/PDF) | No |
| 🟡 Medium | Treatment medicines linkage UI | ✅ Yes |
| 🟡 Medium | Communication log UI (calls, WhatsApp) | ✅ Yes |
| 🟡 Medium | Before/after photo upload for results | ✅ Yes |
| 🟡 Medium | Multi-doctor role-based access (RBAC) | ✅ Yes |
| 🟢 Low | Appointment reminders (SMS/WhatsApp) | No |
| 🟢 Low | Multi-clinic/branch support | No |
| 🟢 Low | Payment gateway integration (Razorpay) | No |
| 🟢 Low | Reporting & analytics dashboard | No |
| 🟢 Low | Patient portal (self-booking) | No |

---

## 12. File Structure

```
src/
├── actions/                    # Server Actions
│   ├── appointments.ts         # CRUD for appointments
│   └── storage.ts              # Clinic logo upload
├── app/
│   ├── (dashboard)/            # Protected route group
│   │   ├── layout.tsx          # Sidebar + Header layout
│   │   ├── dashboard/          # KPI + charts
│   │   ├── patients/           # List, [id] detail, new
│   │   ├── appointments/       # Calendar + list views
│   │   ├── treatments/         # List, [id] detail, new
│   │   ├── medicines/          # Catalog, [id] edit, new
│   │   ├── prescriptions/      # [id] detail + print, new
│   │   ├── billing/            # Invoices, [id] detail, new
│   │   ├── results/            # Before/after gallery
│   │   └── settings/           # General, Printing, Security
│   ├── login/                  # Login page
│   ├── forgot-password/        # Password reset
│   ├── auth/                   # Auth callback handler
│   ├── setup/                  # Initial setup
│   └── layout.tsx              # Root layout (theme, toaster)
├── components/
│   ├── app/                    # Sidebar, Header
│   ├── appointments/           # Calendar, dialog, client
│   ├── billing/                # Revenue chart, invoices table
│   ├── dashboard/              # Charts, treatment statistics
│   ├── medicines/              # Medicines table
│   ├── patients/               # Form, table, detail tabs
│   ├── prescriptions/          # Prescription components
│   ├── settings/               # Print preview
│   ├── treatments/             # Treatments table
│   └── ui/                     # 25 shadcn/ui components
├── lib/
│   ├── supabase/               # Client, server, middleware configs
│   └── utils.ts                # cn() utility
└── types/
    └── index.ts                # TypeScript interfaces
```

---

**Built by [Akai-Abd](https://github.com/Akai-Abd) ❤️ using Next.js + Supabase**
