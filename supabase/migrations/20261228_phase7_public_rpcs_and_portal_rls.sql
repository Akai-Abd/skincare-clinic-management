-- Phase 7 Migration: Scoped Public SECURITY DEFINER RPCs, Staff Invite Acceptance,
-- Patient Portal RLS & Clinic-Scoped Private Storage Policies

-- 1. Public clinic lookup for online booking (no private contact/billing/PHI exposure)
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

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', d.id,
            'full_name', d.full_name,
            'specialization', d.specialization,
            'slot_duration_minutes', cm.slot_duration_minutes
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
        'doctors', v_doctors
    );
END;
$$;

-- 2. Occupied time slots for a doctor/date (NO patient identity exposed)
CREATE OR REPLACE FUNCTION public.get_public_booked_slots(
    p_slug TEXT,
    p_doctor_id UUID,
    p_date DATE
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'appointment_time', a.appointment_time::TEXT,
            'duration', COALESCE(a.duration, 30)
        )
        ORDER BY a.appointment_time
    ), '[]'::jsonb)
    FROM public.appointments a
    JOIN public.clinics c ON c.id = a.clinic_id
    WHERE c.slug = p_slug
      AND a.doctor_id = p_doctor_id
      AND a.appointment_date = p_date
      AND a.status NOT IN ('cancelled', 'no-show');
$$;

-- 3. Create public online booking (atomic overlap check + patient match/create)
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
    v_clinic_id UUID;
    v_patient_id UUID;
    v_patient_code TEXT;
    v_conflict_id UUID;
    v_duration INTEGER := GREATEST(10, LEAST(COALESCE(p_duration, 30), 120));
    v_token INTEGER;
    v_appt_id UUID;
    v_clean_name TEXT := btrim(COALESCE(p_patient_name, ''));
    v_clean_phone TEXT := btrim(COALESCE(p_patient_phone, ''));
