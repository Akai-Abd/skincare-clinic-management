-- Forward-only backfill of missing security & integrity hardening from:
--   20261233_review_fixes.sql
--   20261234_fix_critical_audit_findings.sql
--   20261235_fix_critical_and_important_audit_findings.sql
-- Intentionally excludes objects superseded by 20261238_align_rbac_defaults.sql:
--   - treatments split RLS policies
--   - invoices split RLS policies
--   - create_appointment_atomic, reschedule_appointment_atomic
--   - create_invoice_atomic, mark_invoice_paid_atomic
-- Also skips treatments.session_number / notes backfill (live already has current_session / doctor_notes).

-- =============================================================================
-- 1. clinic_memberships INSERT policy & privilege field protection trigger
-- =============================================================================

DROP POLICY IF EXISTS "Users create own owner membership or admins invite" ON public.clinic_memberships;
CREATE POLICY "Users create own owner membership or admins invite"
    ON public.clinic_memberships FOR INSERT
    WITH CHECK (
        public.has_clinic_role(clinic_id, ARRAY['clinic_owner'])
        OR (
            public.has_clinic_role(clinic_id, ARRAY['clinic_admin'])
            AND role <> 'clinic_owner'
            AND COALESCE(permissions_override, '{}'::jsonb) = '{}'::jsonb
        )
    );

CREATE OR REPLACE FUNCTION public.protect_membership_privilege_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_is_owner BOOLEAN;
    v_in_accept_invite BOOLEAN := COALESCE(current_setting('app.in_accept_invite', true), 'false') = 'true';
BEGIN
    IF v_uid IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_is_owner := public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner']);
        IF NOT v_is_owner AND NOT v_in_accept_invite
           AND COALESCE(NEW.permissions_override, '{}'::jsonb) <> '{}'::jsonb
        THEN
            RAISE EXCEPTION 'Only a clinic owner can assign permission overrides';
        END IF;
        RETURN NEW;
    END IF;

    v_is_owner := public.has_clinic_role(OLD.clinic_id, ARRAY['clinic_owner']);

    IF NOT v_is_owner THEN
        IF NEW.clinic_id IS DISTINCT FROM OLD.clinic_id
           OR NEW.user_id IS DISTINCT FROM OLD.user_id
           OR NEW.permissions_override IS DISTINCT FROM OLD.permissions_override
        THEN
            RAISE EXCEPTION 'Only a clinic owner can modify membership scope or permission overrides';
        END IF;

        IF OLD.user_id = v_uid
           AND NOT v_in_accept_invite
           AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status)
        THEN
            RAISE EXCEPTION 'Non-owners cannot modify their own role or membership status';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.protect_membership_privilege_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_membership_privilege_fields ON public.clinic_memberships;
CREATE TRIGGER trg_protect_membership_privilege_fields
    BEFORE INSERT OR UPDATE ON public.clinic_memberships
    FOR EACH ROW EXECUTE FUNCTION public.protect_membership_privilege_fields();

-- =============================================================================
-- 2. Cross-tenant FK integrity (main + child tables)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_cross_tenant_fk_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row JSONB := to_jsonb(NEW);
    v_clinic_id UUID := NULLIF(v_row->>'clinic_id', '')::UUID;
    v_patient_id UUID := NULLIF(v_row->>'patient_id', '')::UUID;
    v_ref_clinic UUID;
    v_ref_patient UUID;
