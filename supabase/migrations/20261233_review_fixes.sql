-- Phase 10 Hardening Migration: Code Review Security, Integrity & Booking Fixes
-- Resolves critical/important issues found after 20261230..20261232:
--   1. Remove RLS-blind self-owner INSERT branch on clinic_memberships (cross-tenant takeover)
--   2. Protect clinic_memberships privilege fields (permissions_override, clinic_id, user_id, self-role/status)
--   3. Close clinic_id IS NULL early return in enforce_cross_tenant_fk_match(), check location_id & same-patient FKs,
--      and attach cross-tenant FK triggers to prescription_items and treatment_medicines
--   4. Block DELETE and id/created_at mutation on signed/amended encounters (trigger + split RLS)
--   5. Split treatments & invoices RLS DELETE policies; align treatments write roles with permissions.ts
--   6. Fix midnight TIME wraparound, NULL guards, and working_hours/booking_settings enforcement in booking RPCs;
--      add atomic reschedule_appointment_atomic RPC
--   7. Add atomic create_invoice_atomic RPC (invoice + items + optional payment row)
--   8. Harden accept_clinic_invitation (no email leak, don't reactivate suspended members) & create_clinic_and_onboard
--   9. Backfill legacy paid/settled invoices where amount_paid = 0
--  10. Ensure patient_results has RLS enabled if table exists on hosted DB

-- =============================================================================
-- 1. CRITICAL: Remove RLS-blind NOT EXISTS self-owner INSERT on clinic_memberships
--    Clinic creation runs exclusively via SECURITY DEFINER create_clinic_and_onboard().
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

-- Protect privilege-bearing membership columns from non-owner inserts & updates
CREATE OR REPLACE FUNCTION public.protect_membership_privilege_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_is_owner BOOLEAN;
BEGIN
    -- Allow privileged DB/service migrations & SECURITY DEFINER RPCs with no end-user JWT
    IF v_uid IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_is_owner := public.has_clinic_role(NEW.clinic_id, ARRAY['clinic_owner']);
        IF NOT v_is_owner AND COALESCE(NEW.permissions_override, '{}'::jsonb) <> '{}'::jsonb THEN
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
-- 2. CRITICAL: Harden enforce_cross_tenant_fk_match()
--    - Do NOT exit early when clinic_id IS NULL (blocks cross-tenant portal injection)
--    - Verify location_id belongs to same clinic
--    - Verify appointment_id, encounter_id, invoice_id, order_id, treatment_id,
--      pregnancy_id, and consent_form_id belong to same patient_id
--    - Add child-table triggers for prescription_items and treatment_medicines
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

-- Child table FK integrity: prescription_items.medicine_id must match prescription's clinic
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

-- Child table FK integrity: treatment_medicines.patient_id must match treatment's clinic & patient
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

-- Ensure RLS is enabled on legacy hosted patient_results if present
DO $$
BEGIN
    IF to_regclass('public.patient_results') IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.patient_results ENABLE ROW LEVEL SECURITY';
    END IF;
END $$;

-- =============================================================================
-- 3. CRITICAL: Block DELETE and id/created_at mutation on signed/amended encounters
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_signed_encounter_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status IN ('signed', 'amended') THEN
            RAISE EXCEPTION 'Signed or amended encounters are immutable and cannot be deleted.';
        END IF;
        RETURN OLD;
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
    END IF;

    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_encounters_immutable ON public.encounters;
CREATE TRIGGER trg_encounters_immutable
    BEFORE UPDATE OR DELETE ON public.encounters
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

-- =============================================================================
-- 4. IMPORTANT: Split treatments & invoices RLS policies by verb
-- =============================================================================

DROP POLICY IF EXISTS "Clinic clinical staff manage treatments" ON public.treatments;
DROP POLICY IF EXISTS "Clinic members read treatments" ON public.treatments;
DROP POLICY IF EXISTS "Clinical staff insert treatments" ON public.treatments;
DROP POLICY IF EXISTS "Clinical staff update treatments" ON public.treatments;
DROP POLICY IF EXISTS "Admins delete treatments" ON public.treatments;

CREATE POLICY "Clinic members read treatments"
    ON public.treatments FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinical staff insert treatments"
    ON public.treatments FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinical staff update treatments"
    ON public.treatments FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins delete treatments"
    ON public.treatments FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Clinic invoices access" ON public.invoices;
DROP POLICY IF EXISTS "Billing staff read invoices" ON public.invoices;
DROP POLICY IF EXISTS "Billing staff insert invoices" ON public.invoices;
DROP POLICY IF EXISTS "Billing staff update invoices" ON public.invoices;
DROP POLICY IF EXISTS "Admins delete invoices" ON public.invoices;

CREATE POLICY "Billing staff read invoices"
    ON public.invoices FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Billing staff insert invoices"
    ON public.invoices FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Billing staff update invoices"
    ON public.invoices FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins delete invoices"
    ON public.invoices FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

-- =============================================================================
-- 5. IMPORTANT: Fix midnight TIME wraparound, NULL guards & working-hours checks
--    in booking RPCs, and add atomic reschedule_appointment_atomic RPC.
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
        RETURN jsonb_build_object('success', false, 'error', 'Clinic not found');
    END IF;

    IF COALESCE((v_clinic.booking_settings->>'enabled')::BOOLEAN, true) = false THEN
        RETURN jsonb_build_object('success', false, 'error', 'Online booking is currently disabled for this clinic');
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

    -- Enforce doctor working_hours or clinic booking_settings time window when configured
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
                RETURN jsonb_build_object('success', false, 'error', 'Selected time is outside clinic booking hours');
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RETURN jsonb_build_object('success', false, 'error', 'Clinic booking hours configuration is invalid');
        END;
    END IF;

    -- Serialize concurrent bookings for the same clinic/doctor/date
    PERFORM pg_advisory_xact_lock(
        hashtextextended(v_clinic.id::TEXT || '|' || p_doctor_id::TEXT || '|' || p_date::TEXT, 0)
    );

    -- Timestamp-based overlap check avoids PostgreSQL TIME midnight wraparound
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

    -- Match existing patient by exact normalized digits or clinic default dial-code variant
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
    v_start_ts TIMESTAMP;
    v_end_ts TIMESTAMP;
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

    IF p_date IS NULL OR p_time IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Valid appointment date and time are required');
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

    v_start_ts := p_date + p_time;
    v_end_ts := v_start_ts + make_interval(mins => v_duration);

    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_clinic_id::TEXT || '|' || p_doctor_id::TEXT || '|' || p_date::TEXT, 0)
    );

    SELECT a.appointment_time INTO v_conflict_time
    FROM public.appointments a
    WHERE a.clinic_id = p_clinic_id
      AND a.doctor_id = p_doctor_id
      AND a.appointment_date = p_date
      AND a.status NOT IN ('cancelled', 'no-show')
      AND v_start_ts < ((a.appointment_date + a.appointment_time) + make_interval(mins => COALESCE(a.duration, 30)))
      AND (a.appointment_date + a.appointment_time) < v_end_ts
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

