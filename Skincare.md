# 📋 Product Requirements Document (PRD)

## Skincare Clinic Management System

| Field               | Value                                                |
| ------------------- | ---------------------------------------------------- |
| **Product Name**    | SkinCare Clinic Pro                                  |
| **Version**         | 0.2.3                                                |
| **Repository**      | https://github.com/Akai-Abd/skincare-clinic-management |
| **Author**          | Akai-Abd                                             |
| **Last Updated**    | 2026-11-19                                           |
| **Status**          | Active — In Production                               |
| **License**         | MIT                                                  |
| **Deployment**      | Vercel (Edge + Serverless)                           |

---

## 1. Executive Summary

**SkinCare Clinic Pro** is a production-grade, full-stack web application purpose-built for dermatology and skincare clinics. It digitises and automates end-to-end clinic workflows — from patient registration and appointment scheduling through clinical treatments, prescription management, consent collection, billing, and analytics reporting.

The system is designed as a single-doctor / single-clinic SaaS-ready platform with a clear upgrade path to multi-doctor, multi-branch deployments.

---

## 2. Problem Statement

Skincare and dermatology clinics commonly rely on paper-based records, fragmented spreadsheets, or generic healthcare software that does not accommodate:

- Skin-type tracking and concern-based treatment catalogues
- Before/after photo galleries linked to specific treatments
- Dermatology-specific prescription templates with detailed dosage, frequency, timing, and special instructions
- Consent form workflows with digital signature capture
- Communication logs (call, WhatsApp, email, SMS) per patient

This system solves these gaps with a unified, modern, domain-specific platform.

---

## 3. Target Users

| Role          | Description                                                    |
| ------------- | -------------------------------------------------------------- |
| **Doctor**    | Primary user. Manages treatments, prescriptions, clinical notes, and settings. Currently the single authenticated user per instance. |
| **Reception** | (Planned) Books appointments, registers patients, handles billing. |
| **Admin**     | (Planned) Multi-staff management, financial oversight, system configuration. |

> **Current Scope:** The v0.1.x release is optimised for a solo-practitioner dermatologist managing their own clinic.

---

## 4. Tech Stack

| Layer                  | Technology                                                  |
| ---------------------- | ----------------------------------------------------------- |
| **Framework**          | Next.js 16.1.6 (App Router, Server Components, Server Actions) |
| **Language**           | TypeScript 5.x (strict)                                     |
| **Runtime**            | Node.js ≥ 24.15.0                                          |
| **Styling**            | Tailwind CSS 4.x + `tw-animate-css`                        |
| **Component Library**  | shadcn/ui (Radix UI primitives) v3.8.4                     |
| **Icons**              | Lucide React                                                |
| **Forms**              | React Hook Form 7.x + Zod 4.x validation                   |
| **Testing**            | Vitest 5.x (Automated unit test suite)                      |
| **Charts**             | Recharts 3.x                                                |
| **Calendar**           | react-big-calendar 1.x                                      |
| **Date Utilities**     | date-fns 4.x                                                |
| **Notifications**      | Sonner (toast system)                                       |
| **Theme**              | next-themes (light/dark mode)                               |
| **Backend / BaaS**     | Supabase (PostgreSQL + Auth + Storage + RLS)                |
| **Auth**               | Supabase Auth (email/password, JWT sessions)                |
| **File Storage**       | Supabase Storage (`treatment-photos`, `clinic-assets`)      |
| **Deployment**         | Vercel (serverless, edge functions, CI/CD)                  |
| **Performance**        | @vercel/speed-insights                                      |
| **Command Palette**    | cmdk 1.x                                                    |

---

## 5. Architecture

### 5.1 High-Level Architecture

```
┌─────────────────────────────────────────────────────┐
│                   Vercel Edge                        │
│  ┌───────────────────────────────────────────────┐  │
│  │        Next.js 16 App Router                   │  │
│  │  ┌──────────┐  ┌──────────┐  ┌─────────────┐ │  │
│  │  │  Server   │  │  Client   │  │   Server    │ │  │
│  │  │Components │  │Components │  │  Actions    │ │  │
│  │  └─────┬────┘  └─────┬────┘  └──────┬──────┘ │  │
│  │        │              │               │        │  │
│  │        └──────────────┼───────────────┘        │  │
│  │                       │                        │  │
│  │              ┌────────▼────────┐               │  │
│  │              │   Supabase SSR  │               │  │
│  │              │  Client Layer   │               │  │
│  │              └────────┬────────┘               │  │
│  └───────────────────────┼───────────────────────┘  │
└──────────────────────────┼──────────────────────────┘
                           │ HTTPS
              ┌────────────▼────────────┐
              │    Supabase Cloud       │
              │  ┌──────────────────┐   │
              │  │   PostgreSQL DB  │   │
              │  │   (+ RLS)        │   │
              │  ├──────────────────┤   │
              │  │   Auth Service   │   │
              │  ├──────────────────┤   │
              │  │   Storage (S3)   │   │
              │  └──────────────────┘   │
              └─────────────────────────┘
```

### 5.2 Authentication Flow

