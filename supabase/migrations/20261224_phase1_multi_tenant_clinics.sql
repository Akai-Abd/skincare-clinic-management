-- Phase 1 Migration: Multi-Tenant Clinics, Multi-Doctor Memberships, Roles & RLS
-- Default region: India / INR (Asia/Kolkata, +91, GST, en-IN) — globally configurable per clinic.

-- 1. CLINICS (Organizations / Practices)
CREATE TABLE IF NOT EXISTS public.clinics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE,
    logo_url TEXT,
    address TEXT,
    city TEXT,
    state TEXT,
    postal_code TEXT,
    country_code TEXT NOT NULL DEFAULT 'IN',
    phone TEXT,
    email TEXT,
    website TEXT,
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    locale TEXT NOT NULL DEFAULT 'en-IN',
    currency TEXT NOT NULL DEFAULT 'INR',
    default_dial_code TEXT NOT NULL DEFAULT '91',
    tax_label TEXT NOT NULL DEFAULT 'GST',
    tax_number TEXT,
    default_tax_percent NUMERIC NOT NULL DEFAULT 0,
    enabled_specialties TEXT[] NOT NULL DEFAULT ARRAY['general_medicine']::TEXT[],
    print_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    booking_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. CLINIC LOCATIONS (Multi-branch support)
CREATE TABLE IF NOT EXISTS public.clinic_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    address TEXT,
    city TEXT,
    phone TEXT,
    timezone TEXT,
    is_primary BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinic_locations_clinic ON public.clinic_locations(clinic_id);