BEGIN
    IF length(v_clean_name) < 2 OR length(v_clean_phone) < 7 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Valid name and phone number are required');
    END IF;

    IF p_date < CURRENT_DATE THEN
        RETURN jsonb_build_object('success', false, 'error', 'Cannot book appointments in the past');
    END IF;

    SELECT id INTO v_clinic_id FROM public.clinics WHERE slug = p_slug LIMIT 1;
    IF v_clinic_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Clinic not found');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = v_clinic_id
          AND user_id = p_doctor_id
          AND status = 'active'
          AND is_provider = true
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Selected doctor is unavailable');
    END IF;

    -- Prevent overlapping double-booking using PostgreSQL interval check
    SELECT a.id INTO v_conflict_id
    FROM public.appointments a
    WHERE a.clinic_id = v_clinic_id
      AND a.doctor_id = p_doctor_id
      AND a.appointment_date = p_date
      AND a.status NOT IN ('cancelled', 'no-show')
      AND (p_time < (a.appointment_time + make_interval(mins => COALESCE(a.duration, 30))))
      AND (a.appointment_time < (p_time + make_interval(mins => v_duration)))
    LIMIT 1;

    IF v_conflict_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'That time slot is already booked. Please choose another time.');
    END IF;

    -- Match existing patient by phone within the same clinic, or create a new record
    SELECT id INTO v_patient_id
    FROM public.patients
    WHERE clinic_id = v_clinic_id
      AND regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = regexp_replace(v_clean_phone, '\D', '', 'g')
    LIMIT 1;

    IF v_patient_id IS NULL THEN
        v_patient_code := 'PT-' || upper(substring(gen_random_uuid()::TEXT, 1, 8));
        INSERT INTO public.patients (
            clinic_id, doctor_id, full_name, phone, email, patient_code, gender, status
        )
        VALUES (
            v_clinic_id, p_doctor_id, v_clean_name, v_clean_phone,
            NULLIF(btrim(COALESCE(p_patient_email, '')), ''),
            v_patient_code, 'Other', 'Active'
        )
        RETURNING id INTO v_patient_id;
    END IF;

    SELECT COUNT(*) + 1 INTO v_token
    FROM public.appointments
    WHERE clinic_id = v_clinic_id
      AND doctor_id = p_doctor_id
      AND appointment_date = p_date;

    INSERT INTO public.appointments (
        clinic_id, patient_id, doctor_id, appointment_date, appointment_time,
        duration, type, status, notes, token_number
    )
    VALUES (
        v_clinic_id, v_patient_id, p_doctor_id, p_date, p_time,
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

-- 4. Public Consent Token Lookup (returns form content ONLY if token valid & unused)
CREATE OR REPLACE FUNCTION public.get_public_consent_by_token(p_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row RECORD;
BEGIN
    SELECT
        t.id AS token_id,
        t.expires_at,
        t.used_at,
        cf.title,
        cf.content,
        cf.form_type,
        cf.status,
        c.name AS clinic_name
    INTO v_row
    FROM public.consent_signing_tokens t
    JOIN public.consent_forms cf ON cf.id = t.consent_form_id
    JOIN public.clinics c ON c.id = t.clinic_id
    WHERE t.token_hash = p_token_hash
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', false, 'error', 'Signing link is invalid');
    END IF;
    IF v_row.used_at IS NOT NULL OR v_row.status = 'signed' THEN
        RETURN jsonb_build_object('valid', false, 'error', 'This consent form has already been signed');
    END IF;
    IF v_row.expires_at < now() THEN
        RETURN jsonb_build_object('valid', false, 'error', 'This signing link has expired');
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'title', v_row.title,
        'content', v_row.content,
        'form_type', v_row.form_type,
        'clinic_name', v_row.clinic_name,
        'expires_at', v_row.expires_at
    );
END;
$$;

-- 5. Public Consent Submission (atomic single-use signing)
CREATE OR REPLACE FUNCTION public.submit_public_consent_by_token(
    p_token_hash TEXT,
    p_signed_by_name TEXT,
    p_signature_data TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_token RECORD;
BEGIN
    IF length(btrim(COALESCE(p_signed_by_name, ''))) < 2 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Signer name is required');
    END IF;
    IF p_signature_data IS NULL OR (
        p_signature_data NOT LIKE 'data:image/png;base64,%'
        AND p_signature_data NOT LIKE 'data:image/jpeg;base64,%'
    ) OR length(p_signature_data) > 500000 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid signature image');
    END IF;

    SELECT id, consent_form_id, clinic_id, expires_at, used_at
    INTO v_token
    FROM public.consent_signing_tokens
    WHERE token_hash = p_token_hash
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Signing link is invalid');
    END IF;
    IF v_token.used_at IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'This consent link has already been used');
    END IF;
    IF v_token.expires_at < now() THEN
        RETURN jsonb_build_object('success', false, 'error', 'This consent link has expired');
    END IF;

    UPDATE public.consent_forms
    SET status = 'signed',
        signed_at = now(),
        signed_by_name = btrim(p_signed_by_name),
        signature_data = p_signature_data
    WHERE id = v_token.consent_form_id
      AND status = 'pending';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Consent form is no longer pending');
    END IF;

    UPDATE public.consent_signing_tokens
    SET used_at = now()
    WHERE id = v_token.id;

    INSERT INTO public.audit_logs (clinic_id, action, resource_type, resource_id, metadata)
    VALUES (v_token.clinic_id, 'sign', 'consent_form', v_token.consent_form_id::TEXT, jsonb_build_object('via', 'public_token'));

    RETURN jsonb_build_object('success', true);
END;
$$;

-- 6. Public Prescription Verification (ZERO PHI leaked)
CREATE OR REPLACE FUNCTION public.verify_prescription_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row RECORD;
BEGIN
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
    WHERE upper(p.verification_code) = upper(btrim(COALESCE(p_code, '')))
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

-- 7. Staff Invitation Acceptance RPC (authenticated users only)
CREATE OR REPLACE FUNCTION public.accept_clinic_invitation(p_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT := lower(COALESCE((SELECT auth.jwt() ->> 'email'), ''));
    v_inv RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in first to accept this invitation');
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
    IF v_email <> '' AND lower(v_inv.email) <> v_email THEN
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in with the invited email address: ' || v_inv.email);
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
        updated_at = now();

    UPDATE public.clinic_invitations
    SET accepted_at = now()
    WHERE id = v_inv.id;

    INSERT INTO public.audit_logs (clinic_id, actor_user_id, action, resource_type, resource_id, metadata)
    VALUES (v_inv.clinic_id, v_uid, 'create', 'clinic_membership', v_inv.id::TEXT, jsonb_build_object('role', v_inv.role));

    RETURN jsonb_build_object('success', true, 'clinic_id', v_inv.clinic_id);
END;
$$;

-- 8. Patient Portal Auto-Link RPC (links OTP/magic-link user by verified email)
CREATE OR REPLACE FUNCTION public.link_patient_portal_user()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT := lower(COALESCE((SELECT auth.jwt() ->> 'email'), ''));
    v_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL OR v_email = '' THEN
        RETURN 0;
    END IF;

    UPDATE public.patients
    SET portal_user_id = v_uid
    WHERE lower(email) = v_email
      AND portal_user_id IS NULL;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

-- Explicit EXECUTE grants
GRANT EXECUTE ON FUNCTION public.get_public_clinic_for_booking(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_booked_slots(TEXT, UUID, DATE) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_booking(TEXT, UUID, TEXT, TEXT, TEXT, DATE, TIME, INTEGER, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_consent_by_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_consent_by_token(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_prescription_code(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_clinic_invitation(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_patient_portal_user() TO authenticated;

-- 9. Patient Portal Read-Only RLS Policies (strictly own records via portal_user_id)
CREATE OR REPLACE FUNCTION public.is_portal_patient_owner(target_patient_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.patients p
        WHERE p.id = target_patient_id
          AND p.portal_user_id = (SELECT auth.uid())
    );
$$;

DROP POLICY IF EXISTS "Portal patient reads own profile" ON public.patients;
CREATE POLICY "Portal patient reads own profile"
    ON public.patients FOR SELECT
    USING (portal_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Portal patient reads own appointments" ON public.appointments;
CREATE POLICY "Portal patient reads own appointments"
    ON public.appointments FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

DROP POLICY IF EXISTS "Portal patient reads own prescriptions" ON public.prescriptions;
CREATE POLICY "Portal patient reads own prescriptions"
    ON public.prescriptions FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

DROP POLICY IF EXISTS "Portal patient reads own diagnostic orders" ON public.diagnostic_orders;
CREATE POLICY "Portal patient reads own diagnostic orders"
    ON public.diagnostic_orders FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

DROP POLICY IF EXISTS "Portal patient reads own diagnostic results" ON public.diagnostic_results;
CREATE POLICY "Portal patient reads own diagnostic results"
    ON public.diagnostic_results FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

DROP POLICY IF EXISTS "Portal patient reads own invoices" ON public.invoices;
CREATE POLICY "Portal patient reads own invoices"
    ON public.invoices FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

DROP POLICY IF EXISTS "Portal patient reads own consents" ON public.consent_forms;
CREATE POLICY "Portal patient reads own consents"
    ON public.consent_forms FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

DROP POLICY IF EXISTS "Portal patient reads own certificates" ON public.medical_certificates;
CREATE POLICY "Portal patient reads own certificates"
    ON public.medical_certificates FOR SELECT
    USING (public.is_portal_patient_owner(patient_id));

-- 10. Expand private storage policies to allow clinic-folder access (${clinicId}/...) alongside legacy (${userId}/...)
DROP POLICY IF EXISTS "Clinic members manage patient photos" ON storage.objects;
CREATE POLICY "Clinic members manage patient photos"
    ON storage.objects FOR ALL
    USING (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (
            (storage.foldername(name))[1] = (SELECT auth.uid())::text
            OR EXISTS (
                SELECT 1 FROM public.clinic_memberships cm
                WHERE cm.user_id = (SELECT auth.uid())
                  AND cm.status = 'active'
                  AND cm.clinic_id::text = (storage.foldername(name))[1]
            )
        )
    )
    WITH CHECK (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (
            (storage.foldername(name))[1] = (SELECT auth.uid())::text
            OR EXISTS (
                SELECT 1 FROM public.clinic_memberships cm
                WHERE cm.user_id = (SELECT auth.uid())
                  AND cm.status = 'active'
                  AND cm.clinic_id::text = (storage.foldername(name))[1]
            )
        )
    );
