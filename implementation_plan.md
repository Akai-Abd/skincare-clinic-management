# Implementation Plan — Analytics Dashboard & Consent Forms

## Feature 9: Advanced Dashboard Analytics

Redesign the dashboard from a basic 4-card + 1 chart layout into a **data-rich analytics command center**.

![Analytics Dashboard Design](/home/akai/.gemini/antigravity/brain/cfccb783-b454-44a1-b535-03a161e958b8/analytics_dashboard_mockup_1778092188923.png)

### UI/UX Design

#### Row 1 — KPI Cards (keep existing 4, enhance)
- Add **sparkline** mini-chart (7-day trend) inside each stat card using Recharts `<AreaChart>` 
- Add **percentage change** badge (e.g. ↑12% vs last month) — green for positive, red for negative
- Keep the existing gradient borders + hover scale

#### Row 2 — Primary Charts (2 columns)
**Left (col-span-4):** Revenue Trend — Area chart with gradient fill
- Toggle: weekly / monthly / yearly
- Dual axis: line for revenue, bars for treatment count
- Glassmorphism tooltip with INR formatting

**Right (col-span-3):** Treatment Breakdown — Donut/Pie chart
- Distribution by treatment type (skin_concern from treatments table)
- Center stat: total count
- Color-coded legend with hover highlight

#### Row 3 — Secondary Insights (3 columns)
**Col 1:** Patient Growth — smooth area chart
- New patients per month, cumulative line overlay

**Col 2:** Appointment Heatmap — mini grid
- 7-day × hours-of-day showing appointment density
- Color: muted → teal gradient based on density

**Col 3:** Top Treatments — horizontal bar chart
- Top 5 most performed treatments ranked

#### Row 4 — Activity Feed (keep existing, restyled)
- Recent treatments with patient avatar (keep current style)
- Add Upcoming Appointments list beside it

### New Components

| File | Description |
|---|---|
| `RevenueAreaChart.tsx` | Area + bar combo chart with period toggle |
| `TreatmentBreakdownChart.tsx` | Donut chart by treatment type |
| `PatientGrowthChart.tsx` | Area chart with cumulative overlay |
| `AppointmentHeatmap.tsx` | 7×12 CSS grid heatmap |
| `TopTreatmentsChart.tsx` | Horizontal bar chart |
| `KPICard.tsx` | Enhanced stat card with sparkline + trend badge |

### Files to Modify

| File | Change |
|---|---|
| [dashboard/page.tsx](file:///media/akai/NFORCE/Antigravity/Skincare/src/app/%28dashboard%29/dashboard/page.tsx) | Fetch additional data, restructure layout |
| [DashboardCharts.tsx](file:///media/akai/NFORCE/Antigravity/Skincare/src/components/dashboard/DashboardCharts.tsx) | Compose all new chart components |

---

## Feature 10: Consent Form Management

Allow doctors to create, track, and sign consent forms per patient/treatment.

![Consent Form Design](/home/akai/.gemini/antigravity/brain/cfccb783-b454-44a1-b535-03a161e958b8/consent_form_mockup_1778092557406.png)

### Database Migration

#### [NEW TABLE] `consent_forms`
```sql
CREATE TABLE consent_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id),
    patient_id UUID REFERENCES patients(id),
    treatment_id UUID REFERENCES treatments(id),
    form_type TEXT NOT NULL, -- 'general', 'treatment', 'photography', 'anesthesia'
    title TEXT NOT NULL,
    content TEXT, -- Rich text / markdown body
    status TEXT DEFAULT 'pending', -- 'pending', 'signed', 'declined', 'expired'
    signed_at TIMESTAMPTZ,
    signature_data TEXT, -- Base64 canvas signature
    signed_by_name TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE consent_forms ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Doctors manage own consent forms"
    ON consent_forms FOR ALL
    USING (doctor_id = auth.uid());
```

### UI/UX Design

#### Consent Forms List Page `/consent-forms`
- Table with columns: Patient Name, Form Type (badge), Title, Status (color-coded), Date
- Status badges: `pending` = amber, `signed` = green, `declined` = red, `expired` = gray
- Filters: status dropdown, form type dropdown, search
- "New Consent Form" button

#### Consent Form Creator `/consent-forms/new`
- Select patient (searchable combobox)
- Optional: link to treatment
- Form type selector (visual cards: General, Treatment, Photography, Anesthesia)
- Title field
- Content editor (textarea with markdown preview)
- Expiry date picker (optional)

#### Consent Form Detail `/consent-forms/[id]`
- **Split view**: form content on left, signature area on right
- Signature pad: HTML5 Canvas with draw/clear/save
- Patient info card at top
- Status header with timeline (created → sent → signed)
- Print/PDF button

#### Patient Detail Integration
- New **"Consent"** tab in patient detail page
- Shows all consent forms for this patient
- Quick "Create Consent" button

### New Files

| File | Description |
|---|---|
| `actions/consent-forms.ts` | Server actions CRUD |
| `components/consent-forms/ConsentFormsTable.tsx` | Searchable table |
| `components/consent-forms/SignaturePad.tsx` | Canvas-based signature input |
| `components/consent-forms/ConsentFormViewer.tsx` | Split-view detail |
| `components/patients/PatientConsentForms.tsx` | Tab for patient detail |
| `app/(dashboard)/consent-forms/page.tsx` | List page |
| `app/(dashboard)/consent-forms/new/page.tsx` | Create form |
| `app/(dashboard)/consent-forms/[id]/page.tsx` | Detail + sign |

### Sidebar Update
Add: `{ icon: ShieldCheck, label: 'Consents', href: '/consent-forms' }`

---

## Verification Plan

### Automated
- `npm run build` — zero TypeScript errors

### Manual
- Dashboard: verify all 6 chart components render with real or mock data
- Consent: create, sign (signature pad), view, and print a consent form
- Patient tab: verify consent forms appear in patient detail