-- 3. CLINIC MEMBERSHIPS (Supports solo doctors, multi-doctor clinics & visiting consultants)
CREATE TABLE IF NOT EXISTS public.clinic_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN (
        'clinic_owner',
        'clinic_admin',
        'doctor',
        'nurse',
        'medical_assistant',
        'receptionist',
        'pharmacist',
        'lab_tech',
        'accountant'
    )),
    is_provider BOOLEAN NOT NULL DEFAULT false,
    specialty_keys TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    permissions_override JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended')),
    working_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
    slot_duration_minutes INTEGER NOT NULL DEFAULT 15,
    consultation_fee NUMERIC NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (clinic_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clinic_memberships_user ON public.clinic_memberships(user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_clinic_memberships_clinic ON public.clinic_memberships(clinic_id);

-- 4. CLINIC INVITATIONS (Hashed single-use invite links)
CREATE TABLE IF NOT EXISTS public.clinic_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN (
        'clinic_admin',
        'doctor',
        'nurse',
        'medical_assistant',
        'receptionist',
        'pharmacist',
        'lab_tech',
        'accountant'
    )),
    is_provider BOOLEAN NOT NULL DEFAULT false,
    specialty_keys TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    token_hash TEXT NOT NULL UNIQUE,
    invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinic_invitations_clinic ON public.clinic_invitations(clinic_id);

-- 5. Extend doctors profile with global practitioner credentials
ALTER TABLE public.doctors
    ALTER COLUMN specialization SET DEFAULT 'General Physician',
    ALTER COLUMN clinic_name SET DEFAULT 'Doctor''s Pro Clinic',
    ADD COLUMN IF NOT EXISTS license_number TEXT,
    ADD COLUMN IF NOT EXISTS licensing_body TEXT,
    ADD COLUMN IF NOT EXISTS qualifications TEXT,
    ADD COLUMN IF NOT EXISTS primary_specialty TEXT DEFAULT 'general_medicine',
    ADD COLUMN IF NOT EXISTS secondary_specialties TEXT[] DEFAULT '{}'::TEXT[],
    ADD COLUMN IF NOT EXISTS languages_spoken TEXT[] DEFAULT ARRAY['English']::TEXT[],
    ADD COLUMN IF NOT EXISTS signature_url TEXT,
    ADD COLUMN IF NOT EXISTS bio TEXT,
    ADD COLUMN IF NOT EXISTS profile_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS default_clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- 6. SECURITY DEFINER RLS helper functions (pinned search_path)
CREATE OR REPLACE FUNCTION public.is_clinic_member(target_clinic_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.clinic_memberships cm
        WHERE cm.clinic_id = target_clinic_id
          AND cm.user_id = (SELECT auth.uid())
          AND cm.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.has_clinic_role(target_clinic_id UUID, allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.clinic_memberships cm
        WHERE cm.clinic_id = target_clinic_id
          AND cm.user_id = (SELECT auth.uid())
          AND cm.status = 'active'
          AND cm.role = ANY(allowed_roles)
    );
$$;

-- 7. Add clinic_id & specialty_profile to existing core tables
ALTER TABLE public.patients
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS specialty_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS blood_group TEXT,
    ADD COLUMN IF NOT EXISTS emergency_contact_name TEXT,
    ADD COLUMN IF NOT EXISTS emergency_contact_phone TEXT,
    ADD COLUMN IF NOT EXISTS portal_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS preferred_language TEXT DEFAULT 'en',
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE public.appointments
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS token_number INTEGER,
    ADD COLUMN IF NOT EXISTS room_label TEXT,
    ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_telehealth BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS meeting_url TEXT,
    ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

ALTER TABLE public.treatments
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS specialty_key TEXT DEFAULT 'general_medicine',
    ADD COLUMN IF NOT EXISTS specialty_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.treatment_catalog
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS specialty_key TEXT,
    ADD COLUMN IF NOT EXISTS code TEXT,
    ADD COLUMN IF NOT EXISTS tax_rate NUMERIC DEFAULT 0;

ALTER TABLE public.medicine_catalog
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE;

ALTER TABLE public.prescriptions
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS encounter_id UUID,
    ADD COLUMN IF NOT EXISTS verification_code TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS diagnosis_summary TEXT,
    ADD COLUMN IF NOT EXISTS follow_up_date DATE;

ALTER TABLE public.prescription_templates
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS specialty_key TEXT,
    ADD COLUMN IF NOT EXISTS concern TEXT;

ALTER TABLE public.invoices
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES public.clinic_locations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR',
    ADD COLUMN IF NOT EXISTS subtotal NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS discount_percent NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_percent NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_amount NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS amount_paid NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS due_date DATE,
    ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE public.communication_logs
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE;

ALTER TABLE public.consent_forms
    ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE;

-- Drop rigid consent form_type CHECK so all specialty consent types work
ALTER TABLE public.consent_forms
    DROP CONSTRAINT IF EXISTS consent_forms_form_type_check;

-- Replace global patient_code UNIQUE with per-clinic UNIQUE (fixes cross-tenant collision)
ALTER TABLE public.patients
    DROP CONSTRAINT IF EXISTS patients_patient_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_clinic_code
    ON public.patients(clinic_id, patient_code)
    WHERE clinic_id IS NOT NULL AND patient_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patients_clinic ON public.patients(clinic_id);
CREATE INDEX IF NOT EXISTS idx_appointments_clinic_date ON public.appointments(clinic_id, appointment_date);
CREATE INDEX IF NOT EXISTS idx_treatments_clinic ON public.treatments(clinic_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_clinic ON public.prescriptions(clinic_id);
CREATE INDEX IF NOT EXISTS idx_invoices_clinic ON public.invoices(clinic_id);
CREATE INDEX IF NOT EXISTS idx_treatment_catalog_clinic ON public.treatment_catalog(clinic_id);
CREATE INDEX IF NOT EXISTS idx_medicine_catalog_clinic ON public.medicine_catalog(clinic_id);
CREATE INDEX IF NOT EXISTS idx_consent_forms_clinic ON public.consent_forms(clinic_id);

-- 8. Provision a default clinic + owner membership for any existing doctor profiles
DO $$
DECLARE
    doc RECORD;
    new_clinic_id UUID;
BEGIN
    FOR doc IN
        SELECT * FROM public.doctors WHERE default_clinic_id IS NULL
    LOOP
        INSERT INTO public.clinics (
            name, logo_url, address, phone, email,
            country_code, timezone, locale, currency, default_dial_code, tax_label,
            enabled_specialties, print_settings
        )
        VALUES (
            COALESCE(NULLIF(doc.clinic_name, ''), doc.full_name || ' Clinic'),
            doc.clinic_logo_url,
            doc.clinic_address,
            doc.phone,
            doc.email,
            'IN', 'Asia/Kolkata', 'en-IN', 'INR', '91', 'GST',
            ARRAY[COALESCE(NULLIF(doc.primary_specialty, ''), 'general_medicine')]::TEXT[],
            COALESCE(doc.print_settings, '{}'::jsonb)
        )
        RETURNING id INTO new_clinic_id;

        INSERT INTO public.clinic_memberships (
            clinic_id, user_id, role, is_provider, specialty_keys, status
        )
        VALUES (
            new_clinic_id, doc.id, 'clinic_owner', true,
            ARRAY[COALESCE(NULLIF(doc.primary_specialty, ''), 'general_medicine')]::TEXT[],
            'active'
        )
        ON CONFLICT (clinic_id, user_id) DO NOTHING;

        UPDATE public.doctors SET default_clinic_id = new_clinic_id WHERE id = doc.id;
        UPDATE public.patients SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.appointments SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.treatments SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.treatment_catalog SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.medicine_catalog SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.prescriptions SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.prescription_templates SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.invoices SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.communication_logs SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
        UPDATE public.consent_forms SET clinic_id = new_clinic_id WHERE doctor_id = doc.id AND clinic_id IS NULL;
    END LOOP;
END $$;

-- 9. Enable RLS on new tenant tables
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_invitations ENABLE ROW LEVEL SECURITY;

-- CLINICS policies
DROP POLICY IF EXISTS "Members view own clinics" ON public.clinics;
CREATE POLICY "Members view own clinics"
    ON public.clinics FOR SELECT
    USING (public.is_clinic_member(id));

DROP POLICY IF EXISTS "Authenticated users create clinic" ON public.clinics;
CREATE POLICY "Authenticated users create clinic"
    ON public.clinics FOR INSERT
    WITH CHECK ((SELECT auth.role()) = 'authenticated');

DROP POLICY IF EXISTS "Owners and admins update clinic" ON public.clinics;
CREATE POLICY "Owners and admins update clinic"
    ON public.clinics FOR UPDATE
    USING (public.has_clinic_role(id, ARRAY['clinic_owner', 'clinic_admin']))
    WITH CHECK (public.has_clinic_role(id, ARRAY['clinic_owner', 'clinic_admin']));

-- CLINIC LOCATIONS
DROP POLICY IF EXISTS "Members view clinic locations" ON public.clinic_locations;
CREATE POLICY "Members view clinic locations"
    ON public.clinic_locations FOR SELECT
    USING (public.is_clinic_member(clinic_id));

DROP POLICY IF EXISTS "Admins manage clinic locations" ON public.clinic_locations;
CREATE POLICY "Admins manage clinic locations"
    ON public.clinic_locations FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

-- CLINIC MEMBERSHIPS
DROP POLICY IF EXISTS "Members view clinic memberships" ON public.clinic_memberships;
CREATE POLICY "Members view clinic memberships"
    ON public.clinic_memberships FOR SELECT
    USING (user_id = (SELECT auth.uid()) OR public.is_clinic_member(clinic_id));

DROP POLICY IF EXISTS "Users create own owner membership or admins invite" ON public.clinic_memberships;
CREATE POLICY "Users create own owner membership or admins invite"
    ON public.clinic_memberships FOR INSERT
    WITH CHECK (
        (user_id = (SELECT auth.uid()) AND role = 'clinic_owner'
            AND NOT EXISTS (SELECT 1 FROM public.clinic_memberships m WHERE m.clinic_id = clinic_memberships.clinic_id))
        OR public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin'])
    );

DROP POLICY IF EXISTS "Admins update memberships" ON public.clinic_memberships;
CREATE POLICY "Admins update memberships"
    ON public.clinic_memberships FOR UPDATE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

DROP POLICY IF EXISTS "Admins remove memberships" ON public.clinic_memberships;
CREATE POLICY "Admins remove memberships"
    ON public.clinic_memberships FOR DELETE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

-- CLINIC INVITATIONS
DROP POLICY IF EXISTS "Admins manage clinic invitations" ON public.clinic_invitations;
CREATE POLICY "Admins manage clinic invitations"
    ON public.clinic_invitations FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

-- 10. Upgrade Core Table RLS to multi-tenant clinic scoping (preserving legacy doctor_id match)
DROP POLICY IF EXISTS "Doctors manage own patients" ON public.patients;
DROP POLICY IF EXISTS "Clinic members access patients" ON public.patients;
CREATE POLICY "Clinic members access patients"
    ON public.patients FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Doctors manage own appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clinic members access appointments" ON public.appointments;
CREATE POLICY "Clinic members access appointments"
    ON public.appointments FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Doctors manage own treatments" ON public.treatments;
DROP POLICY IF EXISTS "Clinic clinical staff manage treatments" ON public.treatments;
CREATE POLICY "Clinic clinical staff manage treatments"
    ON public.treatments FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
        OR doctor_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Doctors can manage own prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Doctors manage own prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Clinic members read prescriptions" ON public.prescriptions;
CREATE POLICY "Clinic members read prescriptions"
    ON public.prescriptions FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'pharmacist']))
        OR doctor_id = (SELECT auth.uid())
    );
DROP POLICY IF EXISTS "Providers write prescriptions" ON public.prescriptions;
CREATE POLICY "Providers write prescriptions"
    ON public.prescriptions FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']))
        OR doctor_id = (SELECT auth.uid())
    );
DROP POLICY IF EXISTS "Providers update prescriptions" ON public.prescriptions;
CREATE POLICY "Providers update prescriptions"
    ON public.prescriptions FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']))
        OR doctor_id = (SELECT auth.uid())
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']))
        OR doctor_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Doctors manage own catalog" ON public.treatment_catalog;
DROP POLICY IF EXISTS "Clinic catalog access" ON public.treatment_catalog;
CREATE POLICY "Clinic catalog access"
    ON public.treatment_catalog FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']))
        OR doctor_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Doctors manage own medicine catalog" ON public.medicine_catalog;
DROP POLICY IF EXISTS "Clinic medicine catalog access" ON public.medicine_catalog;
CREATE POLICY "Clinic medicine catalog access"
    ON public.medicine_catalog FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'pharmacist']))
        OR doctor_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Doctors manage own templates" ON public.prescription_templates;
DROP POLICY IF EXISTS "Clinic rx templates access" ON public.prescription_templates;
CREATE POLICY "Clinic rx templates access"
    ON public.prescription_templates FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']))
        OR doctor_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Doctors manage own invoices" ON public.invoices;
