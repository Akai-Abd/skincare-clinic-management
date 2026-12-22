-- Phase 9 Hardening Migration: Important Fixes (Booking Locks/Timezone/Phone,
-- Verified Email Portal Linking, Atomic Clinic Onboarding & Least-Privilege RLS)
-- Safe idempotent migration to apply on top of 20261223..20261230.

-- =============================================================================
-- 1. Public clinic lookup: include booking_settings & doctor working_hours
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_public_clinic_for_booking(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clinic RECORD;
    v_doctors JSONB;
BEGIN
    SELECT id, name, slug, logo_url, address, city, timezone, currency, enabled_specialties, booking_settings
    INTO v_clinic
    FROM public.clinics
    WHERE slug = p_slug
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF COALESCE((v_clinic.booking_settings->>'enabled')::BOOLEAN, true) = false THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', d.id,
            'full_name', d.full_name,
            'specialization', d.specialization,
            'slot_duration_minutes', cm.slot_duration_minutes,
            'working_hours', COALESCE(cm.working_hours, '{}'::jsonb)
        )
        ORDER BY d.full_name
    ), '[]'::jsonb)
    INTO v_doctors
    FROM public.clinic_memberships cm
    JOIN public.doctors d ON d.id = cm.user_id
    WHERE cm.clinic_id = v_clinic.id
      AND cm.status = 'active'
      AND cm.is_provider = true;

    RETURN jsonb_build_object(
        'id', v_clinic.id,
        'name', v_clinic.name,
        'slug', v_clinic.slug,
        'logo_url', v_clinic.logo_url,
        'address', v_clinic.address,
        'city', v_clinic.city,
        'timezone', v_clinic.timezone,
        'currency', v_clinic.currency,
        'enabled_specialties', v_clinic.enabled_specialties,
        'booking_settings', COALESCE(v_clinic.booking_settings, '{}'::jsonb),
        'doctors', v_doctors
    );
END;
$$;