```
User → /login → Supabase Auth (signInWithPassword)
                     │
                     ├─ Success → Session cookie (SSR) → /dashboard
                     └─ Failure → Error toast

Password Reset Flow:
/forgot-password → reset link email → /auth/callback → /update-password → Supabase Auth (updateUser)

Auth Code Error Handling:
Callback failure / expired code → /auth/auth-code-error (user guidance + retry)

Middleware (middleware.ts):
  - Runs on every request (except static assets)
  - Calls updateSession() to refresh/validate JWT
  - Dashboard layout enforces auth → redirects to /login if no user
```

### 5.3 Route Structure

```
/                           → Redirect to /login
/login                      → Email/password authentication
/forgot-password            → Password reset request via email
/update-password            → Set new password after reset verification
/setup                      → Initial account + doctor profile creation
/auth/callback              → Supabase OAuth/recovery callback route handler
/auth/auth-code-error       → Dedicated auth failure / expired link fallback

/(dashboard)/               → Protected layout (Sidebar + Header)
  ├── dashboard             → KPI cards, sparklines, charts, analytics
  ├── patients              → Patient list (table view)
  │   ├── new               → Create patient form
  │   └── [id]              → Patient detail (profile, tabs)
  │       └── edit          → Edit patient form
  ├── appointments          → Calendar view (react-big-calendar)
  │   └── new               → Book new appointment (dialog)
  ├── treatments            → Treatments table
  │   ├── new               → Create treatment form
  │   └── [id]              → Treatment detail + medicine list
  ├── medicines             → Medicine inventory table
  │   ├── new               → Add medicine form
  │   └── [id]/edit         → Edit medicine form
  ├── prescriptions         → (Route group)
  │   ├── new               → Create prescription form
  │   └── [id]              → Prescription detail view
  │       └── print         → Standalone printable prescription
  ├── prescription-templates → Template list table
  │   ├── new               → Create template
  │   └── [id]              → Edit template
  ├── treatment-catalog     → Catalog items table
  │   ├── new               → Add catalog item
  │   └── [id]              → Edit catalog item
  ├── billing               → Invoices table + revenue chart
  │   ├── new               → Create invoice form
  │   └── [id]              → Invoice detail view
  │       └── print         → Standalone printable invoice
  ├── consent-forms         → Consent forms table
  │   ├── new               → Create consent form
  │   └── [id]              → View / sign consent form
  ├── results               → Before/after photo gallery
  └── settings              → Profile, branding, printing, security
```

---

## 6. Feature Modules

### 6.1 Dashboard & Analytics

**Route:** `/dashboard`

| Feature                          | Status        |
| -------------------------------- | ------------- |
| Welcome banner (dynamic greeting, date, stats) | ✅ Implemented |
| Quick action buttons (New Patient, Book Appointment, etc.) | ✅ Implemented |
| 4 KPI cards with 7-week sparkline trends | ✅ Implemented |
| Revenue area chart (dynamic SSR/lazy) | ✅ Implemented |
| Top treatments chart (dynamic SSR/lazy) | ✅ Implemented |
| Modular charts (Patient Growth, Treatment Breakdown, Heatmap) | ✅ Implemented |
| Upcoming appointments live feed  | ✅ Implemented |
| Recent treatments live feed      | ✅ Implemented |
| Month-over-month trend % calc    | ✅ Implemented |
| Streamlined dashboard UI & performance optimization | ✅ Implemented |
| Revenue KPI card INR icon (IndianRupee) | ✅ Implemented (v0.2.3) |

**KPI Cards:**
- Total Patients (with MoM trend)
- Today's Appointments (with MoM trend)
- Total Treatments (with MoM trend)
- Total Revenue in INR (with MoM trend)

Each KPI card includes a 7-week sparkline (weekly aggregation) and gradient styling with glow effects.

---

### 6.2 Patient Management

**Route:** `/patients`, `/patients/new`, `/patients/[id]`, `/patients/[id]/edit`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Patient list with search & filters   | ✅ Implemented |
| Create / Edit patient form           | ✅ Implemented |
| Patient detail profile page          | ✅ Implemented |
| Profile photo (URL-based)            | ✅ Implemented |
| Auto-generated patient codes         | ✅ Implemented |
| Tabbed detail view (appointments, treatments, prescriptions, consent forms, communication logs) | ✅ Implemented |
| Quick action buttons on profile      | ✅ Implemented |
| CSV data export (patients list)      | ✅ Implemented (v0.2.2) |
| Server-side pagination (searchParams & range queries) | ✅ Implemented (v0.2.3) |
| Server Actions for mutations (create/update/delete)   | ✅ Implemented (v0.2.3) |

**Patient Data Model:**

```typescript
interface Patient {
    id: string                  // UUID
    created_at?: string
    updated_at?: string
    full_name: string
    patient_code: string        // Auto-generated (e.g., "PT-001")
    age?: number | string
    date_of_birth?: string
    gender?: string
    phone?: string
    email?: string
    address?: string
    address_street?: string
    address_city?: string
    profile_photo_url?: string
    status?: string             // 'Active', etc.
    skin_type?: string          // Domain-specific field
    medical_history?: string
    allergies?: string[] | string
}
```

