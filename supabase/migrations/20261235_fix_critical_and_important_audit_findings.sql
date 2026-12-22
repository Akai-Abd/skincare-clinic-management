-- Phase 12 Follow-up Security & Correctness Fixes
-- Resolves remaining Critical & Important findings from complete review of df35cbe:
--   1. Extend trg_protect_patient_tenant_and_portal to BEFORE INSERT OR UPDATE so
--      patients.portal_user_id cannot be spoofed on INSERT.
--   2. Prevent non-owner self-promotion via self-created clinic invitations
--      (trigger on public.clinic_invitations + guard in accept_clinic_invitation).
--   3. Fix TOCTOU race in accept_clinic_invitation() with FOR UPDATE + ROW_COUNT check.
--   4. Check payment_status for cancelled/void/refunded in mark_invoice_paid_atomic().

-- =============================================================================
-- 1. CRITICAL #3: Block spoofed patients.portal_user_id on INSERT as well as UPDATE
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
    BEFORE INSERT OR UPDATE ON public.patients
    FOR EACH ROW EXECUTE FUNCTION public.protect_patient_tenant_and_portal();

-- =============================================================================
-- 2. IMPORTANT #3: Prevent non-owner self-promotion via clinic_invitations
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

    -- Allow marking accepted_at when no invitation target/privilege fields change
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

-- =============================================================================
-- 3. IMPORTANT #3 & #4: Harden accept_clinic_invitation() against self-invite
--    and concurrent suspension TOCTOU (FOR UPDATE + ROW_COUNT check)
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
        RETURN jsonb_build_object('success', false, 'error', 'You are already the owner of this clinic');
    END IF;
    IF v_existing.status = 'suspended' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Your membership in this clinic is suspended; contact an administrator');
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
-- 4. MINOR #4: Also check payment_status in mark_invoice_paid_atomic()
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

    SELECT id, patient_id, total, amount_paid, currency, status, payment_status, payment_method
    INTO v_inv
    FROM public.invoices
    WHERE id = p_invoice_id AND clinic_id = p_clinic_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invoice not found');
    END IF;

    IF lower(COALESCE(v_inv.status, '')) IN ('cancelled', 'void', 'refunded')
       OR lower(COALESCE(v_inv.payment_status, '')) IN ('cancelled', 'void', 'refunded')
    THEN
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