DROP POLICY IF EXISTS "Clinic invoices access" ON public.invoices;
CREATE POLICY "Clinic invoices access"
    ON public.invoices FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR doctor_id = (SELECT auth.uid())
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR doctor_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Doctors manage own communication" ON public.communication_logs;
DROP POLICY IF EXISTS "Clinic communications access" ON public.communication_logs;
CREATE POLICY "Clinic communications access"
    ON public.communication_logs FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Doctors manage own consent forms" ON public.consent_forms;
DROP POLICY IF EXISTS "Clinic consent forms access" ON public.consent_forms;
CREATE POLICY "Clinic consent forms access"
    ON public.consent_forms FOR ALL
    USING ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()))
    WITH CHECK ((clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id)) OR doctor_id = (SELECT auth.uid()));

-- Audit log RBAC read policy (owners and admins only)
DROP POLICY IF EXISTS "Admins view clinic audit logs" ON public.audit_logs;
CREATE POLICY "Admins view clinic audit logs"
    ON public.audit_logs FOR SELECT
    USING (
        actor_user_id = (SELECT auth.uid())
        OR (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
    );

-- Co-workers in same clinic can view each other's basic doctor profile
DROP POLICY IF EXISTS "Doctors can view clinic colleagues" ON public.doctors;
CREATE POLICY "Doctors can view clinic colleagues"
    ON public.doctors FOR SELECT
    USING (
        (SELECT auth.uid()) = id
        OR EXISTS (
            SELECT 1
            FROM public.clinic_memberships me
            JOIN public.clinic_memberships them ON them.clinic_id = me.clinic_id
            WHERE me.user_id = (SELECT auth.uid())
              AND them.user_id = doctors.id
              AND me.status = 'active'
        )
    );
