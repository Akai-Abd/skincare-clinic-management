-- Align Postgres RLS policies and SECURITY DEFINER RPC role checks with src/lib/auth/permissions.ts
-- Fixes app-vs-DB mismatches and applies multi-doctor hospital defaults:
--   1. treatments INSERT/UPDATE: remove clinic_admin (keep clinical roles only)
--   2. appointments INSERT + create/reschedule_appointment_atomic: add nurse
--   3. inventory_movements SELECT: add nurse & accountant
--   4. encounter_addenda SELECT: add medical_assistant
--   5. communication_logs UPDATE: add medical_assistant
--   6. invoices INSERT/UPDATE + create_invoice_atomic + mark_invoice_paid_atomic: remove doctor (keeps SELECT via billing:read)
--   7. treatment_catalog write/delete: split SELECT from write/delete and remove doctor (keeps clinic_owner & clinic_admin)

-- 1. TREATMENTS: drop legacy FOR ALL policy (if present) and split into strict clinical write policies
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
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Clinical staff update treatments"
    ON public.treatments FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor', 'nurse']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins delete treatments"
    ON public.treatments FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

-- 2. APPOINTMENTS: allow nurse to insert appointments
DROP POLICY IF EXISTS "Clinic staff insert appointments" ON public.appointments;
CREATE POLICY "Clinic staff insert appointments"
    ON public.appointments FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE OR REPLACE FUNCTION public.create_appointment_atomic(
    p_clinic_id UUID,
    p_patient_id UUID,
    p_doctor_id UUID,
    p_date DATE,
    p_time TIME,
    p_duration INTEGER DEFAULT 30,
    p_type TEXT DEFAULT 'consultation',
    p_notes TEXT DEFAULT NULL,
    p_is_telehealth BOOLEAN DEFAULT FALSE,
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
        ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']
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
        RETURN jsonb_build_object('success', false, 'error', 'Patient does not belong to this hospital');
    END IF;

    IF p_doctor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = p_clinic_id AND user_id = p_doctor_id AND status = 'active' AND is_provider = true
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Assigned provider is not an active provider in this hospital');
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
        ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']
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

-- 3. INVENTORY MOVEMENTS: add nurse & accountant to SELECT
DROP POLICY IF EXISTS "Clinic inventory ledger read" ON public.inventory_movements;
CREATE POLICY "Clinic inventory ledger read"
    ON public.inventory_movements FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'pharmacist', 'accountant']));

-- 4. ENCOUNTER ADDENDA: allow medical_assistant to read alongside encounters:read
DROP POLICY IF EXISTS "Clinical staff read addenda" ON public.encounter_addenda;
CREATE POLICY "Clinical staff read addenda"
    ON public.encounter_addenda FOR SELECT
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']));

-- 5. COMMUNICATION LOGS: allow medical_assistant to update logs alongside patients:write
DROP POLICY IF EXISTS "Clinic members update communication logs" ON public.communication_logs;
CREATE POLICY "Clinic members update communication logs"
    ON public.communication_logs FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'receptionist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

-- 6. INVOICES: drop legacy FOR ALL policy (if present), split policies, remove doctor from writes/RPCs (keeps SELECT / billing:read)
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
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Billing staff update invoices"
    ON public.invoices FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins delete invoices"
    ON public.invoices FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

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
        ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']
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
        RETURN jsonb_build_object('success', false, 'error', 'Patient does not belong to this hospital');
    END IF;

    IF p_doctor_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = p_clinic_id AND user_id = p_doctor_id AND status = 'active'
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Assigned provider is not an active member of this hospital');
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
        ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']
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

-- 7. TREATMENT CATALOG: split SELECT from write/delete and restrict catalog management to owner/admin
DROP POLICY IF EXISTS "Clinic catalog access" ON public.treatment_catalog;
DROP POLICY IF EXISTS "Clinic members read treatment catalog" ON public.treatment_catalog;
DROP POLICY IF EXISTS "Admins manage treatment catalog insert" ON public.treatment_catalog;
DROP POLICY IF EXISTS "Admins manage treatment catalog update" ON public.treatment_catalog;
DROP POLICY IF EXISTS "Admins manage treatment catalog delete" ON public.treatment_catalog;

CREATE POLICY "Clinic members read treatment catalog"
    ON public.treatment_catalog FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins manage treatment catalog insert"
    ON public.treatment_catalog FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins manage treatment catalog update"
    ON public.treatment_catalog FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

CREATE POLICY "Admins manage treatment catalog delete"
    ON public.treatment_catalog FOR DELETE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );
