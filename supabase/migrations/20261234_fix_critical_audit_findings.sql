-- Phase 11 Critical Audit Fixes Migration
-- Resolves critical backend, RLS, RPC, and schema findings from full review of bc4d34b..dca980c:
--   1. Fix accept_clinic_invitation() <-> protect_membership_privilege_fields() regression
--      (existing non-owner / 'invited' members can accept invitations via guarded transaction-local GUC)
--   2. Protect public.patients.clinic_id (immutable when non-null) and portal_user_id (no hijacking via PostgREST)
--   3. Protect public.encounters.confidential_notes at the DB layer (column SELECT revocation + guarded RPC)
--      and enforce encounters:sign + signed_by=auth.uid() on INSERT & UPDATE
--   4. Lock create_prescription_atomic() against doctor impersonation (p_doctor_id = auth.uid() & provider role)
--   5. Reconcile public.treatments legacy/live columns (current_session, doctor_notes)
--   6. Add atomic mark_invoice_paid_atomic() RPC so InvoicePrintTemplate writes a payments ledger row

-- =============================================================================
-- 1. CRITICAL #1: Fix accept_clinic_invitation() <-> protect_membership_privilege_fields()
-- =============================================================================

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
    -- Allow privileged DB/service migrations & SECURITY DEFINER RPCs with no end-user JWT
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

    -- Permit this verified server-side invite transition through protect_membership_privilege_fields()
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

    PERFORM set_config('app.in_accept_invite', 'false', true);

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
-- 2. CRITICAL #2: Protect patients.clinic_id and patients.portal_user_id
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

    IF OLD.clinic_id IS NOT NULL AND NEW.clinic_id IS DISTINCT FROM OLD.clinic_id THEN
        RAISE EXCEPTION 'Cannot move a patient record to a different clinic';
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
    BEFORE UPDATE ON public.patients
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
-- 3. CRITICAL #3: Protect encounters.confidential_notes & signing integrity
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

    -- UPDATE path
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

-- Revoke direct SELECT on encounters.confidential_notes from client roles;
-- authorize reads exclusively through get_encounter_confidential_notes().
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
-- 4. CRITICAL #4: Lock create_prescription_atomic() against doctor impersonation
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
        RAISE EXCEPTION 'Prescribing provider is not an active prescribing provider in this clinic';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one prescription item is required';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.patients
        WHERE id = p_patient_id AND clinic_id = p_clinic_id
    ) THEN
        RAISE EXCEPTION 'Patient does not belong to this clinic';
    END IF;

    IF p_appointment_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.appointments
        WHERE id = p_appointment_id AND clinic_id = p_clinic_id AND patient_id = p_patient_id
    ) THEN
        RAISE EXCEPTION 'Appointment does not belong to this clinic and patient';
    END IF;

    IF p_encounter_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.encounters
        WHERE id = p_encounter_id AND clinic_id = p_clinic_id AND patient_id = p_patient_id
    ) THEN
        RAISE EXCEPTION 'Encounter does not belong to this clinic and patient';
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
            RAISE EXCEPTION 'Referenced medicine does not belong to this clinic';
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
-- 5. CRITICAL #5: Reconcile public.treatments columns (current_session, doctor_notes)
-- =============================================================================

ALTER TABLE public.treatments
    ADD COLUMN IF NOT EXISTS current_session INTEGER DEFAULT 1,
    ADD COLUMN IF NOT EXISTS doctor_notes TEXT;

UPDATE public.treatments
SET current_session = COALESCE(current_session, session_number, 1),
    doctor_notes = COALESCE(doctor_notes, notes)
WHERE current_session IS NULL OR (doctor_notes IS NULL AND notes IS NOT NULL);

-- =============================================================================
-- 6. CRITICAL #7 support: Atomic mark_invoice_paid_atomic() RPC
-- =============================================================================

CREATE OR REPLACE FUNCTION public.mark_invoice_paid_atomic(
    p_clinic_id UUID,
    p_invoice_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_inv RECORD;
    v_balance NUMERIC;
    v_pay_method TEXT;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to update invoices');
    END IF;

    SELECT id, patient_id, total, amount_paid, currency, status, payment_method
    INTO v_inv
    FROM public.invoices
    WHERE id = p_invoice_id AND clinic_id = p_clinic_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invoice not found');
    END IF;

    IF lower(COALESCE(v_inv.status, '')) IN ('cancelled', 'void', 'refunded') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Cannot mark a cancelled, void, or refunded invoice as paid');
    END IF;

    IF lower(COALESCE(v_inv.status, '')) = 'paid' THEN
        RETURN jsonb_build_object('success', true, 'id', v_inv.id, 'already_paid', true);
    END IF;

    v_balance := GREATEST(0, COALESCE(v_inv.total, 0) - COALESCE(v_inv.amount_paid, 0));

    UPDATE public.invoices
    SET status = 'paid',
        payment_status = 'paid',
        amount_paid = COALESCE(total, 0)
    WHERE id = v_inv.id AND clinic_id = p_clinic_id;

    IF v_balance > 0 THEN
        v_pay_method := CASE
            WHEN lower(COALESCE(v_inv.payment_method, '')) IN ('cash', 'card', 'upi', 'bank_transfer', 'insurance', 'cheque', 'wallet')
                THEN lower(v_inv.payment_method)
            ELSE 'other'
        END;
        INSERT INTO public.payments (
            clinic_id, invoice_id, patient_id, amount, currency, method, recorded_by, notes
        )
        VALUES (
            p_clinic_id,
            v_inv.id,
            v_inv.patient_id,
            v_balance,
            upper(COALESCE(NULLIF(btrim(v_inv.currency), ''), 'INR')),
            v_pay_method,
            v_uid,
            'Marked paid from invoice view'
        );
    END IF;

    RETURN jsonb_build_object('success', true, 'id', v_inv.id, 'paid_amount', v_balance);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mark_invoice_paid_atomic(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_invoice_paid_atomic(UUID, UUID) TO authenticated;