-- =============================================================================
-- 2. Public booking: advisory lock, digit-length phone validation, clinic TZ date
--    and MAX(token_number) + 1 to avoid races & duplicate queue tokens.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.create_public_booking(
    p_slug TEXT,
    p_doctor_id UUID,
    p_patient_name TEXT,
    p_patient_phone TEXT,
    p_patient_email TEXT,
    p_date DATE,
    p_time TIME,
    p_duration INTEGER DEFAULT 30,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clinic RECORD;
    v_slot_duration INTEGER;
    v_today DATE;
    v_patient_id UUID;
    v_patient_code TEXT;
    v_conflict_id UUID;
    v_duration INTEGER;
    v_token INTEGER;
    v_appt_id UUID;
    v_clean_name TEXT := btrim(COALESCE(p_patient_name, ''));
    v_clean_phone TEXT := btrim(COALESCE(p_patient_phone, ''));
    v_phone_digits TEXT := regexp_replace(btrim(COALESCE(p_patient_phone, '')), '\D', '', 'g');
BEGIN
    IF length(v_clean_name) < 2 OR length(v_phone_digits) < 7 OR length(v_phone_digits) > 15 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Valid name and phone number (7-15 digits) are required');
    END IF;

    SELECT id, timezone, booking_settings
    INTO v_clinic
    FROM public.clinics
    WHERE slug = p_slug
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Clinic not found');
    END IF;

    IF COALESCE((v_clinic.booking_settings->>'enabled')::BOOLEAN, true) = false THEN
        RETURN jsonb_build_object('success', false, 'error', 'Online booking is currently disabled for this clinic');
    END IF;

    v_today := (now() AT TIME ZONE COALESCE(NULLIF(v_clinic.timezone, ''), 'Asia/Kolkata'))::DATE;
    IF p_date < v_today THEN
        RETURN jsonb_build_object('success', false, 'error', 'Cannot book appointments in the past');
    END IF;

    SELECT cm.slot_duration_minutes INTO v_slot_duration
    FROM public.clinic_memberships cm
    WHERE cm.clinic_id = v_clinic.id
      AND cm.user_id = p_doctor_id
      AND cm.status = 'active'
      AND cm.is_provider = true
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Selected doctor is unavailable');
    END IF;

    v_duration := GREATEST(10, LEAST(COALESCE(p_duration, v_slot_duration, 30), 120));

    -- Serialize concurrent bookings for the same clinic/doctor/date
    PERFORM pg_advisory_xact_lock(
        hashtextextended(v_clinic.id::TEXT || '|' || p_doctor_id::TEXT || '|' || p_date::TEXT, 0)
    );

    -- Prevent overlapping double-booking using PostgreSQL interval check
    SELECT a.id INTO v_conflict_id
    FROM public.appointments a
    WHERE a.clinic_id = v_clinic.id
      AND a.doctor_id = p_doctor_id
      AND a.appointment_date = p_date
      AND a.status NOT IN ('cancelled', 'no-show')
      AND (p_time < (a.appointment_time + make_interval(mins => COALESCE(a.duration, 30))))
      AND (a.appointment_time < (p_time + make_interval(mins => v_duration)))
    LIMIT 1;

    IF v_conflict_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'That time slot is already booked. Please choose another time.');
    END IF;

    -- Match existing patient by normalized digits only when digits are non-empty
    SELECT id INTO v_patient_id
    FROM public.patients
    WHERE clinic_id = v_clinic.id
      AND length(regexp_replace(COALESCE(phone, ''), '\D', '', 'g')) >= 7
      AND regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = v_phone_digits
    LIMIT 1;

    IF v_patient_id IS NULL THEN
        v_patient_code := 'PT-' || upper(substring(gen_random_uuid()::TEXT, 1, 8));
        INSERT INTO public.patients (
            clinic_id, doctor_id, full_name, phone, email, patient_code, gender, status
        )
        VALUES (
            v_clinic.id, p_doctor_id, v_clean_name, v_clean_phone,
            NULLIF(btrim(COALESCE(p_patient_email, '')), ''),
            v_patient_code, 'Other', 'Active'
        )
        RETURNING id INTO v_patient_id;
    END IF;

    SELECT COALESCE(MAX(token_number), 0) + 1 INTO v_token
    FROM public.appointments
    WHERE clinic_id = v_clinic.id
      AND doctor_id = p_doctor_id
      AND appointment_date = p_date;

    INSERT INTO public.appointments (
        clinic_id, patient_id, doctor_id, appointment_date, appointment_time,
        duration, type, status, notes, token_number
    )
    VALUES (
        v_clinic.id, v_patient_id, p_doctor_id, p_date, p_time,
        v_duration, 'Online Booking', 'scheduled',
        NULLIF(btrim(COALESCE(p_notes, '')), ''), v_token
    )
    RETURNING id INTO v_appt_id;

    RETURN jsonb_build_object(
        'success', true,
        'appointment_id', v_appt_id,
        'token_number', v_token,
        'appointment_date', p_date,
        'appointment_time', p_time::TEXT
    );
END;
$$;