BEGIN
    IF v_row ? 'location_id' AND NULLIF(v_row->>'location_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.clinic_locations WHERE id = (v_row->>'location_id')::UUID;
        IF v_clinic_id IS NULL OR v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Location does not belong to this clinic';
        END IF;
    END IF;

    IF v_patient_id IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.patients WHERE id = v_patient_id;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Patient does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'encounter_id' AND NULLIF(v_row->>'encounter_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.encounters WHERE id = (v_row->>'encounter_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Encounter does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Encounter does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'appointment_id' AND NULLIF(v_row->>'appointment_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.appointments WHERE id = (v_row->>'appointment_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Appointment does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Appointment does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'order_id' AND NULLIF(v_row->>'order_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.diagnostic_orders WHERE id = (v_row->>'order_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Diagnostic order does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Diagnostic order does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'treatment_id' AND NULLIF(v_row->>'treatment_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.treatments WHERE id = (v_row->>'treatment_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Treatment does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Treatment does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'pregnancy_id' AND NULLIF(v_row->>'pregnancy_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.pregnancies WHERE id = (v_row->>'pregnancy_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Pregnancy record does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Pregnancy record does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'invoice_id' AND NULLIF(v_row->>'invoice_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.invoices WHERE id = (v_row->>'invoice_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Invoice does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Invoice does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'consent_form_id' AND NULLIF(v_row->>'consent_form_id', '') IS NOT NULL THEN
        SELECT clinic_id, patient_id INTO v_ref_clinic, v_ref_patient
        FROM public.consent_forms WHERE id = (v_row->>'consent_form_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Consent form does not belong to this clinic';
        END IF;
        IF v_patient_id IS NOT NULL AND v_ref_patient IS DISTINCT FROM v_patient_id THEN
            RAISE EXCEPTION 'Consent form does not belong to this patient';
        END IF;
    END IF;

    IF v_row ? 'medicine_id' AND NULLIF(v_row->>'medicine_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.medicine_catalog WHERE id = (v_row->>'medicine_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Medicine does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'package_id' AND NULLIF(v_row->>'package_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.packages WHERE id = (v_row->>'package_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Package does not belong to this clinic';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_cross_tenant_fk_match() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_prescription_item_tenant_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rx_clinic UUID;
    v_med_clinic UUID;
BEGIN
    IF NEW.medicine_id IS NOT NULL THEN
        SELECT clinic_id INTO v_rx_clinic FROM public.prescriptions WHERE id = NEW.prescription_id;
        SELECT clinic_id INTO v_med_clinic FROM public.medicine_catalog WHERE id = NEW.medicine_id;
        IF v_med_clinic IS DISTINCT FROM v_rx_clinic THEN
            RAISE EXCEPTION 'Medicine does not belong to this prescription clinic';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_prescription_item_tenant_match() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_rx_item_tenant_match ON public.prescription_items;
CREATE TRIGGER trg_rx_item_tenant_match
    BEFORE INSERT OR UPDATE ON public.prescription_items
    FOR EACH ROW EXECUTE FUNCTION public.enforce_prescription_item_tenant_match();

CREATE OR REPLACE FUNCTION public.enforce_treatment_medicine_tenant_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tx_clinic UUID;
    v_tx_patient UUID;
    v_pat_clinic UUID;
BEGIN
    SELECT clinic_id, patient_id INTO v_tx_clinic, v_tx_patient
    FROM public.treatments WHERE id = NEW.treatment_id;

    IF NEW.patient_id IS NOT NULL THEN
        SELECT clinic_id INTO v_pat_clinic FROM public.patients WHERE id = NEW.patient_id;
        IF v_pat_clinic IS DISTINCT FROM v_tx_clinic OR NEW.patient_id IS DISTINCT FROM v_tx_patient THEN
            RAISE EXCEPTION 'Patient does not belong to this treatment';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_treatment_medicine_tenant_match() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tx_med_tenant_match ON public.treatment_medicines;
CREATE TRIGGER trg_tx_med_tenant_match
    BEFORE INSERT OR UPDATE ON public.treatment_medicines
    FOR EACH ROW EXECUTE FUNCTION public.enforce_treatment_medicine_tenant_match();

-- =============================================================================
-- 3. Encounters split RLS, immutability, signing & confidential_notes isolation
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_signed_encounter_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status IN ('signed', 'amended') THEN
            RAISE EXCEPTION 'Signed or amended encounters are immutable and cannot be deleted.';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_uid IS NOT NULL THEN
            IF NEW.confidential_notes IS NOT NULL
               AND NOT public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner', 'doctor'])
            THEN
                RAISE EXCEPTION 'Insufficient permissions to write confidential encounter notes.';
            END IF;

            IF NEW.status IN ('signed', 'amended') THEN
                IF NOT public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner', 'doctor']) THEN
                    RAISE EXCEPTION 'Insufficient permissions to sign clinical encounters.';
                END IF;
                IF NEW.signed_by IS DISTINCT FROM v_uid OR NEW.signed_at IS NULL THEN
                    RAISE EXCEPTION 'Signed encounters must record the authenticated signer and signature timestamp.';
                END IF;
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.status IN ('signed', 'amended') THEN
        IF (OLD.status = 'signed' AND NEW.status NOT IN ('signed', 'amended'))
           OR (OLD.status = 'amended' AND NEW.status <> 'amended') THEN
            RAISE EXCEPTION 'Signed or amended encounters cannot revert to an editable status.';
        END IF;

        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
           OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id
           OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
           OR NEW.doctor_id IS DISTINCT FROM OLD.doctor_id
           OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
           OR NEW.location_id IS DISTINCT FROM OLD.location_id
           OR NEW.specialty_key IS DISTINCT FROM OLD.specialty_key
           OR NEW.visit_type IS DISTINCT FROM OLD.visit_type
           OR NEW.encounter_date IS DISTINCT FROM OLD.encounter_date
           OR NEW.chief_complaint IS DISTINCT FROM OLD.chief_complaint
           OR NEW.history_of_present_illness IS DISTINCT FROM OLD.history_of_present_illness
           OR NEW.subjective IS DISTINCT FROM OLD.subjective
           OR NEW.objective IS DISTINCT FROM OLD.objective
           OR NEW.assessment IS DISTINCT FROM OLD.assessment
           OR NEW.plan IS DISTINCT FROM OLD.plan
           OR NEW.confidential_notes IS DISTINCT FROM OLD.confidential_notes
           OR NEW.specialty_data IS DISTINCT FROM OLD.specialty_data
           OR NEW.signed_at IS DISTINCT FROM OLD.signed_at
           OR NEW.signed_by IS DISTINCT FROM OLD.signed_by
           OR NEW.follow_up_date IS DISTINCT FROM OLD.follow_up_date
           OR NEW.follow_up_instructions IS DISTINCT FROM OLD.follow_up_instructions
           OR NEW.created_by IS DISTINCT FROM OLD.created_by
        THEN
            RAISE EXCEPTION 'Signed encounters are immutable; create an encounter addendum instead.';
        END IF;
    ELSE
        IF v_uid IS NOT NULL THEN
            IF NEW.confidential_notes IS DISTINCT FROM OLD.confidential_notes
               AND NOT public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner', 'doctor'])
            THEN
                RAISE EXCEPTION 'Insufficient permissions to modify confidential encounter notes.';
            END IF;

            IF NEW.status IN ('signed', 'amended') AND NEW.status IS DISTINCT FROM OLD.status THEN
                IF NOT public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner', 'doctor']) THEN
                    RAISE EXCEPTION 'Insufficient permissions to sign clinical encounters.';
                END IF;
                IF NEW.signed_by IS DISTINCT FROM v_uid OR NEW.signed_at IS NULL THEN
                    RAISE EXCEPTION 'Signed encounters must record the authenticated signer and signature timestamp.';
                END IF;
            END IF;
        END IF;
    END IF;

    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_signed_encounter_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_encounters_immutable ON public.encounters;
CREATE TRIGGER trg_encounters_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON public.encounters
    FOR EACH ROW EXECUTE FUNCTION public.enforce_signed_encounter_immutable();

DROP POLICY IF EXISTS "Clinical staff access encounters" ON public.encounters;
DROP POLICY IF EXISTS "Clinical staff read encounters" ON public.encounters;
DROP POLICY IF EXISTS "Clinical staff insert encounters" ON public.encounters;
DROP POLICY IF EXISTS "Clinical staff update encounters" ON public.encounters;
DROP POLICY IF EXISTS "Admins delete draft encounters" ON public.encounters;

CREATE POLICY "Clinical staff read encounters"
    ON public.encounters FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']));

CREATE POLICY "Clinical staff insert encounters"
    ON public.encounters FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

CREATE POLICY "Clinical staff update encounters"
    ON public.encounters FOR UPDATE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']));

CREATE POLICY "Admins delete draft encounters"
    ON public.encounters FOR DELETE
    USING (
        public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin'])
        AND status NOT IN ('signed', 'amended')
    );

DO $$
DECLARE
    v_cols TEXT;
BEGIN
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO v_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'encounters'
      AND column_name <> 'confidential_notes';

    EXECUTE 'REVOKE SELECT ON public.encounters FROM anon, authenticated';
    IF v_cols IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON public.encounters TO authenticated', v_cols);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_encounter_confidential_notes(p_encounter_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clinic_id UUID;
    v_notes TEXT;
BEGIN
    SELECT clinic_id, confidential_notes
    INTO v_clinic_id, v_notes
    FROM public.encounters
    WHERE id = p_encounter_id;

    IF v_clinic_id IS NULL THEN
        RETURN NULL;
    END IF;

    IF NOT public.has_clinic_role(v_clinic_id, ARRAY['clinic_owner', 'doctor']) THEN
        RAISE EXCEPTION 'Insufficient permissions to read confidential encounter notes';
    END IF;

    RETURN v_notes;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_encounter_confidential_notes(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_encounter_confidential_notes(UUID) TO authenticated;

-- =============================================================================
-- 4. Lock create_prescription_atomic() against doctor impersonation
-- =============================================================================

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
    v_uid UUID := (SELECT auth.uid());
    v_prescription_id UUID;
    v_item JSONB;
    v_medicine_id UUID;
BEGIN
    IF NOT public.has_clinic_role(p_clinic_id, ARRAY['clinic_owner', 'doctor']) THEN
        RAISE EXCEPTION 'Insufficient permissions to issue prescriptions';
    END IF;

    IF v_uid IS NOT NULL AND p_doctor_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Prescriptions must be attributed to the authenticated prescribing provider';
    END IF;

    IF p_doctor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = p_clinic_id
          AND user_id = p_doctor_id
          AND status = 'active'
          AND is_provider = true
          AND role IN ('clinic_owner', 'doctor')
    ) THEN
        RAISE EXCEPTION 'Prescribing provider is not an active prescribing provider in this hospital';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one prescription item is required';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.patients
        WHERE id = p_patient_id AND clinic_id = p_clinic_id
    ) THEN
        RAISE EXCEPTION 'Patient does not belong to this hospital';
    END IF;

    IF p_appointment_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.appointments
        WHERE id = p_appointment_id AND clinic_id = p_clinic_id AND patient_id = p_patient_id
    ) THEN
        RAISE EXCEPTION 'Appointment does not belong to this hospital and patient';
    END IF;

    IF p_encounter_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.encounters
        WHERE id = p_encounter_id AND clinic_id = p_clinic_id AND patient_id = p_patient_id
    ) THEN
        RAISE EXCEPTION 'Encounter does not belong to this hospital and patient';
    END IF;

    INSERT INTO public.prescriptions (
        clinic_id, patient_id, doctor_id, appointment_id, encounter_id,
        notes, diagnosis_summary, follow_up_date, verification_code
    )
    VALUES (
        p_clinic_id, p_patient_id, p_doctor_id, p_appointment_id, p_encounter_id,
        p_notes, p_diagnosis_summary, p_follow_up_date, p_verification_code
    )
    RETURNING id INTO v_prescription_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_medicine_id := NULLIF(v_item->>'medicine_id', '')::UUID;
        IF v_medicine_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.medicine_catalog
            WHERE id = v_medicine_id AND clinic_id = p_clinic_id
        ) THEN
            RAISE EXCEPTION 'Referenced medicine does not belong to this hospital';
        END IF;

        INSERT INTO public.prescription_items (
            prescription_id, medicine_id, medicine_name, dosage, frequency,
            duration, route, timing, quantity, instructions, allergy_override_reason
        )
        VALUES (
            v_prescription_id,
            v_medicine_id,
            COALESCE(NULLIF(btrim(v_item->>'medicine_name'), ''), 'Medication'),
            COALESCE(NULLIF(btrim(v_item->>'dosage'), ''), ''),
            COALESCE(NULLIF(btrim(v_item->>'frequency'), ''), ''),
            COALESCE(NULLIF(btrim(v_item->>'duration'), ''), ''),
            NULLIF(btrim(v_item->>'route'), ''),
            CASE
                WHEN jsonb_typeof(v_item->'timing') = 'array'
                THEN ARRAY(SELECT jsonb_array_elements_text(v_item->'timing'))
                ELSE '{}'::TEXT[]
            END,
            NULLIF(btrim(v_item->>'quantity'), ''),
            NULLIF(btrim(v_item->>'instructions'), ''),
            NULLIF(btrim(v_item->>'allergy_override_reason'), '')
        );
    END LOOP;

    RETURN v_prescription_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_prescription_atomic(
    UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, TEXT, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_prescription_atomic(
    UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, TEXT, JSONB
) TO authenticated;

-- =============================================================================
-- 5. Harden create_public_booking() & create_clinic_and_onboard()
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
    v_member RECORD;
    v_today DATE;
    v_day_key TEXT;
    v_day_cfg JSONB;
    v_slot_ok BOOLEAN := true;
    v_win_start TIME;
    v_win_end TIME;
    v_slot JSONB;
    v_patient_id UUID;
    v_patient_code TEXT;
    v_conflict_id UUID;
    v_duration INTEGER;
    v_start_ts TIMESTAMP;
    v_end_ts TIMESTAMP;
    v_token INTEGER;
    v_appt_id UUID;
    v_clean_name TEXT := btrim(COALESCE(p_patient_name, ''));
    v_clean_phone TEXT := btrim(COALESCE(p_patient_phone, ''));
    v_phone_digits TEXT := regexp_replace(btrim(COALESCE(p_patient_phone, '')), '\D', '', 'g');
    v_dial_code TEXT;
BEGIN
    IF length(v_clean_name) < 2 OR length(v_phone_digits) < 7 OR length(v_phone_digits) > 15 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Valid name and phone number (7-15 digits) are required');
    END IF;

    IF p_date IS NULL OR p_time IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Valid appointment date and time are required');
    END IF;

    SELECT id, timezone, default_dial_code, booking_settings
    INTO v_clinic
    FROM public.clinics
    WHERE slug = p_slug
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Hospital not found');
    END IF;

    IF COALESCE((v_clinic.booking_settings->>'enabled')::BOOLEAN, true) = false THEN
        RETURN jsonb_build_object('success', false, 'error', 'Online booking is currently disabled for this hospital');
    END IF;

    v_today := (now() AT TIME ZONE COALESCE(NULLIF(v_clinic.timezone, ''), 'Asia/Kolkata'))::DATE;
    IF p_date < v_today THEN
        RETURN jsonb_build_object('success', false, 'error', 'Cannot book appointments in the past');
    END IF;

    SELECT cm.slot_duration_minutes, cm.working_hours
    INTO v_member
    FROM public.clinic_memberships cm
    WHERE cm.clinic_id = v_clinic.id
      AND cm.user_id = p_doctor_id
      AND cm.status = 'active'
      AND cm.is_provider = true
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Selected doctor is unavailable');
    END IF;

    v_duration := GREATEST(10, LEAST(COALESCE(p_duration, v_member.slot_duration_minutes, 30), 120));
    v_start_ts := p_date + p_time;
    v_end_ts := v_start_ts + make_interval(mins => v_duration);

    v_day_key := lower(to_char(p_date, 'Dy'));
    v_day_cfg := NULL;
    IF v_member.working_hours IS NOT NULL AND v_member.working_hours <> '{}'::jsonb THEN
        v_day_cfg := COALESCE(v_member.working_hours -> v_day_key, v_member.working_hours -> upper(v_day_key));
    END IF;

    IF v_day_cfg IS NOT NULL THEN
        IF jsonb_typeof(v_day_cfg) = 'null'
           OR (jsonb_typeof(v_day_cfg) = 'boolean' AND v_day_cfg = 'false'::jsonb)
           OR COALESCE((v_day_cfg->>'closed')::BOOLEAN, false) = true
        THEN
            RETURN jsonb_build_object('success', false, 'error', 'The selected doctor is not available on this day');
        END IF;

        IF jsonb_typeof(v_day_cfg) = 'object' AND jsonb_typeof(v_day_cfg->'slots') = 'array' THEN
            v_slot_ok := false;
            FOR v_slot IN SELECT * FROM jsonb_array_elements(v_day_cfg->'slots') LOOP
                BEGIN
                    v_win_start := NULLIF(v_slot->>'start', '')::TIME;
                    v_win_end := NULLIF(v_slot->>'end', '')::TIME;
                    IF v_win_start IS NOT NULL AND v_win_end IS NOT NULL
                       AND v_start_ts >= (p_date + v_win_start)
                       AND v_end_ts <= (p_date + v_win_end)
                    THEN
                        v_slot_ok := true;
                        EXIT;
                    END IF;
                EXCEPTION WHEN OTHERS THEN
                    RETURN jsonb_build_object('success', false, 'error', 'Doctor working hours configuration is invalid');
                END;
            END LOOP;
            IF NOT v_slot_ok THEN
                RETURN jsonb_build_object('success', false, 'error', 'Selected time is outside the doctor''s working hours');
            END IF;
        ELSIF jsonb_typeof(v_day_cfg) = 'object'
              AND NULLIF(v_day_cfg->>'start', '') IS NOT NULL
              AND NULLIF(v_day_cfg->>'end', '') IS NOT NULL
        THEN
            BEGIN
                v_win_start := (v_day_cfg->>'start')::TIME;
                v_win_end := (v_day_cfg->>'end')::TIME;
                IF v_start_ts < (p_date + v_win_start) OR v_end_ts > (p_date + v_win_end) THEN
                    RETURN jsonb_build_object('success', false, 'error', 'Selected time is outside the doctor''s working hours');
                END IF;
            EXCEPTION WHEN OTHERS THEN
                RETURN jsonb_build_object('success', false, 'error', 'Doctor working hours configuration is invalid');
            END;
        END IF;
    ELSIF NULLIF(v_clinic.booking_settings->>'start_time', '') IS NOT NULL
          AND NULLIF(v_clinic.booking_settings->>'end_time', '') IS NOT NULL
    THEN
        BEGIN
            v_win_start := (v_clinic.booking_settings->>'start_time')::TIME;
            v_win_end := (v_clinic.booking_settings->>'end_time')::TIME;
            IF v_start_ts < (p_date + v_win_start) OR v_end_ts > (p_date + v_win_end) THEN
                RETURN jsonb_build_object('success', false, 'error', 'Selected time is outside hospital booking hours');
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RETURN jsonb_build_object('success', false, 'error', 'Hospital booking hours configuration is invalid');
        END;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(v_clinic.id::TEXT || '|' || p_doctor_id::TEXT || '|' || p_date::TEXT, 0)
    );

    SELECT a.id INTO v_conflict_id
    FROM public.appointments a
    WHERE a.clinic_id = v_clinic.id
      AND a.doctor_id = p_doctor_id
      AND a.appointment_date = p_date
      AND a.status NOT IN ('cancelled', 'no-show')
      AND v_start_ts < ((a.appointment_date + a.appointment_time) + make_interval(mins => COALESCE(a.duration, 30)))
      AND (a.appointment_date + a.appointment_time) < v_end_ts
    LIMIT 1;

    IF v_conflict_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'That time slot is already booked. Please choose another time.');
    END IF;

    v_dial_code := regexp_replace(COALESCE(v_clinic.default_dial_code, ''), '\D', '', 'g');
    SELECT id INTO v_patient_id
    FROM public.patients
    WHERE clinic_id = v_clinic.id
      AND length(regexp_replace(COALESCE(phone, ''), '\D', '', 'g')) >= 7
      AND (
          regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = v_phone_digits
          OR (
              v_dial_code <> ''
              AND (
                  regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = v_dial_code || v_phone_digits
                  OR v_dial_code || regexp_replace(COALESCE(phone, ''), '\D', '', 'g') = v_phone_digits
              )
          )
      )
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

REVOKE EXECUTE ON FUNCTION public.create_public_booking(TEXT, UUID, TEXT, TEXT, TEXT, DATE, TIME, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_booking(TEXT, UUID, TEXT, TEXT, TEXT, DATE, TIME, INTEGER, TEXT) TO anon, authenticated;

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
    v_email TEXT;
    v_clinic_id UUID;
    v_specs TEXT[];
    v_clean_clinic TEXT := btrim(COALESCE(p_clinic_name, ''));
    v_clean_slug TEXT := btrim(COALESCE(p_slug, ''));
    v_clean_name TEXT := btrim(COALESCE(p_full_name, ''));
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
    END IF;

    IF length(v_clean_clinic) < 2 OR length(v_clean_clinic) > 150 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Hospital name must be between 2 and 150 characters');
    END IF;
    IF length(v_clean_slug) < 2 OR length(v_clean_slug) > 100 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Hospital slug is invalid');
    END IF;
    IF length(v_clean_name) < 2 OR length(v_clean_name) > 120 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Practitioner name must be between 2 and 120 characters');
    END IF;

    SELECT lower(trim(u.email))
    INTO v_email
    FROM auth.users u
    WHERE u.id = v_uid
      AND u.email IS NOT NULL;

    IF v_email IS NULL OR v_email = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Account email address is required');
    END IF;

    v_specs := CASE
        WHEN p_enabled_specialties IS NOT NULL AND array_length(p_enabled_specialties, 1) > 0
        THEN p_enabled_specialties
        ELSE ARRAY['general_medicine']::TEXT[]
    END;

    BEGIN
        INSERT INTO public.clinics (
            name, slug, address, phone, email, country_code, timezone, locale,
            currency, default_dial_code, tax_label, tax_number, enabled_specialties
        )
        VALUES (
            v_clean_clinic, v_clean_slug, NULLIF(btrim(COALESCE(p_clinic_address, '')), ''),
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
    EXCEPTION WHEN unique_violation THEN
        RETURN jsonb_build_object('success', false, 'error', 'Hospital slug is already in use; please try again');
    END;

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
        v_uid, v_email, v_clean_name, btrim(COALESCE(p_specialization, 'General Medicine')),
        v_specs[1], COALESCE(v_specs[2:], '{}'::TEXT[]),
        NULLIF(btrim(COALESCE(p_qualifications, '')), ''),
        NULLIF(btrim(COALESCE(p_license_number, '')), ''),
        NULLIF(btrim(COALESCE(p_licensing_body, '')), ''),
        v_clean_clinic, COALESCE(btrim(p_clinic_address), ''),
        NULLIF(btrim(COALESCE(p_phone, '')), ''),
        v_clinic_id, now()
    )
    ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(NULLIF(public.doctors.email, ''), EXCLUDED.email),
        full_name = COALESCE(NULLIF(public.doctors.full_name, ''), EXCLUDED.full_name),
        specialization = COALESCE(NULLIF(public.doctors.specialization, ''), EXCLUDED.specialization),
        qualifications = COALESCE(NULLIF(public.doctors.qualifications, ''), EXCLUDED.qualifications),
        license_number = COALESCE(NULLIF(public.doctors.license_number, ''), EXCLUDED.license_number),
        licensing_body = COALESCE(NULLIF(public.doctors.licensing_body, ''), EXCLUDED.licensing_body),
        phone = COALESCE(NULLIF(public.doctors.phone, ''), EXCLUDED.phone),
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
-- 6. Consent immutability & signature requirement
-- =============================================================================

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
    IF NEW.status = 'signed' AND (
        NULLIF(btrim(COALESCE(NEW.signature_data, '')), '') IS NULL
        OR NULLIF(btrim(COALESCE(NEW.signed_by_name, '')), '') IS NULL
    ) THEN
        RAISE EXCEPTION 'Consent forms cannot be marked signed without signature data and signer name.';
    END IF;
    RETURN NEW;
END;
$$;

-- =============================================================================
-- 7. Patient tenant/portal protection & verified portal linking
-- =============================================================================

CREATE OR REPLACE FUNCTION public.protect_patient_tenant_and_portal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_in_portal_link BOOLEAN := COALESCE(current_setting('app.in_portal_link', true), 'false') = 'true';
BEGIN
    IF v_uid IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.portal_user_id IS NOT NULL AND NOT v_in_portal_link THEN
            RAISE EXCEPTION 'Patient portal links can only be set through verified portal linking';
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.clinic_id IS NOT NULL AND NEW.clinic_id IS DISTINCT FROM OLD.clinic_id THEN
        RAISE EXCEPTION 'Cannot move a patient record to a different hospital';
    END IF;

    IF NEW.portal_user_id IS DISTINCT FROM OLD.portal_user_id AND NOT v_in_portal_link THEN
        IF NEW.portal_user_id IS NULL
           AND OLD.clinic_id IS NOT NULL
           AND public.has_clinic_role(OLD.clinic_id, ARRAY['clinic_owner', 'clinic_admin'])
        THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Patient portal links can only be set through verified portal linking';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.protect_patient_tenant_and_portal() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_patient_tenant_and_portal ON public.patients;
CREATE TRIGGER trg_protect_patient_tenant_and_portal
    BEFORE INSERT OR UPDATE ON public.patients
    FOR EACH ROW EXECUTE FUNCTION public.protect_patient_tenant_and_portal();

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

    PERFORM set_config('app.in_portal_link', 'true', true);

    UPDATE public.patients
    SET portal_user_id = v_uid
    WHERE portal_user_id IS NULL
      AND email IS NOT NULL
      AND lower(trim(email)) = v_email;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    PERFORM set_config('app.in_portal_link', 'false', true);
    RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.link_patient_portal_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_patient_portal_user() TO authenticated;

-- =============================================================================
-- 8. Prevent self-promotion via invitations & harden accept_clinic_invitation()
-- =============================================================================

CREATE OR REPLACE FUNCTION public.prevent_self_clinic_invitation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_actor_email TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.email IS NOT DISTINCT FROM OLD.email
       AND NEW.role IS NOT DISTINCT FROM OLD.role
       AND NEW.is_provider IS NOT DISTINCT FROM OLD.is_provider
       AND NEW.specialty_keys IS NOT DISTINCT FROM OLD.specialty_keys
    THEN
        RETURN NEW;
    END IF;

    IF public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner']) THEN
        RETURN NEW;
    END IF;

    SELECT lower(trim(u.email))
    INTO v_actor_email
    FROM auth.users u
    WHERE u.id = v_uid;

    IF v_actor_email IS NOT NULL AND lower(trim(NEW.email)) = v_actor_email THEN
        RAISE EXCEPTION 'Non-owners cannot invite themselves to change their role or permissions';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prevent_self_clinic_invitation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_self_clinic_invitation ON public.clinic_invitations;
CREATE TRIGGER trg_prevent_self_clinic_invitation
    BEFORE INSERT OR UPDATE ON public.clinic_invitations
    FOR EACH ROW EXECUTE FUNCTION public.prevent_self_clinic_invitation();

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
    v_existing RECORD;
    v_rows INTEGER := 0;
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
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in with the email address this invitation was sent to');
    END IF;
    IF v_inv.invited_by = v_uid AND NOT public.has_clinic_role(v_inv.clinic_id, ARRAY['clinic_owner']) THEN
        RETURN jsonb_build_object('success', false, 'error', 'You cannot accept an invitation that you created yourself');
    END IF;

    SELECT role, status INTO v_existing
    FROM public.clinic_memberships
    WHERE clinic_id = v_inv.clinic_id AND user_id = v_uid
    FOR UPDATE;

    IF v_existing.role = 'clinic_owner' THEN
        RETURN jsonb_build_object('success', false, 'error', 'You are already the owner of this hospital');
    END IF;
    IF v_existing.status = 'suspended' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Your membership in this hospital is suspended; contact an administrator');
    END IF;

    PERFORM set_config('app.in_accept_invite', 'true', true);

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
    WHERE clinic_memberships.role <> 'clinic_owner'
      AND clinic_memberships.status <> 'suspended';

    GET DIAGNOSTICS v_rows = ROW_COUNT;

    PERFORM set_config('app.in_accept_invite', 'false', true);

    IF v_rows = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Unable to update membership for this invitation');
    END IF;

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
-- 9. Backfill legacy paid/settled invoices where amount_paid defaulted to 0
-- =============================================================================

UPDATE public.invoices
SET amount_paid = total
WHERE lower(COALESCE(payment_status, status, '')) IN ('paid', 'settled')
  AND COALESCE(amount_paid, 0) = 0
  AND COALESCE(total, 0) > 0;