**Patient Detail Sub-Tabs:**
- **Appointments List** — History of all appointments for this patient
- **Treatments List** — All treatments performed
- **Prescriptions List** — All issued prescriptions
- **Consent Forms** — All consent forms (pending/signed/declined)
- **Communication Logs** — Call, WhatsApp, email, SMS records

---

### 6.3 Appointment Scheduling

**Route:** `/appointments`, `/appointments/new`

| Feature                                | Status        |
| -------------------------------------- | ------------- |
| Interactive calendar view (react-big-calendar) | ✅ Implemented |
| Create appointment dialog              | ✅ Implemented |
| Edit / Update appointment              | ✅ Implemented |
| Delete appointment                     | ✅ Implemented |
| Patient search & selection (combobox)  | ✅ Implemented |
| Status management (scheduled, completed, cancelled, no-show) | ✅ Implemented |
| Duration tracking                      | ✅ Implemented |
| Appointment type categorisation        | ✅ Implemented |
| Date & time picking                    | ✅ Implemented |
| Notes per appointment                  | ✅ Implemented |
| 1-Click WhatsApp appointment reminders | ✅ Implemented (v0.2.3) |
| Date-bounded query optimization (1 mo) | ✅ Implemented (v0.2.3) |

**Appointment Data Model:**

```typescript
interface Appointment {
    id: string
    created_at?: string
    updated_at?: string
    appointment_date: string    // YYYY-MM-DD
    appointment_time: string    // HH:MM
    type?: string
    status: string              // 'scheduled' | 'completed' | 'cancelled' | 'no-show'
    patient_id: string          // FK → patients
    duration?: number           // minutes
    notes?: string
    doctor_id?: string          // FK → doctors
    patients?: Patient          // Joined relation
}
```

---

### 6.4 Treatment Management

**Route:** `/treatments`, `/treatments/new`, `/treatments/[id]`

| Feature                                 | Status        |
| --------------------------------------- | ------------- |
| Treatments list (table with filters)    | ✅ Implemented |
| Create / Edit treatment                 | ✅ Implemented |
| Treatment detail with medicine list     | ✅ Implemented |
| Link medicines to a treatment           | ✅ Implemented |
| Before/after photo upload & management  | ✅ Implemented |
| Skin concern tracking                   | ✅ Implemented |
| Cost per treatment                      | ✅ Implemented |
| Status tracking (Completed, Scheduled)  | ✅ Implemented |
| Multi-session course tracking (N of M)  | ✅ Implemented (v0.2.2) |
| CSV data export (treatments list)       | ✅ Implemented (v0.2.2) |

**Treatment Data Model:**

```typescript
interface Treatment {
    id: string
    treatment_date: string
    treatment_name: string
    skin_concern?: string
    status: string              // 'Completed' | 'Scheduled'
    patient_id: string
    notes?: string
    cost?: number
    session_number?: number     // e.g. Session 2 of 5 (default: 1)
    total_sessions?: number     // Total planned course sessions (default: 1)
    before_photos?: string[]    // Supabase Storage URLs
    after_photos?: string[]     // Supabase Storage URLs
    patients?: Patient
}
```

**Treatment Medicines (Sub-module):**

Each treatment can have multiple medicines linked to it with granular dosage details:

```typescript
interface TreatmentMedicine {
    id: string
    treatment_id?: string
    patient_id?: string
    medicine_name: string
    medicine_type?: string      // tablet, cream, injection, etc.
    dosage?: string
    frequency?: string          // once daily, twice daily, etc.
    duration?: string           // 7 days, 2 weeks, etc.
    timing?: string[]           // ['morning', 'night']
    special_instructions?: string
    quantity?: string
    created_at?: string
}
```

---

### 6.5 Treatment Catalog

**Route:** `/treatment-catalog`, `/treatment-catalog/new`, `/treatment-catalog/[id]`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Pre-defined treatment catalog        | ✅ Implemented |
| CRUD for catalog items               | ✅ Implemented |
| Default cost per treatment type      | ✅ Implemented |
| Duration estimation (minutes)        | ✅ Implemented |
| Category classification              | ✅ Implemented |

**Treatment Catalog Data Model:**

```typescript
interface TreatmentCatalogItem {
    id: string
    doctor_id?: string
    name?: string
    description?: string
    default_cost?: number
    duration_minutes?: number
    category?: string
    created_at?: string
}
```

---

### 6.6 Medicine Inventory

**Route:** `/medicines`, `/medicines/new`, `/medicines/[id]`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Medicine list table                  | ✅ Implemented |
| Create / Edit medicines              | ✅ Implemented |
| Category classification              | ✅ Implemented |
| Stock tracking                       | ✅ Implemented |
| Low-stock alerts (min_stock_alert)   | ✅ Implemented (v0.2.2) |
| Low-stock badges & notification bell | ✅ Implemented (v0.2.2) |
| Unit price                           | ✅ Implemented |
| CSV data export (medicines list)     | ✅ Implemented (v0.2.2) |

**Medicine Data Model:**

```typescript
interface Medicine {
    id: string
    name: string
    description?: string
    category?: string
    stock?: number
    min_stock_alert?: number    // Minimum threshold before triggering alert (default: 5)
    unit_price?: number
    created_at?: string
}
```

---

### 6.7 Prescription Management

