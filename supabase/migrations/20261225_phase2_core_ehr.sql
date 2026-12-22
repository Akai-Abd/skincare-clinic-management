-- Phase 2 Migration: Universal Core EHR
-- Encounters (SOAP), immutable addenda, vitals, allergies, diagnoses, diagnostic orders/results,
-- attachments, referrals, certificates, recalls, ICD/procedure catalog, and atomic Rx RPC.

-- 1. ENCOUNTERS (Central clinical visit record for all specialties)
CREATE TABLE IF NOT EXISTS public.encounters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
    location_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
    specialty_key TEXT NOT NULL DEFAULT 'general_medicine',
    visit_type TEXT NOT NULL DEFAULT 'new' CHECK (visit_type IN (
        'new', 'follow_up', 'procedure', 'telehealth', 'emergency', 'home_visit', 'vaccination'
    )),
    encounter_date DATE NOT NULL DEFAULT CURRENT_DATE,
    chief_complaint TEXT,
    history_of_present_illness TEXT,
    subjective TEXT,
    objective TEXT,
    assessment TEXT,
    plan TEXT,
    confidential_notes TEXT, -- Restricted to provider roles / psychiatry confidentiality
    specialty_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_progress', 'signed', 'amended', 'cancelled')),
    signed_at TIMESTAMPTZ,
    signed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    follow_up_date DATE,
    follow_up_instructions TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_encounters_clinic_patient ON public.encounters(clinic_id, patient_id, encounter_date DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_doctor_date ON public.encounters(doctor_id, encounter_date DESC);

-- Prevent direct edits to signed encounters (addenda only)
CREATE OR REPLACE FUNCTION public.enforce_signed_encounter_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF OLD.status = 'signed' AND NEW.status <> 'amended' THEN
        RAISE EXCEPTION 'Signed encounters are immutable; create an encounter addendum instead.';
    END IF;
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_encounters_immutable ON public.encounters;
CREATE TRIGGER trg_encounters_immutable
    BEFORE UPDATE ON public.encounters
    FOR EACH ROW EXECUTE FUNCTION public.enforce_signed_encounter_immutable();

-- 2. ENCOUNTER ADDENDA
CREATE TABLE IF NOT EXISTS public.encounter_addenda (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    encounter_id UUID NOT NULL REFERENCES public.encounters(id) ON DELETE CASCADE,
    author_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    note TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. PATIENT VITALS
CREATE TABLE IF NOT EXISTS public.patient_vitals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    recorded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    systolic_bp INTEGER,
    diastolic_bp INTEGER,
    heart_rate INTEGER,
    temperature_c NUMERIC(4,1),
    respiratory_rate INTEGER,
    spo2 NUMERIC(4,1),
    height_cm NUMERIC(5,2),
    weight_kg NUMERIC(6,2),
    bmi NUMERIC(5,2) GENERATED ALWAYS AS (
        CASE
            WHEN height_cm IS NOT NULL AND height_cm > 0 AND weight_kg IS NOT NULL
            THEN ROUND((weight_kg / ((height_cm / 100.0) * (height_cm / 100.0)))::NUMERIC, 2)
            ELSE NULL
        END
    ) STORED,
    blood_glucose_mg_dl NUMERIC(6,1),
    pain_score INTEGER CHECK (pain_score BETWEEN 0 AND 10),
    head_circumference_cm NUMERIC(5,2),
    custom_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vitals_patient_time ON public.patient_vitals(clinic_id, patient_id, recorded_at DESC);

-- 4. PATIENT ALLERGIES (Structured for clinical drug-allergy safety checks)
CREATE TABLE IF NOT EXISTS public.patient_allergies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    allergen TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'drug' CHECK (category IN ('drug', 'food', 'environmental', 'latex', 'other')),
    severity TEXT NOT NULL DEFAULT 'moderate' CHECK (severity IN ('mild', 'moderate', 'severe', 'life_threatening')),
    reaction TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved', 'entered_in_error')),
    verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_allergies_patient ON public.patient_allergies(clinic_id, patient_id) WHERE status = 'active';

-- 5. PATIENT CONDITIONS / PROBLEM LIST (ICD-10 / ICD-11 / SNOMED)
CREATE TABLE IF NOT EXISTS public.patient_conditions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    code_system TEXT NOT NULL DEFAULT 'ICD-10' CHECK (code_system IN ('ICD-10', 'ICD-11', 'SNOMED', 'custom')),
    code TEXT,
    label TEXT NOT NULL,
    clinical_status TEXT NOT NULL DEFAULT 'active' CHECK (clinical_status IN ('active', 'remission', 'resolved')),
    is_chronic BOOLEAN NOT NULL DEFAULT false,
    onset_date DATE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conditions_patient ON public.patient_conditions(clinic_id, patient_id);

-- 6. DIAGNOSTIC ORDERS & RESULTS (Labs / Imaging / Pathology)
CREATE TABLE IF NOT EXISTS public.diagnostic_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    ordered_by UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    order_type TEXT NOT NULL DEFAULT 'lab' CHECK (order_type IN ('lab', 'imaging', 'pathology', 'cardiology', 'other')),
    panel_name TEXT NOT NULL,
    code TEXT,
    priority TEXT NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent', 'stat')),
    status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'sample_collected', 'resulted', 'reviewed', 'cancelled')),
    notes TEXT,
    ordered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    due_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.diagnostic_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES public.diagnostic_orders(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    summary TEXT,
    result_values JSONB NOT NULL DEFAULT '{}'::jsonb,
    abnormal_flag TEXT DEFAULT 'normal' CHECK (abnormal_flag IN ('normal', 'low', 'high', 'critical', 'abnormal')),
    attachment_paths TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    resulted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_diag_orders_clinic_status ON public.diagnostic_orders(clinic_id, status, ordered_at DESC);

-- 7. CLINICAL ATTACHMENTS (Unified private storage metadata)
CREATE TABLE IF NOT EXISTS public.clinical_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    treatment_id UUID REFERENCES public.treatments(id) ON DELETE SET NULL,
    category TEXT NOT NULL DEFAULT 'document' CHECK (category IN (
        'clinical_photo', 'before_photo', 'after_photo', 'lab_report',
        'imaging', 'referral_letter', 'insurance_card', 'other'
    )),
    title TEXT,
    body_site TEXT,
    tags TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    storage_bucket TEXT NOT NULL DEFAULT 'clinical-attachments',
    storage_path TEXT NOT NULL,
    mime_type TEXT,
    size_bytes BIGINT,
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attachments_patient ON public.clinical_attachments(clinic_id, patient_id);

-- 8. REFERRALS & MEDICAL CERTIFICATES
CREATE TABLE IF NOT EXISTS public.referrals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    from_doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    direction TEXT NOT NULL DEFAULT 'outgoing' CHECK (direction IN ('outgoing', 'incoming')),
    target_specialty TEXT NOT NULL,
    target_doctor_or_facility TEXT NOT NULL,
    urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'urgent', 'emergency')),
    reason TEXT NOT NULL,
    clinical_summary TEXT,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('draft', 'sent', 'accepted', 'completed', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.medical_certificates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    certificate_type TEXT NOT NULL CHECK (certificate_type IN (
        'sick_leave', 'fitness', 'immunization', 'discharge_summary', 'attendance', 'custom'
    )),
    verification_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    valid_from DATE,
    valid_until DATE,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. FOLLOW-UP RECALLS
CREATE TABLE IF NOT EXISTS public.follow_up_recalls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    encounter_id UUID REFERENCES public.encounters(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    due_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reminded', 'booked', 'completed', 'dismissed')),
    reminded_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recalls_clinic_due ON public.follow_up_recalls(clinic_id, status, due_date);

-- 10. CODE CATALOG (ICD-10 & common procedures seeded for fast search)
CREATE TABLE IF NOT EXISTS public.code_catalog (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code_system TEXT NOT NULL,
    code TEXT NOT NULL,
    label TEXT NOT NULL,
    specialty_key TEXT,
    UNIQUE (code_system, code)
);

-- Seed common ICD-10 codes across specialties (idempotent)
INSERT INTO public.code_catalog (code_system, code, label, specialty_key) VALUES
    ('ICD-10', 'I10', 'Essential (primary) hypertension', 'cardiology'),
    ('ICD-10', 'E11.9', 'Type 2 diabetes mellitus without complications', 'endocrinology'),
    ('ICD-10', 'E03.9', 'Hypothyroidism, unspecified', 'endocrinology'),
    ('ICD-10', 'J06.9', 'Acute upper respiratory infection, unspecified', 'general_medicine'),
    ('ICD-10', 'J45.909', 'Unspecified asthma, uncomplicated', 'pulmonology'),
    ('ICD-10', 'J44.9', 'Chronic obstructive pulmonary disease, unspecified', 'pulmonology'),
    ('ICD-10', 'L70.0', 'Acne vulgaris', 'dermatology'),
    ('ICD-10', 'L20.9', 'Atopic dermatitis, unspecified', 'dermatology'),
    ('ICD-10', 'L40.0', 'Psoriasis vulgaris', 'dermatology'),
    ('ICD-10', 'K02.9', 'Dental caries, unspecified', 'dentistry'),
    ('ICD-10', 'K05.1', 'Chronic gingivitis', 'dentistry'),
    ('ICD-10', 'K04.0', 'Pulpitis', 'dentistry'),
    ('ICD-10', 'Z00.129', 'Routine child health examination', 'pediatrics'),
    ('ICD-10', 'H66.90', 'Otitis media, unspecified', 'ent'),
    ('ICD-10', 'J30.9', 'Allergic rhinitis, unspecified', 'ent'),
    ('ICD-10', 'H52.1', 'Myopia', 'ophthalmology'),
    ('ICD-10', 'H40.9', 'Glaucoma, unspecified', 'ophthalmology'),
    ('ICD-10', 'M54.5', 'Low back pain', 'orthopedics'),
    ('ICD-10', 'M17.9', 'Osteoarthritis of knee, unspecified', 'orthopedics'),
    ('ICD-10', 'F32.9', 'Major depressive disorder, single episode', 'psychiatry'),
    ('ICD-10', 'F41.1', 'Generalized anxiety disorder', 'psychiatry'),
    ('ICD-10', 'G43.909', 'Migraine, unspecified', 'neurology'),
    ('ICD-10', 'K21.9', 'Gastro-esophageal reflux disease', 'gastroenterology'),
    ('ICD-10', 'O80', 'Encounter for full-term uncomplicated delivery', 'obgyn'),
    ('ICD-10', 'Z34.90', 'Encounter for supervision of normal pregnancy', 'obgyn'),
    ('ICD-10', 'N18.9', 'Chronic kidney disease, unspecified', 'urology_nephrology'),
    ('ICD-10', 'E66.9', 'Obesity, unspecified', 'nutrition_dietetics')
ON CONFLICT (code_system, code) DO NOTHING;

-- 11. Atomic Prescription Creation RPC (rolls back completely if any item insert fails)
CREATE OR REPLACE FUNCTION public.create_prescription_atomic(
    p_clinic_id UUID,
    p_patient_id UUID,
    p_doctor_id UUID,
    p_appointment_id UUID,
    p_encounter_id UUID,
    p_notes TEXT,
    p_diagnosis_summary TEXT,
    p_follow_up_date DATE,
    p_verification_code TEXT,
    p_items JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prescription_id UUID;
    v_item JSONB;
BEGIN
    IF NOT public.has_clinic_role(p_clinic_id, ARRAY['clinic_owner', 'doctor']) THEN
        RAISE EXCEPTION 'Insufficient permissions to issue prescriptions';
    END IF;

    INSERT INTO public.prescriptions (
        clinic_id, patient_id, doctor_id, appointment_id, encounter_id,
        notes, diagnosis_summary, follow_up_date, verification_code, medicines
    )
    VALUES (
        p_clinic_id, p_patient_id, p_doctor_id, p_appointment_id, p_encounter_id,
        p_notes, p_diagnosis_summary, p_follow_up_date, p_verification_code, COALESCE(p_items, '[]'::jsonb)
    )
    RETURNING id INTO v_prescription_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb))
    LOOP
        INSERT INTO public.prescription_items (
            prescription_id, medicine_id, medicine_name, dosage, frequency,
            duration, route, timing, quantity, instructions, allergy_override_reason
        )
        VALUES (
            v_prescription_id,
            NULLIF(v_item->>'medicine_id', '')::UUID,
            COALESCE(NULLIF(v_item->>'medicine_name', ''), 'Medication'),
            COALESCE(v_item->>'dosage', ''),
            COALESCE(v_item->>'frequency', ''),
            COALESCE(v_item->>'duration', ''),
            NULLIF(v_item->>'route', ''),
            COALESCE(ARRAY(SELECT jsonb_array_elements_text(v_item->'timing')), '{}'::TEXT[]),
            NULLIF(v_item->>'quantity', ''),
            NULLIF(v_item->>'instructions', ''),
            NULLIF(v_item->>'allergy_override_reason', '')
        );
    END LOOP;

    RETURN v_prescription_id;
END;
$$;

-- 12. RLS Policies for all Phase 2 EHR Tables
ALTER TABLE public.encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.encounter_addenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_vitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_allergies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_conditions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_up_recalls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.code_catalog ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinical staff access encounters" ON public.encounters;
CREATE POLICY "Clinical staff access encounters"
    ON public.encounters FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse', 'medical_assistant']));

DROP POLICY IF EXISTS "Clinical staff access addenda" ON public.encounter_addenda;
CREATE POLICY "Clinical staff access addenda"
    ON public.encounter_addenda FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

DROP POLICY IF EXISTS "Clinical staff access vitals" ON public.patient_vitals;
CREATE POLICY "Clinical staff access vitals"
    ON public.patient_vitals FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']));

DROP POLICY IF EXISTS "Clinic staff view allergies" ON public.patient_allergies;
CREATE POLICY "Clinic staff view allergies"
    ON public.patient_allergies FOR SELECT
    USING (public.is_clinic_member(clinic_id));

DROP POLICY IF EXISTS "Clinical staff manage allergies" ON public.patient_allergies;
CREATE POLICY "Clinical staff manage allergies"
    ON public.patient_allergies FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse', 'medical_assistant']));

DROP POLICY IF EXISTS "Clinical staff update allergies" ON public.patient_allergies;
CREATE POLICY "Clinical staff update allergies"
    ON public.patient_allergies FOR UPDATE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

DROP POLICY IF EXISTS "Clinical staff access conditions" ON public.patient_conditions;
CREATE POLICY "Clinical staff access conditions"
    ON public.patient_conditions FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

DROP POLICY IF EXISTS "Clinic lab orders access" ON public.diagnostic_orders;
CREATE POLICY "Clinic lab orders access"
    ON public.diagnostic_orders FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'lab_tech']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse', 'lab_tech']));

DROP POLICY IF EXISTS "Clinic lab results access" ON public.diagnostic_results;
CREATE POLICY "Clinic lab results access"
    ON public.diagnostic_results FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'lab_tech']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse', 'lab_tech']));

DROP POLICY IF EXISTS "Clinic attachments access" ON public.clinical_attachments;
CREATE POLICY "Clinic attachments access"
    ON public.clinical_attachments FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'lab_tech']));

DROP POLICY IF EXISTS "Clinic referrals access" ON public.referrals;
CREATE POLICY "Clinic referrals access"
    ON public.referrals FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']));

DROP POLICY IF EXISTS "Clinic certificates access" ON public.medical_certificates;
CREATE POLICY "Clinic certificates access"
    ON public.medical_certificates FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']));

DROP POLICY IF EXISTS "Clinic recalls access" ON public.follow_up_recalls;
CREATE POLICY "Clinic recalls access"
    ON public.follow_up_recalls FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'receptionist']));

DROP POLICY IF EXISTS "Authenticated users read code catalog" ON public.code_catalog;
CREATE POLICY "Authenticated users read code catalog"
    ON public.code_catalog FOR SELECT
    USING ((SELECT auth.role()) = 'authenticated');