-- =============================================================================
-- 3. Authenticated atomic appointment creation RPC (same advisory lock + MAX+1 token)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.create_appointment_atomic(
    p_clinic_id UUID,
    p_patient_id UUID,
    p_doctor_id UUID,
    p_date DATE,
    p_time TIME,
    p_duration INTEGER DEFAULT 30,
    p_type TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_is_telehealth BOOLEAN DEFAULT false,
    p_room_label TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_duration INTEGER := GREATEST(5, LEAST(COALESCE(p_duration, 30), 480));
    v_conflict_time TIME;
    v_token INTEGER;
    v_appt_id UUID;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'medical_assistant', 'receptionist']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to create appointments');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.patients
        WHERE id = p_patient_id AND clinic_id = p_clinic_id
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Patient does not belong to this clinic');
    END IF;

    IF p_doctor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = p_clinic_id AND user_id = p_doctor_id AND status = 'active' AND is_provider = true
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Assigned provider is not an active provider in this clinic');
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_clinic_id::TEXT || '|' || p_doctor_id::TEXT || '|' || p_date::TEXT, 0)
    );

    SELECT a.appointment_time INTO v_conflict_time
    FROM public.appointments a
    WHERE a.clinic_id = p_clinic_id
      AND a.doctor_id = p_doctor_id
      AND a.appointment_date = p_date
      AND a.status NOT IN ('cancelled', 'no-show')
      AND (p_time < (a.appointment_time + make_interval(mins => COALESCE(a.duration, 30))))
      AND (a.appointment_time < (p_time + make_interval(mins => v_duration)))
    LIMIT 1;

    IF v_conflict_time IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Time slot overlaps with an existing appointment at ' || left(v_conflict_time::TEXT, 5)
        );
    END IF;

    SELECT COALESCE(MAX(token_number), 0) + 1 INTO v_token
    FROM public.appointments
    WHERE clinic_id = p_clinic_id
      AND doctor_id = p_doctor_id
      AND appointment_date = p_date;

    INSERT INTO public.appointments (
        clinic_id, patient_id, doctor_id, appointment_date, appointment_time,
        duration, type, status, notes, token_number, is_telehealth, room_label
    )
    VALUES (
        p_clinic_id, p_patient_id, p_doctor_id, p_date, p_time,
        v_duration, p_type, 'scheduled', p_notes, v_token, COALESCE(p_is_telehealth, false), p_room_label
    )
    RETURNING id INTO v_appt_id;

    RETURN jsonb_build_object('success', true, 'id', v_appt_id, 'token_number', v_token);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_appointment_atomic(UUID, UUID, UUID, DATE, TIME, INTEGER, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_appointment_atomic(UUID, UUID, UUID, DATE, TIME, INTEGER, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;

-- =============================================================================
-- 4. Require email_confirmed_at IS NOT NULL in link_patient_portal_user()
--    and accept_clinic_invitation()
-- =============================================================================
CREATE OR REPLACE FUNCTION public.link_patient_portal_user()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT;
    v_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RETURN 0;
    END IF;

    SELECT lower(trim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_uid
      AND u.email_confirmed_at IS NOT NULL
      AND u.email IS NOT NULL;

    IF v_email IS NULL OR v_email = '' THEN
        RETURN 0;
    END IF;

    UPDATE public.patients
    SET portal_user_id = v_uid
    WHERE lower(trim(email)) = v_email
      AND portal_user_id IS NULL;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.link_patient_portal_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_patient_portal_user() TO authenticated;

CREATE OR REPLACE FUNCTION public.accept_clinic_invitation(p_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT;
    v_inv RECORD;
    v_existing_role TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in first to accept this invitation');
    END IF;

    SELECT lower(trim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_uid
      AND u.email_confirmed_at IS NOT NULL
      AND u.email IS NOT NULL;

    IF v_email IS NULL OR v_email = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Your account must have a verified email address to accept this invitation');
    END IF;

    SELECT * INTO v_inv
    FROM public.clinic_invitations
    WHERE token_hash = p_token_hash
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invitation not found');
    END IF;
    IF v_inv.accepted_at IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invitation already used');
    END IF;
    IF v_inv.expires_at < now() THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invitation has expired');
    END IF;
    IF lower(trim(v_inv.email)) <> v_email THEN
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in with the invited email address: ' || v_inv.email);
    END IF;

    SELECT role INTO v_existing_role
    FROM public.clinic_memberships
    WHERE clinic_id = v_inv.clinic_id AND user_id = v_uid;

    IF v_existing_role = 'clinic_owner' THEN
        RETURN jsonb_build_object('success', false, 'error', 'You are already the owner of this clinic');
    END IF;

    INSERT INTO public.clinic_memberships (
        clinic_id, user_id, role, is_provider, specialty_keys, status
    )
    VALUES (
        v_inv.clinic_id, v_uid, v_inv.role, v_inv.is_provider, v_inv.specialty_keys, 'active'
    )
    ON CONFLICT (clinic_id, user_id) DO UPDATE
    SET role = EXCLUDED.role,
        is_provider = EXCLUDED.is_provider,
        specialty_keys = EXCLUDED.specialty_keys,
        status = 'active',
        updated_at = now()
    WHERE clinic_memberships.role <> 'clinic_owner';

    UPDATE public.clinic_invitations
    SET accepted_at = now()
    WHERE id = v_inv.id;

    INSERT INTO public.audit_logs (clinic_id, actor_user_id, action, resource_type, resource_id, metadata)
    VALUES (v_inv.clinic_id, v_uid, 'create', 'clinic_membership', v_inv.id::TEXT, jsonb_build_object('role', v_inv.role));

    RETURN jsonb_build_object('success', true, 'clinic_id', v_inv.clinic_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_clinic_invitation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_clinic_invitation(TEXT) TO authenticated;

-- =============================================================================
-- 5. Atomic clinic onboarding RPC (prevents orphan clinics rows on partial failure)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.create_clinic_and_onboard(
    p_clinic_name TEXT,
    p_slug TEXT,
    p_clinic_address TEXT,
    p_phone TEXT,
    p_country_code TEXT,
    p_timezone TEXT,
    p_locale TEXT,
    p_currency TEXT,
    p_default_dial_code TEXT,
    p_tax_label TEXT,
    p_tax_number TEXT,
    p_enabled_specialties TEXT[],
    p_full_name TEXT,
    p_specialization TEXT,
    p_qualifications TEXT,
    p_license_number TEXT,
    p_licensing_body TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT := (SELECT auth.jwt() ->> 'email');
    v_clinic_id UUID;
    v_specs TEXT[];
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
    END IF;

    v_specs := CASE
        WHEN p_enabled_specialties IS NOT NULL AND array_length(p_enabled_specialties, 1) > 0
        THEN p_enabled_specialties
        ELSE ARRAY['general_medicine']::TEXT[]
    END;

    INSERT INTO public.clinics (
        name, slug, address, phone, email, country_code, timezone, locale,
        currency, default_dial_code, tax_label, tax_number, enabled_specialties
    )
    VALUES (
        btrim(p_clinic_name), btrim(p_slug), NULLIF(btrim(COALESCE(p_clinic_address, '')), ''),
        NULLIF(btrim(COALESCE(p_phone, '')), ''), v_email,
        upper(btrim(COALESCE(p_country_code, 'IN'))),
        btrim(COALESCE(p_timezone, 'Asia/Kolkata')),
        btrim(COALESCE(p_locale, 'en-IN')),
        upper(btrim(COALESCE(p_currency, 'INR'))),
        COALESCE(NULLIF(regexp_replace(COALESCE(p_default_dial_code, '91'), '\D', '', 'g'), ''), '91'),
        btrim(COALESCE(p_tax_label, 'GST')),
        NULLIF(btrim(COALESCE(p_tax_number, '')), ''),
        v_specs
    )
    RETURNING id INTO v_clinic_id;

    INSERT INTO public.clinic_memberships (
        clinic_id, user_id, role, is_provider, specialty_keys, status
    )
    VALUES (
        v_clinic_id, v_uid, 'clinic_owner', true, v_specs, 'active'
    );

    INSERT INTO public.doctors (
        id, email, full_name, specialization, primary_specialty, secondary_specialties,
        qualifications, license_number, licensing_body, clinic_name, clinic_address,
        phone, default_clinic_id, updated_at
    )
    VALUES (
        v_uid, v_email, btrim(p_full_name), btrim(p_specialization),
        v_specs[1], COALESCE(v_specs[2:], '{}'::TEXT[]),
        NULLIF(btrim(COALESCE(p_qualifications, '')), ''),
        NULLIF(btrim(COALESCE(p_license_number, '')), ''),
        NULLIF(btrim(COALESCE(p_licensing_body, '')), ''),
        btrim(p_clinic_name), COALESCE(btrim(p_clinic_address), ''),
        NULLIF(btrim(COALESCE(p_phone, '')), ''),
        v_clinic_id, now()
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        specialization = EXCLUDED.specialization,
        primary_specialty = EXCLUDED.primary_specialty,
        secondary_specialties = EXCLUDED.secondary_specialties,
        qualifications = EXCLUDED.qualifications,
        license_number = EXCLUDED.license_number,
        licensing_body = EXCLUDED.licensing_body,
        clinic_name = EXCLUDED.clinic_name,
        clinic_address = EXCLUDED.clinic_address,
        phone = EXCLUDED.phone,
        default_clinic_id = EXCLUDED.default_clinic_id,
        updated_at = now();

    RETURN jsonb_build_object('success', true, 'clinic_id', v_clinic_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_clinic_and_onboard(
    TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_clinic_and_onboard(
    TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- =============================================================================
-- 6. Replace overly broad FOR ALL RLS on PHI, legal & ledger tables
-- =============================================================================

-- PATIENTS: any member can read; write roles insert/update; only owner/admin delete
DROP POLICY IF EXISTS "Clinic members access patients" ON public.patients;
DROP POLICY IF EXISTS "Clinic members read patients" ON public.patients;
DROP POLICY IF EXISTS "Clinic staff insert patients" ON public.patients;
DROP POLICY IF EXISTS "Clinic staff update patients" ON public.patients;
DROP POLICY IF EXISTS "Clinic admins delete patients" ON public.patients;

CREATE POLICY "Clinic members read patients"
    ON public.patients FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic staff insert patients"
    ON public.patients FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic staff update patients"
    ON public.patients FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic admins delete patients"
    ON public.patients FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

-- APPOINTMENTS: any member can read; scheduling roles insert/update; only owner/admin delete
DROP POLICY IF EXISTS "Clinic members access appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clinic members read appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clinic staff insert appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clinic staff update appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clinic admins delete appointments" ON public.appointments;

CREATE POLICY "Clinic members read appointments"
    ON public.appointments FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic staff insert appointments"
    ON public.appointments FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic staff update appointments"
    ON public.appointments FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic admins delete appointments"
    ON public.appointments FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

-- COMMUNICATION LOGS: append/update by members; DELETE restricted to owner/admin
DROP POLICY IF EXISTS "Clinic communications access" ON public.communication_logs;
DROP POLICY IF EXISTS "Clinic members read communication logs" ON public.communication_logs;
DROP POLICY IF EXISTS "Clinic members insert communication logs" ON public.communication_logs;
DROP POLICY IF EXISTS "Clinic members update communication logs" ON public.communication_logs;
DROP POLICY IF EXISTS "Clinic admins delete communication logs" ON public.communication_logs;

CREATE POLICY "Clinic members read communication logs"
    ON public.communication_logs FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic members insert communication logs"
    ON public.communication_logs FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic members update communication logs"
    ON public.communication_logs FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic admins delete communication logs"
    ON public.communication_logs FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

-- CONSENT FORMS: signed consent forms are legally immutable (no UPDATE or DELETE)
DROP POLICY IF EXISTS "Clinic consent forms access" ON public.consent_forms;
DROP POLICY IF EXISTS "Clinic members read consent forms" ON public.consent_forms;
DROP POLICY IF EXISTS "Clinic staff insert consent forms" ON public.consent_forms;
DROP POLICY IF EXISTS "Clinic staff update unsigned consent forms" ON public.consent_forms;
DROP POLICY IF EXISTS "Clinic admins delete unsigned consent forms" ON public.consent_forms;

CREATE POLICY "Clinic members read consent forms"
    ON public.consent_forms FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic staff insert consent forms"
    ON public.consent_forms FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic staff update unsigned consent forms"
    ON public.consent_forms FOR UPDATE
    USING (
        status IS DISTINCT FROM 'signed'
        AND (
            (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
            OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
        )
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinic admins delete unsigned consent forms"
    ON public.consent_forms FOR DELETE
    USING (
        status IS DISTINCT FROM 'signed'
        AND (
            (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
            OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
        )
    );

CREATE OR REPLACE FUNCTION public.enforce_signed_consent_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF OLD.status = 'signed' THEN
        RAISE EXCEPTION 'Signed consent forms are legally immutable and cannot be modified or deleted.';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_consent_forms_immutable ON public.consent_forms;
CREATE TRIGGER trg_consent_forms_immutable
    BEFORE UPDATE OR DELETE ON public.consent_forms
    FOR EACH ROW EXECUTE FUNCTION public.enforce_signed_consent_immutable();

-- ENCOUNTER ADDENDA: append-only medico-legal records (NO UPDATE / DELETE)
DROP POLICY IF EXISTS "Clinical staff access addenda" ON public.encounter_addenda;
DROP POLICY IF EXISTS "Clinical staff read addenda" ON public.encounter_addenda;
DROP POLICY IF EXISTS "Clinical staff insert addenda" ON public.encounter_addenda;

CREATE POLICY "Clinical staff read addenda"
    ON public.encounter_addenda FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']));

CREATE POLICY "Clinical staff insert addenda"
    ON public.encounter_addenda FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

-- INVENTORY MOVEMENTS: append-only stock ledger (NO UPDATE / DELETE)
DROP POLICY IF EXISTS "Clinic inventory ledger access" ON public.inventory_movements;
DROP POLICY IF EXISTS "Clinic inventory ledger read" ON public.inventory_movements;
DROP POLICY IF EXISTS "Clinic inventory ledger insert" ON public.inventory_movements;

CREATE POLICY "Clinic inventory ledger read"
    ON public.inventory_movements FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'pharmacist']));

CREATE POLICY "Clinic inventory ledger insert"
    ON public.inventory_movements FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'pharmacist']));

CREATE OR REPLACE FUNCTION public.prevent_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    RAISE EXCEPTION 'Table % is append-only and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_encounter_addenda_immutable ON public.encounter_addenda;
CREATE TRIGGER trg_encounter_addenda_immutable
    BEFORE UPDATE OR DELETE ON public.encounter_addenda
    FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_inventory_movements_immutable ON public.inventory_movements;
CREATE TRIGGER trg_inventory_movements_immutable
    BEFORE UPDATE OR DELETE ON public.inventory_movements
    FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

-- =============================================================================
-- 7. Additional Hardening: Active colleague check, empty Rx code guard, and
--    respecting booking_settings->>'enabled' in public clinic lookup
-- =============================================================================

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
              AND them.status = 'active'
        )
    );

CREATE OR REPLACE FUNCTION public.verify_prescription_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_code TEXT := upper(btrim(COALESCE(p_code, '')));
    v_row RECORD;
BEGIN
    IF v_code = '' THEN
        RETURN jsonb_build_object('valid', false);
    END IF;

    SELECT
        p.verification_code,
        p.created_at,
        c.name AS clinic_name,
        d.full_name AS doctor_name,
        d.specialization,
        d.license_number,
        d.licensing_body
    INTO v_row
    FROM public.prescriptions p
    LEFT JOIN public.clinics c ON c.id = p.clinic_id
    LEFT JOIN public.doctors d ON d.id = p.doctor_id
    WHERE upper(p.verification_code) = v_code
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', false);
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'verification_code', v_row.verification_code,
        'issued_at', v_row.created_at,
        'clinic_name', v_row.clinic_name,
        'doctor_name', v_row.doctor_name,
        'specialization', v_row.specialization,
        'license_number', v_row.license_number,
        'licensing_body', v_row.licensing_body
    );
END;
$$;