**Route:** `/prescriptions/new`, `/prescriptions/[id]`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Create prescription with medicine details | ✅ Implemented |
| Link to patient and appointment      | ✅ Implemented |
| Printable prescription template      | ✅ Implemented |
| Doctor branding on print layout      | ✅ Implemented |

**Prescription Data Model:**

```typescript
interface Prescription {
    id: string
    created_at: string
    appointment_id?: string
    patient_id: string          // FK → patients
    doctor_id: string           // FK → doctors
    notes?: string
    medicines?: Medicine[] | Json
}
```

---

### 6.8 Prescription Templates

**Route:** `/prescription-templates`, `/prescription-templates/new`, `/prescription-templates/[id]`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Reusable prescription templates      | ✅ Implemented |
| Grouped by skin concern              | ✅ Implemented |
| CRUD operations                      | ✅ Implemented |
| JSONB medicine list storage          | ✅ Implemented |

**Prescription Template Data Model:**

```typescript
interface PrescriptionTemplate {
    id: string
    doctor_id?: string
    template_name?: string
    skin_concern?: string
    medicines?: Json            // JSONB array of medicine items
    created_at?: string
}
```

---

### 6.9 Billing & Invoicing

**Route:** `/billing`, `/billing/new`, `/billing/[id]`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Invoice list with search & filters   | ✅ Implemented |
| Create invoice with line items       | ✅ Implemented |
| Invoice detail page                  | ✅ Implemented |
| Printable invoice template           | ✅ Implemented |
| Revenue chart on billing page        | ✅ Implemented |
| Payment status tracking (paid, pending, cancelled) | ✅ Implemented |
| Payment method recording             | ✅ Implemented |
| INR currency formatting              | ✅ Implemented |
| CSV data export (invoices list)      | ✅ Implemented (v0.2.2) |

**Invoice Data Model:**

```typescript
interface Invoice {
    id: string
    created_at: string
    invoice_number: string
    patient_id: string
    total: number
    status: string              // 'paid' | 'pending' | 'cancelled'
    payment_status?: string
    payment_method?: string
    items?: InvoiceItem[] | Json
    patient?: Patient
}

interface InvoiceItem {
    id: string
    invoice_id: string
    description: string
    quantity: number
    unit_price: number
    total: number
}
```

---

### 6.10 Consent Form Management

**Route:** `/consent-forms`, `/consent-forms/new`, `/consent-forms/[id]`

| Feature                                  | Status        |
| ---------------------------------------- | ------------- |
| Consent form listing with filters        | ✅ Implemented |
| Create consent form (general, treatment, photography, anesthesia) | ✅ Implemented |
| Digital signature capture (canvas-based) | ✅ Implemented |
| Signature pad component                  | ✅ Implemented |
| Sign / decline / expire workflow         | ✅ Implemented |
| Link to patient and treatment            | ✅ Implemented |
| Consent form viewer (detail page)        | ✅ Implemented |
| Status management (pending, signed, declined, expired) | ✅ Implemented |
| Delete consent form                      | ✅ Implemented |
| Row Level Security (RLS) on database     | ✅ Implemented |

**Consent Form Data Model:**

```typescript
interface ConsentForm {
    id: string
    doctor_id?: string
    patient_id?: string
    treatment_id?: string
    form_type: string           // 'general' | 'treatment' | 'photography' | 'anesthesia'
    title: string
    content?: string            // Rich text / markdown body
    status: string              // 'pending' | 'signed' | 'declined' | 'expired'
    signed_at?: string
    signature_data?: string     // Base64 canvas signature
    signed_by_name?: string
    expires_at?: string
    created_at?: string
    patients?: Patient
    treatments?: Treatment
}
```

**Database Migration (SQL):**

```sql
CREATE TABLE consent_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id),
    patient_id UUID REFERENCES patients(id),
    treatment_id UUID REFERENCES treatments(id),
    form_type TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT,
    status TEXT DEFAULT 'pending',
    signed_at TIMESTAMPTZ,
    signature_data TEXT,
    signed_by_name TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE consent_forms ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Doctors manage own consent forms"
    ON consent_forms FOR ALL USING (doctor_id = auth.uid());
```

---

### 6.11 Gallery & Results (Before/After Photos)

**Route:** `/results`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Gallery grid of treatment photos     | ✅ Implemented |
| Before/after comparison cards        | ✅ Implemented |
| Photo upload to Supabase Storage     | ✅ Implemented |
| Photo deletion from Storage + DB     | ✅ Implemented |
| Linked to treatment and patient      | ✅ Implemented |

Photos are stored in the `treatment-photos` Supabase Storage bucket and referenced as URL arrays (`before_photos`, `after_photos`) in the `treatments` table.

---

### 6.12 Communication Logs

**Route:** Within `/patients/[id]` (tab view)

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Log communication per patient        | ✅ Implemented |
| Type: call, WhatsApp, email, SMS     | ✅ Implemented |
| Timestamped entries                  | ✅ Implemented |
| Delete log entries                   | ✅ Implemented |
| Auto-associate with doctor (auth)    | ✅ Implemented |

**Communication Log Data Model:**

