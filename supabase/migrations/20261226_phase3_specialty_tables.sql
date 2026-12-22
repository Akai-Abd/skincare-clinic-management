-- Phase 3 Migration: Specialty Relational Tables, Consent Templates & Custom Form Builder

-- 1. CUSTOM FORM DEFINITIONS (No-code extension for any specialty)
CREATE TABLE IF NOT EXISTS public.custom_form_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    specialty_key TEXT NOT NULL DEFAULT 'custom',
    scope TEXT NOT NULL CHECK (scope IN ('patient', 'encounter')),
    title TEXT NOT NULL,
    fields JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_custom_forms_clinic ON public.custom_form_definitions(clinic_id, specialty_key, scope);

-- 2. CONSENT TEMPLATES (Per-specialty reusable consent libraries)
CREATE TABLE IF NOT EXISTS public.consent_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    specialty_key TEXT,
    form_type TEXT NOT NULL,
    title TEXT NOT NULL,
    body_template TEXT NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. DENTAL CHART ENTRIES (Interactive Odontogram — FDI/Universal numbering)
CREATE TABLE IF NOT EXISTS public.dental_chart_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    tooth_number TEXT NOT NULL, -- FDI e.g. '11'..'48' or '51'..'85'
    surfaces TEXT[] NOT NULL DEFAULT '{}'::TEXT[], -- 'M','D','O','B','L','I'
    condition TEXT NOT NULL, -- 'healthy','caries','filled','crown','missing','rct','implant','extraction_needed','fractured'
    status TEXT NOT NULL DEFAULT 'existing' CHECK (status IN ('existing', 'planned', 'in_progress', 'completed')),
    notes TEXT,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dental_chart_patient ON public.dental_chart_entries(clinic_id, patient_id, tooth_number);

-- 4. IMMUNIZATIONS (Pediatrics / Adult / Travel vaccines)
CREATE TABLE IF NOT EXISTS public.immunizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    vaccine_name TEXT NOT NULL,
    dose_number INTEGER NOT NULL DEFAULT 1,
    due_date DATE,
    given_date DATE,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'administered', 'deferred', 'declined')),
    batch_number TEXT,
    manufacturer TEXT,
    site TEXT,
    route TEXT,
    administered_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_immunizations_patient ON public.immunizations(clinic_id, patient_id, due_date);

-- 5. OB/GYN PREGNANCIES & ANC VISITS
CREATE TABLE IF NOT EXISTS public.pregnancies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    lmp_date DATE NOT NULL,
    edd_date DATE,
    gravidity INTEGER NOT NULL DEFAULT 1,
    parity INTEGER NOT NULL DEFAULT 0,
    abortions INTEGER NOT NULL DEFAULT 0,
    living INTEGER NOT NULL DEFAULT 0,
    blood_group_partner TEXT,
    high_risk BOOLEAN NOT NULL DEFAULT false,
    risk_factors TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    outcome TEXT CHECK (outcome IN ('ongoing', 'live_birth', 'miscarriage', 'ectopic', 'stillbirth', 'terminated')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.anc_visits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    pregnancy_id UUID NOT NULL REFERENCES public.pregnancies(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
    gestational_weeks NUMERIC(4,1),
    weight_kg NUMERIC(5,2),
    bp TEXT,
    fundal_height_cm NUMERIC(4,1),
    fetal_heart_rate INTEGER,
    presentation TEXT,
    urine_protein TEXT,
    notes TEXT,
    next_visit_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE public.custom_form_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dental_chart_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.immunizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pregnancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anc_visits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinic custom forms access" ON public.custom_form_definitions;
CREATE POLICY "Clinic custom forms access"
    ON public.custom_form_definitions FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']));

DROP POLICY IF EXISTS "Clinic consent templates access" ON public.consent_templates;
CREATE POLICY "Clinic consent templates access"
    ON public.consent_templates FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']));

DROP POLICY IF EXISTS "Clinic dental chart access" ON public.dental_chart_entries;
CREATE POLICY "Clinic dental chart access"
    ON public.dental_chart_entries FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

DROP POLICY IF EXISTS "Clinic immunizations access" ON public.immunizations;
CREATE POLICY "Clinic immunizations access"
    ON public.immunizations FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

DROP POLICY IF EXISTS "Clinic pregnancies access" ON public.pregnancies;
CREATE POLICY "Clinic pregnancies access"
    ON public.pregnancies FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

DROP POLICY IF EXISTS "Clinic anc visits access" ON public.anc_visits;
CREATE POLICY "Clinic anc visits access"
    ON public.anc_visits FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));