CREATE OR REPLACE FUNCTION public.reschedule_appointment_atomic(
    p_clinic_id UUID,
    p_appointment_id UUID,
    p_date DATE DEFAULT NULL,
    p_time TIME DEFAULT NULL,
    p_duration INTEGER DEFAULT NULL,
    p_updates JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_current RECORD;
    v_date DATE;
    v_time TIME;
    v_duration INTEGER;
    v_start_ts TIMESTAMP;
    v_end_ts TIMESTAMP;
    v_conflict_time TIME;
    v_next_status TEXT;
    v_slot_changed BOOLEAN;
    v_reactivating BOOLEAN;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'medical_assistant', 'receptionist']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to update appointments');
    END IF;

    SELECT id, doctor_id, appointment_date, appointment_time, duration, status
    INTO v_current
    FROM public.appointments
    WHERE id = p_appointment_id AND clinic_id = p_clinic_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Appointment not found');
    END IF;

    v_date := COALESCE(p_date, v_current.appointment_date);
    v_time := COALESCE(p_time, v_current.appointment_time);
    v_duration := GREATEST(5, LEAST(COALESCE(p_duration, v_current.duration, 30), 480));
    v_next_status := COALESCE(NULLIF(p_updates->>'status', ''), v_current.status);
    v_slot_changed := (
        v_date IS DISTINCT FROM v_current.appointment_date
        OR v_time IS DISTINCT FROM v_current.appointment_time
        OR v_duration IS DISTINCT FROM COALESCE(v_current.duration, 30)
    );
    v_reactivating := (
        v_current.status IN ('cancelled', 'no-show')
        AND v_next_status NOT IN ('cancelled', 'no-show')
    );

    IF v_next_status NOT IN ('cancelled', 'no-show') AND (v_slot_changed OR v_reactivating) THEN
        v_start_ts := v_date + v_time;
        v_end_ts := v_start_ts + make_interval(mins => v_duration);

        PERFORM pg_advisory_xact_lock(
            hashtextextended(p_clinic_id::TEXT || '|' || COALESCE(v_current.doctor_id::TEXT, '') || '|' || v_date::TEXT, 0)
        );

        SELECT a.appointment_time INTO v_conflict_time
        FROM public.appointments a
        WHERE a.clinic_id = p_clinic_id
          AND a.doctor_id = v_current.doctor_id
          AND a.appointment_date = v_date
          AND a.id <> p_appointment_id
          AND a.status NOT IN ('cancelled', 'no-show')
          AND v_start_ts < ((a.appointment_date + a.appointment_time) + make_interval(mins => COALESCE(a.duration, 30)))
          AND (a.appointment_date + a.appointment_time) < v_end_ts
        LIMIT 1;

        IF v_conflict_time IS NOT NULL THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Time slot overlaps with an existing appointment at ' || left(v_conflict_time::TEXT, 5)
            );
        END IF;
    END IF;

    UPDATE public.appointments
    SET appointment_date = v_date,
        appointment_time = v_time,
        duration = v_duration,
        status = v_next_status,
        type = CASE WHEN p_updates ? 'type' THEN p_updates->>'type' ELSE type END,
        notes = CASE WHEN p_updates ? 'notes' THEN p_updates->>'notes' ELSE notes END,
        room_label = CASE WHEN p_updates ? 'room_label' THEN p_updates->>'room_label' ELSE room_label END,
        cancellation_reason = CASE WHEN p_updates ? 'cancellation_reason' THEN p_updates->>'cancellation_reason' ELSE cancellation_reason END,
        checked_in_at = CASE WHEN p_updates ? 'checked_in_at' THEN (p_updates->>'checked_in_at')::TIMESTAMPTZ ELSE checked_in_at END,
        started_at = CASE WHEN p_updates ? 'started_at' THEN (p_updates->>'started_at')::TIMESTAMPTZ ELSE started_at END,
        completed_at = CASE WHEN p_updates ? 'completed_at' THEN (p_updates->>'completed_at')::TIMESTAMPTZ ELSE completed_at END,
        updated_at = now()
    WHERE id = p_appointment_id AND clinic_id = p_clinic_id;

    RETURN jsonb_build_object('success', true, 'id', p_appointment_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reschedule_appointment_atomic(UUID, UUID, DATE, TIME, INTEGER, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment_atomic(UUID, UUID, DATE, TIME, INTEGER, JSONB) TO authenticated;

-- =============================================================================
-- 6. IMPORTANT: Atomic invoice creation RPC (invoices + invoice_items + payments)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_invoice_atomic(
    p_clinic_id UUID,
    p_patient_id UUID,
    p_doctor_id UUID,
    p_invoice_number TEXT,
    p_currency TEXT,
    p_status TEXT,
    p_payment_method TEXT,
    p_notes TEXT,
    p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_item JSONB;
    v_qty NUMERIC;
    v_price NUMERIC;
    v_desc TEXT;
    v_subtotal NUMERIC := 0;
    v_invoice_id UUID;
    v_method TEXT;
    v_pay_method TEXT;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to create invoices');
    END IF;

    IF p_status NOT IN ('draft', 'pending', 'paid', 'cancelled') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid invoice status');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.patients
        WHERE id = p_patient_id AND clinic_id = p_clinic_id
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Patient does not belong to this clinic');
    END IF;

    IF p_doctor_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = p_clinic_id AND user_id = p_doctor_id AND status = 'active'
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Assigned provider is not an active member of this clinic');
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'At least one invoice item is required');
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_desc := btrim(COALESCE(v_item->>'description', ''));
        BEGIN
            v_qty := (v_item->>'quantity')::NUMERIC;
            v_price := (v_item->>'unit_price')::NUMERIC;
        EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
            RETURN jsonb_build_object('success', false, 'error', 'Invalid numeric value in invoice items');
        END;
        IF v_desc = '' OR v_qty IS NULL OR v_qty <= 0 OR v_price IS NULL OR v_price < 0 THEN
            RETURN jsonb_build_object('success', false, 'error', 'Invalid invoice item details');
        END IF;
        v_subtotal := v_subtotal + (v_qty * v_price);
    END LOOP;

    v_method := COALESCE(NULLIF(btrim(p_payment_method), ''), 'cash');
    INSERT INTO public.invoices (
        clinic_id, patient_id, doctor_id, invoice_number, currency,
        subtotal, total, amount_paid, status, payment_status, payment_method, notes
    )
    VALUES (
        p_clinic_id,
        p_patient_id,
        p_doctor_id,
        btrim(p_invoice_number),
        upper(COALESCE(NULLIF(btrim(p_currency), ''), 'INR')),
        v_subtotal,
        v_subtotal,
        CASE WHEN p_status = 'paid' THEN v_subtotal ELSE 0 END,
        p_status,
        CASE
            WHEN p_status = 'paid' THEN 'paid'
            WHEN p_status = 'cancelled' THEN 'cancelled'
            WHEN p_status = 'draft' THEN 'draft'
            ELSE 'pending'
        END,
        v_method,
        NULLIF(btrim(COALESCE(p_notes, '')), '')
    )
    RETURNING id INTO v_invoice_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_qty := (v_item->>'quantity')::NUMERIC;
        v_price := (v_item->>'unit_price')::NUMERIC;
        INSERT INTO public.invoice_items (
            invoice_id, description, quantity, unit_price, total
        )
        VALUES (
            v_invoice_id,
            btrim(v_item->>'description'),
            v_qty,
            v_price,
            v_qty * v_price
        );
    END LOOP;

    IF p_status = 'paid' AND v_subtotal > 0 THEN
        v_pay_method := CASE
            WHEN lower(v_method) IN ('cash', 'card', 'upi', 'bank_transfer', 'insurance', 'cheque', 'wallet')
                THEN lower(v_method)
            ELSE 'other'
        END;
        INSERT INTO public.payments (
            clinic_id, invoice_id, patient_id, amount, currency, method, recorded_by, notes
        )
        VALUES (
            p_clinic_id,
            v_invoice_id,
            p_patient_id,
            v_subtotal,
            upper(COALESCE(NULLIF(btrim(p_currency), ''), 'INR')),
            v_pay_method,
            v_uid,
            'Recorded on invoice creation'
        );
    END IF;

    RETURN jsonb_build_object('success', true, 'id', v_invoice_id, 'total', v_subtotal);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_invoice_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- =============================================================================
-- 7. IMPORTANT: Harden accept_clinic_invitation & create_clinic_and_onboard
-- =============================================================================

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
        -- Do not leak the invited email address to a mismatched signed-in account
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in with the email address this invitation was sent to');
    END IF;

    SELECT role, status INTO v_existing
    FROM public.clinic_memberships
    WHERE clinic_id = v_inv.clinic_id AND user_id = v_uid;

    IF v_existing.role = 'clinic_owner' THEN
        RETURN jsonb_build_object('success', false, 'error', 'You are already the owner of this clinic');
    END IF;
    IF v_existing.status = 'suspended' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Your membership in this clinic is suspended; contact an administrator');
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
    WHERE clinic_memberships.role <> 'clinic_owner'
      AND clinic_memberships.status <> 'suspended';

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
        RETURN jsonb_build_object('success', false, 'error', 'Clinic name must be between 2 and 150 characters');
    END IF;
    IF length(v_clean_slug) < 2 OR length(v_clean_slug) > 100 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Clinic slug is invalid');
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
        RETURN jsonb_build_object('success', false, 'error', 'Clinic slug is already in use; please try again');
    END;

    INSERT INTO public.clinic_memberships (
        clinic_id, user_id, role, is_provider, specialty_keys, status
    )
    VALUES (
        v_clinic_id, v_uid, 'clinic_owner', true, v_specs, 'active'
    );

    -- Preserve existing practitioner credentials/profile when creating an additional clinic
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
-- 8. Require signature metadata when transitioning a consent form to 'signed'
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
-- 9. Backfill legacy paid/settled invoices where amount_paid defaulted to 0
-- =============================================================================

UPDATE public.invoices
SET amount_paid = total
WHERE lower(COALESCE(payment_status, status, '')) IN ('paid', 'settled')
  AND COALESCE(amount_paid, 0) = 0
  AND COALESCE(total, 0) > 0;