```typescript
interface CommunicationLog {
    id: string
    patient_id?: string
    doctor_id?: string
    type?: string               // 'call' | 'whatsapp' | 'email' | 'sms'
    note?: string
    log_date?: string
    created_at?: string
    patients?: Patient
}
```

---

### 6.13 Settings & Configuration

**Route:** `/settings`

| Feature                              | Status        |
| ------------------------------------ | ------------- |
| Doctor profile management            | ✅ Implemented |
| Clinic branding (name, address, logo) | ✅ Implemented |
| Logo upload to Supabase Storage      | ✅ Implemented |
| Print settings (header, footer, colour, logo toggle) | ✅ Implemented |
| Live print preview                   | ✅ Implemented |
| Password change (Security tab)       | ✅ Implemented |
| Tabbed UI (General & Clinic, Printing & Branding, Security) | ✅ Implemented |
| Zod schema validation                | ✅ Implemented |

**Doctor Data Model:**

```typescript
interface Doctor {
    id: string                  // Auth user UUID
    full_name: string
    specialization: string
    clinic_name: string
    clinic_address: string
    phone?: string
    email?: string
    clinic_logo_url?: string
    print_settings?: {
        headerText?: string
        footerText?: string
        showLogo?: boolean
        primaryColor?: string
    }
}
```

---

### 6.14 Notifications

| Feature                                  | Status        |
| ---------------------------------------- | ------------- |
| Bell icon notification dropdown (Header) | ✅ Implemented |
| Auto-fetch on open                       | ✅ Implemented |
| Today's & tomorrow's appointments        | ✅ Implemented |
| Treatment reminders                      | ✅ Implemented |
| Read/unread state (client-side)          | ✅ Implemented |
| Mark all as read                         | ✅ Implemented |
| Click-through links to detail pages      | ✅ Implemented |

---

### 6.15 Authentication & Security

| Feature                                    | Status        |
| ------------------------------------------ | ------------- |
| Email/password login                       | ✅ Implemented |
| Forgot password (email reset link)         | ✅ Implemented |
| Password update page (`/update-password`)   | ✅ Implemented |
| Auth callback handler                      | ✅ Implemented |
| Auth error page (`/auth/auth-code-error`)  | ✅ Implemented |
| Session management via Supabase SSR        | ✅ Implemented |
| Middleware-based session refresh            | ✅ Implemented |
| Protected dashboard routes (server-side redirect) | ✅ Implemented |
| Password change in settings                | ✅ Implemented |
| Initial account setup page (`/setup`)      | ✅ Implemented |
| Sanitized credentials (no default passwords) | ✅ Implemented |
| Supabase RLS policies per table            | ✅ Implemented |

---

## 7. UI / UX Specification

### 7.1 Design System

