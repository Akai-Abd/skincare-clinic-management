-- Phase 3 operational hardening:
--   1. Split RLS on public.payments, public.patient_packages, and public.insurance_claims
--      to align with 20261238_align_rbac_defaults.sql & src/lib/auth/permissions.ts:
--        - doctor keeps read access (billing:read / clinic member), NO writes or deletes
--        - billing writes = ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']
--        - payments has NO UPDATE/DELETE RLS policies (append-only financial ledger via RLS)
--        - patient_packages & insurance_claims DELETE restricted to clinic_owner / clinic_admin
--   2. Re-attach enforce_cross_tenant_fk_match() trigger on payments, patient_packages,
--      insurance_claims, and inventory_movements, and ensure inventory_movements append-only trigger exists.
--   3. Add atomic SECURITY DEFINER RPCs:
--        - public.record_invoice_payment_atomic
--        - public.consume_patient_package_session_atomic
--        - public.record_inventory_movement_atomic

-- =============================================================================
-- 1. PAYMENTS: split RLS (doctor read-only; append-only via RLS — no UPDATE/DELETE policies)
-- =============================================================================
DROP POLICY IF EXISTS "Clinic finance access payments" ON public.payments;
DROP POLICY IF EXISTS "Billing staff read payments" ON public.payments;
DROP POLICY IF EXISTS "Billing staff insert payments" ON public.payments;

CREATE POLICY "Billing staff read payments"
    ON public.payments FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']));

CREATE POLICY "Billing staff insert payments"
    ON public.payments FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']));

-- =============================================================================
-- 2. PATIENT PACKAGES: split RLS (clinic members read; billing writes excl. doctor; owner/admin delete)
-- =============================================================================
DROP POLICY IF EXISTS "Clinic access patient packages" ON public.patient_packages;
DROP POLICY IF EXISTS "Clinic members read patient packages" ON public.patient_packages;
DROP POLICY IF EXISTS "Billing staff insert patient packages" ON public.patient_packages;
DROP POLICY IF EXISTS "Billing staff update patient packages" ON public.patient_packages;
DROP POLICY IF EXISTS "Admins delete patient packages" ON public.patient_packages;

CREATE POLICY "Clinic members read patient packages"
    ON public.patient_packages FOR SELECT
    USING (public.is_clinic_member(clinic_id));

CREATE POLICY "Billing staff insert patient packages"
    ON public.patient_packages FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']));

CREATE POLICY "Billing staff update patient packages"
    ON public.patient_packages FOR UPDATE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']));

CREATE POLICY "Admins delete patient packages"
    ON public.patient_packages FOR DELETE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

-- =============================================================================
-- 3. INSURANCE CLAIMS: split RLS (billing:read incl. doctor; billing:write excl. doctor; owner/admin delete)
-- =============================================================================
DROP POLICY IF EXISTS "Clinic finance access claims" ON public.insurance_claims;
DROP POLICY IF EXISTS "Billing staff read insurance claims" ON public.insurance_claims;
DROP POLICY IF EXISTS "Billing staff insert insurance claims" ON public.insurance_claims;
DROP POLICY IF EXISTS "Billing staff update insurance claims" ON public.insurance_claims;
DROP POLICY IF EXISTS "Admins delete insurance claims" ON public.insurance_claims;

CREATE POLICY "Billing staff read insurance claims"
    ON public.insurance_claims FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']));

CREATE POLICY "Billing staff insert insurance claims"
    ON public.insurance_claims FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']));

CREATE POLICY "Billing staff update insurance claims"
    ON public.insurance_claims FOR UPDATE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']));

CREATE POLICY "Admins delete insurance claims"
    ON public.insurance_claims FOR DELETE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

-- =============================================================================
-- 4. Cross-tenant FK integrity triggers & append-only inventory ledger verification
-- =============================================================================
DROP TRIGGER IF EXISTS trg_tenant_fk_match ON public.payments;
CREATE TRIGGER trg_tenant_fk_match
    BEFORE INSERT OR UPDATE ON public.payments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_fk_match();

DROP TRIGGER IF EXISTS trg_tenant_fk_match ON public.patient_packages;
CREATE TRIGGER trg_tenant_fk_match
    BEFORE INSERT OR UPDATE ON public.patient_packages
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_fk_match();

DROP TRIGGER IF EXISTS trg_tenant_fk_match ON public.insurance_claims;
CREATE TRIGGER trg_tenant_fk_match
    BEFORE INSERT OR UPDATE ON public.insurance_claims
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_fk_match();

DROP TRIGGER IF EXISTS trg_tenant_fk_match ON public.inventory_movements;
CREATE TRIGGER trg_tenant_fk_match
    BEFORE INSERT OR UPDATE ON public.inventory_movements
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_fk_match();