- **Theme:** Dark-first design with next-themes (light/dark toggle via `ModeToggle`)
- **Typography:** Geist font family (Vercel's typeface) via `next/font`
- **Component Library:** shadcn/ui (25 components — see listing below)
- **Color Palette:** Teal/blue gradient accents, ambient glow effects, glassmorphism
- **Animations:** `tw-animate-css`, CSS transitions, pulse/glow effects

### 7.2 shadcn/ui Components Used (25)

| Component      | Usage                                    |
| -------------- | ---------------------------------------- |
| AlertDialog    | Confirm destructive actions              |
| Avatar         | Patient & doctor profile images          |
| Badge          | Status indicators                        |
| Button         | All interactive actions                  |
| Calendar       | Date picking (react-day-picker)          |
| Card           | Content containers, KPI cards            |
| Checkbox       | Form multi-select options                |
| Command        | Patient search combobox (cmdk)           |
| Dialog         | Modal forms (appointments, etc.)         |
| DropdownMenu   | Context menus, row actions               |
| Form           | React Hook Form integration              |
| Input          | Text inputs                              |
| Label          | Form labels                              |
| LoadingSpinner | Async state indicators                   |
| ModeToggle     | Dark/light theme switcher                |
| Popover        | Dropdown containers                      |
| RadioGroup     | Single-select options                    |
| Select         | Dropdowns                                |
| Separator      | Visual dividers                          |
| Sheet          | Mobile sidebar drawer                    |
| Sonner         | Toast notifications                      |
| Switch         | Boolean toggles (print settings)         |
| Table          | Data tables                              |
| Tabs           | Tabbed content (patient detail, settings)|
| Textarea       | Multi-line text input                    |

### 7.3 Layout Structure

```
┌──────────────────────────────────────────────────────────┐
│ Sidebar (hidden on mobile)  │  Header (breadcrumb, bell, │
│ ┌─────────────────────────┐ │  theme toggle, mobile menu) │
│ │ Logo: SkinCare Clinic   │ ├─────────────────────────────┤
│ │ Pro                     │ │                             │
│ ├─────────────────────────┤ │      Main Content Area      │
│ │ Core:                   │ │      (scrollable)           │
│ │  · Dashboard            │ │                             │
│ │  · Patients             │ │                             │
│ │  · Appointments         │ │                             │
│ ├─────────────────────────┤ │                             │
│ │ Clinical:               │ │                             │
│ │  · Treatments           │ │                             │
│ │  · Medicines            │ │                             │
│ │  · Treatment Catalog    │ │                             │
│ │  · Rx Templates         │ │                             │
│ │  · Gallery              │ │                             │
│ ├─────────────────────────┤ │                             │
│ │ Admin:                  │ │                             │
│ │  · Billing              │ │                             │
│ │  · Consents             │ │                             │
│ │  · Settings             │ │                             │
│ ├─────────────────────────┤ │                             │
│ │ Profile + Logout        │ │                             │
│ └─────────────────────────┘ │                             │
└──────────────────────────────────────────────────────────┘
```

### 7.4 Responsive Design

- **Desktop:** Full sidebar (w-64) + main content
- **Tablet/Mobile:** Sidebar hidden, accessible via hamburger menu (`MobileSidebar` sheet component)
- All data tables, forms, and charts are responsive grid-based (`md:grid-cols-2`, `lg:grid-cols-4`)

---

## 8. Database Schema

### 8.1 Entity Relationship Diagram

```mermaid
erDiagram
    DOCTORS ||--o{ PATIENTS : manages
    DOCTORS ||--o{ APPOINTMENTS : schedules
    DOCTORS ||--o{ TREATMENTS : performs
    DOCTORS ||--o{ PRESCRIPTIONS : writes
    DOCTORS ||--o{ PRESCRIPTION_TEMPLATES : creates
    DOCTORS ||--o{ TREATMENT_CATALOG : defines
    DOCTORS ||--o{ CONSENT_FORMS : issues
    DOCTORS ||--o{ COMMUNICATION_LOGS : logs
    DOCTORS ||--o{ INVOICES : generates

    PATIENTS ||--o{ APPOINTMENTS : books
    PATIENTS ||--o{ TREATMENTS : receives
    PATIENTS ||--o{ PRESCRIPTIONS : has
    PATIENTS ||--o{ INVOICES : billed
    PATIENTS ||--o{ CONSENT_FORMS : signs
    PATIENTS ||--o{ COMMUNICATION_LOGS : contacted

    TREATMENTS ||--o{ TREATMENT_MEDICINES : includes
    TREATMENTS ||--o{ CONSENT_FORMS : requires

    APPOINTMENTS ||--o{ PRESCRIPTIONS : may_generate

    DOCTORS {
        uuid id PK
        text full_name
        text specialization
        text clinic_name
        text clinic_address
        text phone
        text email
        text clinic_logo_url
        jsonb print_settings
    }

    PATIENTS {
        uuid id PK
        text full_name
        text patient_code
        integer age
        date date_of_birth
        text gender
        text phone
        text email
        text address
        text address_street
        text address_city
        text profile_photo_url
        text status
        text skin_type
        text medical_history
        text allergies
        timestamptz created_at
        timestamptz updated_at
    }

    APPOINTMENTS {
        uuid id PK
        uuid patient_id FK
        uuid doctor_id FK
        date appointment_date
        time appointment_time
        integer duration
        text type
        text status
        text notes
        timestamptz created_at
        timestamptz updated_at
    }

    TREATMENTS {
        uuid id PK
        uuid patient_id FK
        date treatment_date
        text treatment_name
        text skin_concern
        text status
        text notes
        numeric cost
        integer session_number
        integer total_sessions
        text[] before_photos
        text[] after_photos
    }

    TREATMENT_MEDICINES {
        uuid id PK
        uuid treatment_id FK
        uuid patient_id FK
        text medicine_name
        text medicine_type
        text dosage
        text frequency
        text duration
        text[] timing
        text special_instructions
        text quantity
        timestamptz created_at
    }

    TREATMENT_CATALOG {
        uuid id PK
        uuid doctor_id FK
        text name
        text description
        numeric default_cost
        integer duration_minutes
        text category
        timestamptz created_at
    }

    MEDICINES {
        uuid id PK
        text name
        text description
        text category
        integer stock
        integer min_stock_alert
        numeric unit_price
        timestamptz created_at
    }

    PRESCRIPTIONS {
        uuid id PK
        uuid patient_id FK
        uuid doctor_id FK
        uuid appointment_id FK
        text notes
        jsonb medicines
        timestamptz created_at
    }

    PRESCRIPTION_TEMPLATES {
        uuid id PK
        uuid doctor_id FK
        text template_name
        text skin_concern
        jsonb medicines
        timestamptz created_at
    }

    INVOICES {
        uuid id PK
        uuid patient_id FK
        text invoice_number
        numeric total
        text status
        text payment_status
        text payment_method
        jsonb items
        date invoice_date
        timestamptz created_at
    }

    CONSENT_FORMS {
        uuid id PK
        uuid doctor_id FK
        uuid patient_id FK
        uuid treatment_id FK
        text form_type
        text title
        text content
        text status
        timestamptz signed_at
        text signature_data
        text signed_by_name
        timestamptz expires_at
        timestamptz created_at
    }

    COMMUNICATION_LOGS {
        uuid id PK
        uuid patient_id FK
        uuid doctor_id FK
        text type
        text note
        timestamptz log_date
        timestamptz created_at
    }
```

### 8.2 Supabase Tables (12)

1. `doctors`
2. `patients`
3. `appointments`
4. `treatments`
5. `treatment_medicines`
6. `treatment_catalog`
7. `medicines`
8. `prescriptions`
9. `prescription_templates`
10. `invoices`
11. `consent_forms`
12. `communication_logs`

### 8.3 Supabase Storage Buckets (2)

1. **`treatment-photos`** — Before/after treatment images
2. **`clinic-assets`** — Clinic logos and branding assets

### 8.4 Supabase Migrations (3)

1. **`20260101_initial_schema.sql`** — Comprehensive baseline migration creating 11 core tables (`doctors`, `patients`, `appointments`, `treatments`, `treatment_medicines`, `treatment_catalog`, `medicines`, `prescriptions`, `prescription_templates`, `invoices`, `communication_logs`), indexes, foreign key relationships with cascading deletes, and Row Level Security (RLS) policies.
2. **`20260507_consent_forms.sql`** — Migration creating the `consent_forms` table, check constraints on form types and statuses, foreign keys, and RLS policies for doctor-scoped consent management.
3. **`20261118_low_stock_and_sessions.sql`** — Migration adding `min_stock_alert` (INTEGER DEFAULT 5) to `medicines`, and `session_number` (INTEGER DEFAULT 1) and `total_sessions` (INTEGER DEFAULT 1) to `treatments` for dermatology course tracking.

---

## 9. Server Actions (API Layer)

All data mutations use Next.js Server Actions (`'use server'` directive) with `revalidatePath` for cache invalidation.

| Action File                    | Functions                                                    |
| ------------------------------ | ------------------------------------------------------------ |
| `appointments.ts`              | `getAppointments`, `createAppointment`, `updateAppointment`, `deleteAppointment` |
| `consent-forms.ts`             | `getConsentForms`, `getConsentForm`, `createConsentForm`, `signConsentForm`, `updateConsentFormStatus`, `deleteConsentForm` |
| `communication-logs.ts`        | `getLogsForPatient`, `createLog`, `deleteLog`                |
| `prescription-templates.ts`    | `getTemplates`, `createTemplate`, `updateTemplate`, `deleteTemplate` |
| `treatment-catalog.ts`         | `getCatalogItems`, `createCatalogItem`, `updateCatalogItem`, `deleteCatalogItem` |
| `treatment-medicines.ts`       | `getMedicinesForTreatment`, `addMedicineToTreatment`, `removeMedicineFromTreatment` |
| `storage.ts`                   | `uploadClinicLogo`                                           |
| `results/actions.ts`           | `deleteTreatmentPhoto`                                       |

---

## 10. Environment Configuration

| Variable                          | Purpose                   | Exposure |
| --------------------------------- | ------------------------- | -------- |
| `NEXT_PUBLIC_SUPABASE_URL`        | Supabase project URL      | Client   |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`   | Supabase anonymous API key| Client   |

Both are required at build and runtime. The `.env.local` file is git-ignored.

---

## 11. Project Structure

```
skincare-clinic-management/
├── .env.local                      # Environment variables
├── .nvmrc                          # Node version pinning
├── middleware.ts                    # Auth session middleware
├── next.config.ts                  # Next.js configuration
├── package.json                    # Dependencies & scripts
├── components.json                 # shadcn/ui configuration
├── postcss.config.mjs              # PostCSS (Tailwind)
├── eslint.config.mjs               # ESLint configuration
├── tsconfig.json                   # TypeScript configuration
├── public/                         # Static assets (logo, favicon)
├── supabase/
│   └── migrations/                 # SQL migration files
│       ├── 20260101_initial_schema.sql # Core baseline schema (11 tables + RLS)
│       ├── 20260507_consent_forms.sql   # Consent forms schema + RLS
│       └── 20261118_low_stock_and_sessions.sql # Low-stock alerts & multi-session tracking
└── src/
    ├── actions/                    # Next.js Server Actions
    │   ├── appointments.ts
    │   ├── communication-logs.ts
    │   ├── consent-forms.ts
    │   ├── prescription-templates.ts
    │   ├── storage.ts
    │   ├── treatment-catalog.ts
    │   └── treatment-medicines.ts
    ├── app/
    │   ├── globals.css             # Global styles + Tailwind
    │   ├── layout.tsx              # Root layout (fonts, providers)
    │   ├── loading.tsx             # Root loading skeleton
    │   ├── page.tsx                # Root redirect
    │   ├── login/page.tsx          # Login page
    │   ├── forgot-password/page.tsx # Password recovery request
    │   ├── update-password/page.tsx # Password update form
    │   ├── setup/page.tsx          # Initial setup wizard
    │   ├── auth/callback/route.ts  # Auth callback handler
    │   ├── auth/auth-code-error/page.tsx # Auth error fallback
    │   └── (dashboard)/            # Protected route group
    │       ├── layout.tsx          # Sidebar + Header shell
    │       ├── loading.tsx         # Dashboard loading state
    │       ├── dashboard/page.tsx
    │       ├── patients/
    │       ├── appointments/
    │       ├── treatments/
    │       ├── medicines/
    │       ├── prescriptions/
    │       ├── prescription-templates/
    │       ├── treatment-catalog/
    │       ├── billing/
    │       ├── consent-forms/
    │       ├── results/
    │       └── settings/
    ├── components/
    │   ├── app/                    # Shell components
    │   │   ├── Header.tsx
    │   │   ├── Sidebar.tsx
    │   │   ├── MobileSidebar.tsx
    │   │   ├── NotificationDropdown.tsx
    │   │   └── GalleryCard.tsx
    │   ├── dashboard/              # Dashboard widgets (9)
    │   ├── patients/               # Patient components (8)
    │   ├── appointments/           # Calendar + dialogs (3)
    │   ├── treatments/             # Treatment components (2)
    │   ├── medicines/              # Medicine components (2)
    │   ├── prescriptions/          # Prescription components (2)
    │   ├── prescription-templates/ # Template table (1)
    │   ├── treatment-catalog/      # Catalog table (1)
    │   ├── billing/                # Billing components (4)
    │   ├── consent-forms/          # Consent components (3)
    │   ├── settings/               # Settings components (1)
    │   ├── ui/                     # shadcn/ui primitives (25)
    │   └── theme-provider.tsx      # next-themes provider
    ├── lib/
    │   ├── export-csv.ts           # Browser CSV export utility
    │   ├── utils.ts                # cn() utility (clsx + tailwind-merge)
    │   └── supabase/
    │       ├── client.ts           # Browser Supabase client
    │       ├── server.ts           # Server Supabase client with React cache() memoization
    │       └── middleware.ts       # Session refresh logic
    └── types/
        └── index.ts                # All TypeScript interfaces (185 lines)
```

---

## 12. Non-Functional Requirements

| Requirement          | Implementation                                              |
| -------------------- | ----------------------------------------------------------- |
| **Performance**      | Server Components for data fetching, React `cache()` auth session memoization, `Promise.all` for parallel queries, Vercel Edge, `@vercel/speed-insights` |
| **Security**         | Supabase RLS, server-side auth enforcement, middleware session validation, env vars via `.env.local` (git-ignored) |
| **Accessibility**    | Radix UI primitives (ARIA-compliant), semantic HTML, keyboard navigation |
| **Responsiveness**   | Mobile-first responsive grid, collapsible sidebar, mobile drawer |
| **Theming**          | Dark/light mode via `next-themes`, CSS custom properties    |
| **SEO**              | Server-rendered pages, semantic HTML, meta tags              |
| **Timezone**         | IST (Asia/Kolkata) for date formatting                      |
| **Currency**         | INR (Indian Rupee) with compact Intl formatting             |
| **Print Support**    | Dedicated print templates for invoices and prescriptions     |
| **Font Optimization**| `next/font` with Geist typeface (zero layout shift)         |

---

## 13. Deployment

| Aspect            | Detail                                               |
| ----------------- | ---------------------------------------------------- |
| **Platform**      | Vercel                                               |
| **Build Command** | `next build`                                         |
| **Dev Server**    | `next dev` (port 3000)                               |
| **Node Version**  | ≥ 24.15.0 (pinned via `.nvmrc`)                     |
| **CI/CD**         | Automatic via Vercel Git integration                 |
| **Environment**   | Variables configured in Vercel Dashboard             |

**Scripts:**

```bash
npm run dev        # Start development server
npm run build      # Production build
npm run start      # Start production server
npm run lint       # Run ESLint
npm test           # Run Vitest unit tests
```

---

## 14. Roadmap (Planned Features)

| Priority | Feature                                         | Status      |
| -------- | ----------------------------------------------- | ----------- |
| P1       | Multi-doctor support (RBAC)                     | 🔄 In Progress (RLS isolation v0.2.3) |
| P1       | Staff / receptionist role                        | 🔲 Planned  |
| P2       | SMS / WhatsApp appointment reminders             | ✅ Implemented (WhatsApp 1-Click v0.2.3) |
| P2       | Patient self-service portal                      | 🔲 Planned  |
| P2       | Stripe / Razorpay payment integration            | 🔲 Planned  |
| P3       | Multi-branch clinic support                      | 🔲 Planned  |
| P3       | Inventory alerts (low stock)                     | ✅ Implemented (v0.2.2) |
| P3       | Export reports (CSV, PDF)                        | ✅ Implemented (CSV v0.2.2, PDF planned) |
| P3       | Audit trail / activity log                       | 🔲 Planned  |
| P4       | AI-powered skin analysis integration             | 🔲 Planned  |
| P4       | Telemedicine / video consultation                | 🔲 Planned  |
| P4       | Multi-language (i18n)                            | 🔲 Planned  |

---

## 15. Glossary

| Term                  | Definition                                                 |
| --------------------- | ---------------------------------------------------------- |
| **RLS**               | Row Level Security — Supabase/PostgreSQL feature to restrict row access per authenticated user |
| **Server Action**     | Next.js feature for server-side mutations invoked from client components |
| **Server Component**  | React component that renders on the server (default in App Router) |
| **shadcn/ui**         | Copy-paste component library built on Radix UI primitives  |
| **Sparkline**         | Inline mini-chart showing trend data                       |
| **Treatment Catalog** | Pre-defined list of available treatments with default pricing |
| **Rx Template**       | Reusable prescription template grouped by skin concern     |

---

> **Built by Akai-Abd ❤️ using Next.js + Supabase**