-- trg_inventory_movements_immutable is created in 20261231_important_hardening.sql; ensure it exists.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = 'inventory_movements'
          AND t.tgname = 'trg_inventory_movements_immutable'
          AND NOT t.tgisinternal
    ) THEN
        CREATE TRIGGER trg_inventory_movements_immutable
            BEFORE UPDATE OR DELETE ON public.inventory_movements
            FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();
    END IF;
END $$;

-- =============================================================================
-- 5. Atomic RPC: record_invoice_payment_atomic
-- =============================================================================
CREATE OR REPLACE FUNCTION public.record_invoice_payment_atomic(
    p_clinic_id UUID,
    p_invoice_id UUID,
    p_amount NUMERIC,
    p_method TEXT,
    p_reference TEXT DEFAULT NULL,
    p_is_refund BOOLEAN DEFAULT FALSE,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_inv RECORD;
    v_method TEXT := lower(btrim(COALESCE(p_method, '')));
    v_is_refund BOOLEAN := COALESCE(p_is_refund, false);
    v_total NUMERIC;
    v_current_paid NUMERIC;
    v_balance NUMERIC;
    v_signed_amount NUMERIC;
    v_new_paid NUMERIC;
    v_next_status TEXT;
    v_payment_id UUID;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to record payments');
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 OR p_amount = 'NaN'::NUMERIC OR p_amount = 'Infinity'::NUMERIC THEN
        RETURN jsonb_build_object('success', false, 'error', 'Payment amount must be greater than zero');
    END IF;

    IF v_method NOT IN ('cash', 'card', 'upi', 'bank_transfer', 'insurance', 'cheque', 'wallet', 'other') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid payment method');
    END IF;

    SELECT id, patient_id, total, amount_paid, currency, status, payment_status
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
        RETURN jsonb_build_object('success', false, 'error', 'Cannot record a payment or refund on a cancelled, void, or refunded invoice');
    END IF;

    v_total := COALESCE(v_inv.total, 0);
    v_current_paid := COALESCE(v_inv.amount_paid, 0);

    IF v_is_refund THEN
        IF p_amount > v_current_paid THEN
            RETURN jsonb_build_object('success', false, 'error', 'Refund amount exceeds amount paid');
        END IF;
        v_signed_amount := -p_amount;
        v_new_paid := v_current_paid - p_amount;
    ELSE
        v_balance := GREATEST(0, v_total - v_current_paid);
        IF p_amount > v_balance THEN
            RETURN jsonb_build_object('success', false, 'error', 'Payment amount exceeds remaining invoice balance');
        END IF;
        v_signed_amount := p_amount;
        v_new_paid := v_current_paid + p_amount;
    END IF;

    IF v_new_paid >= v_total AND v_total > 0 THEN
        v_next_status := 'paid';
    ELSIF v_new_paid > 0 THEN
        v_next_status := 'partial';
    ELSE
        v_next_status := 'pending';
    END IF;

    INSERT INTO public.payments (
        clinic_id, invoice_id, patient_id, amount, currency,
        method, reference, is_refund, notes, recorded_by
    )
    VALUES (
        p_clinic_id,
        v_inv.id,
        v_inv.patient_id,
        v_signed_amount,
        upper(COALESCE(NULLIF(btrim(v_inv.currency), ''), 'INR')),
        v_method,
        NULLIF(btrim(COALESCE(p_reference, '')), ''),
        v_is_refund,
        NULLIF(btrim(COALESCE(p_notes, '')), ''),
        v_uid
    )
    RETURNING id INTO v_payment_id;

    UPDATE public.invoices
    SET amount_paid = v_new_paid,
        status = v_next_status,
        payment_status = v_next_status,
        payment_method = CASE WHEN v_is_refund THEN payment_method ELSE v_method END
    WHERE id = v_inv.id AND clinic_id = p_clinic_id;

    RETURN jsonb_build_object(
        'success', true,
        'payment_id', v_payment_id,
        'invoice_id', v_inv.id,
        'amount', v_signed_amount,
        'is_refund', v_is_refund,
        'amount_paid', v_new_paid,
        'balance_due', GREATEST(0, v_total - v_new_paid),
        'status', v_next_status,
        'payment_status', v_next_status
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_invoice_payment_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_invoice_payment_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;

-- =============================================================================
-- 6. Atomic RPC: consume_patient_package_session_atomic
-- =============================================================================
CREATE OR REPLACE FUNCTION public.consume_patient_package_session_atomic(
    p_clinic_id UUID,
    p_patient_package_id UUID,
    p_delta INTEGER DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pkg RECORD;
    v_next_used BIGINT;
    v_next_status TEXT;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to update patient packages');
    END IF;

    IF p_delta IS NULL OR p_delta = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Session delta must be non-zero');
    END IF;

    SELECT id, sessions_total, sessions_used, status, expires_at
    INTO v_pkg
    FROM public.patient_packages
    WHERE id = p_patient_package_id AND clinic_id = p_clinic_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Patient package not found');
    END IF;

    IF v_pkg.status <> 'active' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Package is not active');
    END IF;

    IF v_pkg.expires_at IS NOT NULL AND v_pkg.expires_at < CURRENT_DATE THEN
        RETURN jsonb_build_object('success', false, 'error', 'Package has expired');
    END IF;

    v_next_used := v_pkg.sessions_used::BIGINT + p_delta::BIGINT;
    IF v_next_used < 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Used sessions cannot be negative');
    END IF;

    IF v_next_used > v_pkg.sessions_total::BIGINT THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient remaining package sessions');
    END IF;

    v_next_status := CASE WHEN v_next_used = v_pkg.sessions_total::BIGINT THEN 'completed' ELSE 'active' END;

    UPDATE public.patient_packages
    SET sessions_used = v_next_used::INTEGER,
        status = v_next_status
    WHERE id = v_pkg.id AND clinic_id = p_clinic_id;

    RETURN jsonb_build_object(
        'success', true,
        'id', v_pkg.id,
        'sessions_total', v_pkg.sessions_total,
        'sessions_used', v_next_used::INTEGER,
        'sessions_remaining', v_pkg.sessions_total - v_next_used::INTEGER,
        'status', v_next_status
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_patient_package_session_atomic(UUID, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_patient_package_session_atomic(UUID, UUID, INTEGER) TO authenticated;

-- =============================================================================
-- 7. Atomic RPC: record_inventory_movement_atomic
-- =============================================================================
CREATE OR REPLACE FUNCTION public.record_inventory_movement_atomic(
    p_clinic_id UUID,
    p_medicine_id UUID,
    p_movement_type TEXT,
    p_quantity_delta INTEGER,
    p_batch_number TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_reference_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_movement_type TEXT := lower(btrim(COALESCE(p_movement_type, '')));
    v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
    v_med RECORD;
    v_next_stock BIGINT;
    v_movement_id UUID;
BEGIN
    IF NOT public.has_clinic_role(
        p_clinic_id,
        ARRAY['clinic_owner', 'clinic_admin', 'pharmacist']
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient permissions to modify inventory');
    END IF;

    IF v_movement_type NOT IN ('restock', 'dispense', 'adjustment', 'expired', 'return') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid inventory movement type');
    END IF;

    IF p_quantity_delta IS NULL OR p_quantity_delta = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Quantity delta must be non-zero');
    END IF;

    IF v_movement_type IN ('restock', 'return') AND p_quantity_delta <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Restock and return movements must have a positive quantity');
    END IF;

    IF v_movement_type IN ('dispense', 'expired') AND p_quantity_delta >= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Dispense and expired movements must have a negative quantity');
    END IF;

    IF v_movement_type = 'adjustment' AND v_reason IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'A reason is required for stock adjustments');
    END IF;

    SELECT id, stock
    INTO v_med
    FROM public.medicine_catalog
    WHERE id = p_medicine_id AND clinic_id = p_clinic_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Medicine not found');
    END IF;

    v_next_stock := COALESCE(v_med.stock, 0)::BIGINT + p_quantity_delta::BIGINT;
    IF v_next_stock < 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Insufficient stock for this movement');
    END IF;

    IF v_next_stock > 2147483647 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Stock quantity exceeds supported maximum');
    END IF;

    INSERT INTO public.inventory_movements (
        clinic_id, medicine_id, movement_type, quantity_delta,
        batch_number, reason, reference_id, actor_user_id
    )
    VALUES (
        p_clinic_id,
        v_med.id,
        v_movement_type,
        p_quantity_delta,
        NULLIF(btrim(COALESCE(p_batch_number, '')), ''),
        v_reason,
        p_reference_id,
        v_uid
    )
    RETURNING id INTO v_movement_id;

    UPDATE public.medicine_catalog
    SET stock = v_next_stock::INTEGER,
        updated_at = now()
    WHERE id = v_med.id AND clinic_id = p_clinic_id;

    RETURN jsonb_build_object(
        'success', true,
        'movement_id', v_movement_id,
        'medicine_id', v_med.id,
        'previous_stock', COALESCE(v_med.stock, 0),
        'stock', v_next_stock::INTEGER
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_inventory_movement_atomic(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_inventory_movement_atomic(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, UUID) TO authenticated;
