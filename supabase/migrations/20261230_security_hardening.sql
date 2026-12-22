-- Phase 8 Hardening Migration: Fix Critical Security, RLS, Immutability, Integrity & Storage Gaps
-- Idempotent migration safe to apply on top of 20261223..20261229.

-- =============================================================================
-- 1. CRITICAL #1: Fix cross-tenant RLS write/read bypass on core tables
--    Legacy doctor_id fallback MUST require clinic_id IS NULL.
-- =============================================================================

DROP POLICY IF EXISTS "Doctors can view and modify their own patients" ON public.patients;
DROP POLICY IF EXISTS "Clinic members access patients" ON public.patients;
CREATE POLICY "Clinic members access patients"
    ON public.patients FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can manage appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clinic members access appointments" ON public.appointments;
CREATE POLICY "Clinic members access appointments"
    ON public.appointments FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can manage treatments" ON public.treatments;
DROP POLICY IF EXISTS "Clinic clinical staff manage treatments" ON public.treatments;
CREATE POLICY "Clinic clinical staff manage treatments"
    ON public.treatments FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Clinic members read prescriptions" ON public.prescriptions;
CREATE POLICY "Clinic members read prescriptions"
    ON public.prescriptions FOR SELECT
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'pharmacist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Providers write prescriptions" ON public.prescriptions;
CREATE POLICY "Providers write prescriptions"
    ON public.prescriptions FOR INSERT
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Providers update prescriptions" ON public.prescriptions;
CREATE POLICY "Providers update prescriptions"
    ON public.prescriptions FOR UPDATE
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'doctor']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can manage treatment catalog" ON public.treatment_catalog;
DROP POLICY IF EXISTS "Clinic catalog access" ON public.treatment_catalog;
CREATE POLICY "Clinic catalog access"
    ON public.treatment_catalog FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can delete medicine catalog" ON public.medicine_catalog;
DROP POLICY IF EXISTS "Doctors can insert medicine catalog" ON public.medicine_catalog;
DROP POLICY IF EXISTS "Doctors can update medicine catalog" ON public.medicine_catalog;
DROP POLICY IF EXISTS "Clinic medicine catalog access" ON public.medicine_catalog;
CREATE POLICY "Clinic medicine catalog access"
    ON public.medicine_catalog FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'pharmacist']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can manage prescription templates" ON public.prescription_templates;
DROP POLICY IF EXISTS "Clinic rx templates access" ON public.prescription_templates;
CREATE POLICY "Clinic rx templates access"
    ON public.prescription_templates FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can manage invoices" ON public.invoices;
DROP POLICY IF EXISTS "Clinic invoices access" ON public.invoices;
CREATE POLICY "Clinic invoices access"
    ON public.invoices FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Doctors can manage communication logs" ON public.communication_logs;
DROP POLICY IF EXISTS "Clinic communications access" ON public.communication_logs;
CREATE POLICY "Clinic communications access"
    ON public.communication_logs FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "Clinic consent forms access" ON public.consent_forms;
CREATE POLICY "Clinic consent forms access"
    ON public.consent_forms FOR ALL
    USING (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        (clinic_id IS NOT NULL AND public.is_clinic_member(clinic_id))
        OR (clinic_id IS NULL AND doctor_id = (SELECT auth.uid()))
    );

DO $$
BEGIN
    IF to_regclass('public.patient_results') IS NOT NULL THEN
        EXECUTE 'DROP POLICY IF EXISTS "Doctors can manage results" ON public.patient_results';
        EXECUTE 'DROP POLICY IF EXISTS "Clinic members access patient_results" ON public.patient_results';
        EXECUTE $policy$
            CREATE POLICY "Clinic members access patient_results"
                ON public.patient_results FOR ALL
                USING (
                    EXISTS (
                        SELECT 1 FROM public.patients p
                        WHERE p.id = patient_results.patient_id
                          AND (
                              (p.clinic_id IS NOT NULL AND public.is_clinic_member(p.clinic_id))
                              OR (p.clinic_id IS NULL AND p.doctor_id = (SELECT auth.uid()))
                          )
                    )
                )
                WITH CHECK (
                    EXISTS (
                        SELECT 1 FROM public.patients p
                        WHERE p.id = patient_results.patient_id
                          AND (
                              (p.clinic_id IS NOT NULL AND public.has_clinic_role(p.clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
                              OR (p.clinic_id IS NULL AND p.doctor_id = (SELECT auth.uid()))
                          )
                    )
                )
        $policy$;
    END IF;
END $$;

-- =============================================================================
-- 2. CRITICAL #2: Block clinic_admin -> clinic_owner privilege escalation
--    & protect the last active clinic_owner.
-- =============================================================================

DROP POLICY IF EXISTS "Users create own owner membership or admins invite" ON public.clinic_memberships;
CREATE POLICY "Users create own owner membership or admins invite"
    ON public.clinic_memberships FOR INSERT
    WITH CHECK (
        (user_id = (SELECT auth.uid()) AND role = 'clinic_owner'
            AND NOT EXISTS (SELECT 1 FROM public.clinic_memberships m WHERE m.clinic_id = clinic_memberships.clinic_id))
        OR public.has_clinic_role(clinic_id, ARRAY['clinic_owner'])
        OR (public.has_clinic_role(clinic_id, ARRAY['clinic_admin']) AND role <> 'clinic_owner')
    );

DROP POLICY IF EXISTS "Admins update memberships" ON public.clinic_memberships;
CREATE POLICY "Admins update memberships"
    ON public.clinic_memberships FOR UPDATE
    USING (
        public.has_clinic_role(clinic_id, ARRAY['clinic_owner'])
        OR (public.has_clinic_role(clinic_id, ARRAY['clinic_admin']) AND role <> 'clinic_owner')
    )
    WITH CHECK (
        public.has_clinic_role(clinic_id, ARRAY['clinic_owner'])
        OR (public.has_clinic_role(clinic_id, ARRAY['clinic_admin']) AND role <> 'clinic_owner')
    );

DROP POLICY IF EXISTS "Admins remove memberships" ON public.clinic_memberships;
CREATE POLICY "Admins remove memberships"
    ON public.clinic_memberships FOR DELETE
    USING (
        public.has_clinic_role(clinic_id, ARRAY['clinic_owner'])
        OR (public.has_clinic_role(clinic_id, ARRAY['clinic_admin']) AND role <> 'clinic_owner')
    );

CREATE OR REPLACE FUNCTION public.protect_last_clinic_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_other_owners INTEGER;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.role = 'clinic_owner' AND OLD.status = 'active'
           AND EXISTS (SELECT 1 FROM public.clinics c WHERE c.id = OLD.clinic_id) THEN
            SELECT COUNT(*) INTO v_other_owners
            FROM public.clinic_memberships
            WHERE clinic_id = OLD.clinic_id
              AND id <> OLD.id
              AND role = 'clinic_owner'
              AND status = 'active';
            IF v_other_owners = 0 THEN
                RAISE EXCEPTION 'Cannot remove the last active clinic owner';
            END IF;
        END IF;
        RETURN OLD;
    END IF;

    IF OLD.role = 'clinic_owner' AND OLD.status = 'active'
       AND (NEW.role <> 'clinic_owner' OR NEW.status <> 'active' OR NEW.clinic_id <> OLD.clinic_id) THEN
        SELECT COUNT(*) INTO v_other_owners
        FROM public.clinic_memberships
        WHERE clinic_id = OLD.clinic_id
          AND id <> OLD.id
          AND role = 'clinic_owner'
          AND status = 'active';
        IF v_other_owners = 0 THEN
            RAISE EXCEPTION 'Cannot demote or suspend the last active clinic owner';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_last_clinic_owner ON public.clinic_memberships;
CREATE TRIGGER trg_protect_last_clinic_owner
    BEFORE UPDATE OR DELETE ON public.clinic_memberships
    FOR EACH ROW EXECUTE FUNCTION public.protect_last_clinic_owner();

-- =============================================================================
-- 3. CRITICAL #3: Make signed/amended encounters strictly immutable
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_signed_encounter_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF OLD.status IN ('signed', 'amended') THEN
        IF (OLD.status = 'signed' AND NEW.status NOT IN ('signed', 'amended'))
           OR (OLD.status = 'amended' AND NEW.status <> 'amended') THEN
            RAISE EXCEPTION 'Signed or amended encounters cannot revert to an editable status.';
        END IF;

        IF NEW.clinic_id IS DISTINCT FROM OLD.clinic_id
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

-- =============================================================================
-- 4. CRITICAL #4: Enable RLS & add clinic-scoped + portal-owner policies on
--    prescription_items, invoice_items, and treatment_medicines
-- =============================================================================

ALTER TABLE public.prescription_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.treatment_medicines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Doctors can manage own prescription_items" ON public.prescription_items;
DROP POLICY IF EXISTS "Clinic staff read prescription_items" ON public.prescription_items;
DROP POLICY IF EXISTS "Providers manage prescription_items" ON public.prescription_items;
DROP POLICY IF EXISTS "Portal patient reads own prescription_items" ON public.prescription_items;

CREATE POLICY "Clinic staff read prescription_items"
    ON public.prescription_items FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.prescriptions p
            WHERE p.id = prescription_items.prescription_id
              AND (
                  (p.clinic_id IS NOT NULL AND public.has_clinic_role(p.clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant', 'pharmacist']))
                  OR (p.clinic_id IS NULL AND p.doctor_id = (SELECT auth.uid()))
              )
        )
    );

CREATE POLICY "Providers manage prescription_items"
    ON public.prescription_items FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.prescriptions p
            WHERE p.id = prescription_items.prescription_id
              AND (
                  (p.clinic_id IS NOT NULL AND public.has_clinic_role(p.clinic_id, ARRAY['clinic_owner', 'doctor']))
                  OR (p.clinic_id IS NULL AND p.doctor_id = (SELECT auth.uid()))
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.prescriptions p
            WHERE p.id = prescription_items.prescription_id
              AND (
                  (p.clinic_id IS NOT NULL AND public.has_clinic_role(p.clinic_id, ARRAY['clinic_owner', 'doctor']))
                  OR (p.clinic_id IS NULL AND p.doctor_id = (SELECT auth.uid()))
              )
        )
    );

CREATE POLICY "Portal patient reads own prescription_items"
    ON public.prescription_items FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.prescriptions p
            WHERE p.id = prescription_items.prescription_id
              AND public.is_portal_patient_owner(p.patient_id)
        )
    );

DROP POLICY IF EXISTS "Doctors can manage own invoice_items" ON public.invoice_items;
DROP POLICY IF EXISTS "Clinic finance manage invoice_items" ON public.invoice_items;
DROP POLICY IF EXISTS "Portal patient reads own invoice_items" ON public.invoice_items;

CREATE POLICY "Clinic finance manage invoice_items"
    ON public.invoice_items FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.invoices i
            WHERE i.id = invoice_items.invoice_id
              AND (
                  (i.clinic_id IS NOT NULL AND public.has_clinic_role(i.clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
                  OR (i.clinic_id IS NULL AND i.doctor_id = (SELECT auth.uid()))
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.invoices i
            WHERE i.id = invoice_items.invoice_id
              AND (
                  (i.clinic_id IS NOT NULL AND public.has_clinic_role(i.clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
                  OR (i.clinic_id IS NULL AND i.doctor_id = (SELECT auth.uid()))
              )
        )
    );

CREATE POLICY "Portal patient reads own invoice_items"
    ON public.invoice_items FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.invoices i
            WHERE i.id = invoice_items.invoice_id
              AND public.is_portal_patient_owner(i.patient_id)
        )
    );

DROP POLICY IF EXISTS "Authenticated staff access treatment_medicines" ON public.treatment_medicines;
DROP POLICY IF EXISTS "Doctors manage own treatment medicines" ON public.treatment_medicines;
DROP POLICY IF EXISTS "Doctors can manage medicines" ON public.treatment_medicines;
DROP POLICY IF EXISTS "Clinic members read treatment_medicines" ON public.treatment_medicines;
DROP POLICY IF EXISTS "Clinical staff manage treatment_medicines" ON public.treatment_medicines;

CREATE POLICY "Clinic members read treatment_medicines"
    ON public.treatment_medicines FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.treatments t
            WHERE t.id = treatment_medicines.treatment_id
              AND (
                  (t.clinic_id IS NOT NULL AND public.is_clinic_member(t.clinic_id))
                  OR (t.clinic_id IS NULL AND t.doctor_id = (SELECT auth.uid()))
              )
        )
    );

CREATE POLICY "Clinical staff manage treatment_medicines"
    ON public.treatment_medicines FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.treatments t
            WHERE t.id = treatment_medicines.treatment_id
              AND (
                  (t.clinic_id IS NOT NULL AND public.has_clinic_role(t.clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
                  OR (t.clinic_id IS NULL AND t.doctor_id = (SELECT auth.uid()))
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.treatments t
            WHERE t.id = treatment_medicines.treatment_id
              AND (
                  (t.clinic_id IS NOT NULL AND public.has_clinic_role(t.clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'medical_assistant']))
                  OR (t.clinic_id IS NULL AND t.doctor_id = (SELECT auth.uid()))
              )
        )
    );

-- =============================================================================
-- 5. CRITICAL #5: Cross-clinic referential integrity checks
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_cross_tenant_fk_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clinic_id UUID;
    v_row JSONB := to_jsonb(NEW);
    v_ref_clinic UUID;
BEGIN
    v_clinic_id := NULLIF(v_row->>'clinic_id', '')::UUID;
    IF v_clinic_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF v_row ? 'patient_id' AND NULLIF(v_row->>'patient_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.patients WHERE id = (v_row->>'patient_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Patient does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'encounter_id' AND NULLIF(v_row->>'encounter_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.encounters WHERE id = (v_row->>'encounter_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Encounter does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'appointment_id' AND NULLIF(v_row->>'appointment_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.appointments WHERE id = (v_row->>'appointment_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Appointment does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'order_id' AND NULLIF(v_row->>'order_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.diagnostic_orders WHERE id = (v_row->>'order_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Diagnostic order does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'treatment_id' AND NULLIF(v_row->>'treatment_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.treatments WHERE id = (v_row->>'treatment_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Treatment does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'pregnancy_id' AND NULLIF(v_row->>'pregnancy_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.pregnancies WHERE id = (v_row->>'pregnancy_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Pregnancy record does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'invoice_id' AND NULLIF(v_row->>'invoice_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.invoices WHERE id = (v_row->>'invoice_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Invoice does not belong to this clinic';
        END IF;
    END IF;

    IF v_row ? 'consent_form_id' AND NULLIF(v_row->>'consent_form_id', '') IS NOT NULL THEN
        SELECT clinic_id INTO v_ref_clinic FROM public.consent_forms WHERE id = (v_row->>'consent_form_id')::UUID;
        IF v_ref_clinic IS DISTINCT FROM v_clinic_id THEN
            RAISE EXCEPTION 'Consent form does not belong to this clinic';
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

DO $$
DECLARE
    tbl TEXT;
    target_tables TEXT[] := ARRAY[
        'appointments',
        'treatments',
        'prescriptions',
        'invoices',
        'communication_logs',
        'consent_forms',
        'encounters',
        'encounter_addenda',
        'patient_vitals',
        'patient_allergies',
        'patient_conditions',
        'diagnostic_orders',
        'diagnostic_results',
        'clinical_attachments',
        'referrals',
        'medical_certificates',
        'follow_up_recalls',
        'dental_chart_entries',
        'immunizations',
        'pregnancies',
        'anc_visits',
        'payments',
        'patient_packages',
        'insurance_claims',
        'inventory_movements',
        'consent_signing_tokens'
    ];
BEGIN
    FOREACH tbl IN ARRAY target_tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = tbl
        ) THEN
            EXECUTE format('DROP TRIGGER IF EXISTS trg_tenant_fk_match ON public.%I', tbl);
            EXECUTE format(
                'CREATE TRIGGER trg_tenant_fk_match BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_cross_tenant_fk_match()',
                tbl
            );
        END IF;
    END LOOP;
END $$;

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
    v_medicine_id UUID;
BEGIN
    IF NOT public.has_clinic_role(p_clinic_id, ARRAY['clinic_owner', 'doctor']) THEN
        RAISE EXCEPTION 'Insufficient permissions to issue prescriptions';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.patients
        WHERE id = p_patient_id AND clinic_id = p_clinic_id
    ) THEN
        RAISE EXCEPTION 'Patient does not belong to this clinic';
    END IF;

    IF p_doctor_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.clinic_memberships
        WHERE clinic_id = p_clinic_id AND user_id = p_doctor_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Prescribing provider is not an active member of this clinic';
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

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb))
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
            COALESCE(NULLIF(v_item->>'medicine_name', ''), 'Medication'),
            COALESCE(v_item->>'dosage', ''),
            COALESCE(v_item->>'frequency', ''),
            COALESCE(v_item->>'duration', ''),
            NULLIF(v_item->>'route', ''),
            CASE
                WHEN jsonb_typeof(v_item->'timing') = 'array'
                THEN ARRAY(SELECT jsonb_array_elements_text(v_item->'timing'))
                ELSE '{}'::TEXT[]
            END,
            NULLIF(v_item->>'quantity', ''),
            NULLIF(v_item->>'instructions', ''),
            NULLIF(v_item->>'allergy_override_reason', '')
        );
    END LOOP;

    RETURN v_prescription_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_prescription_atomic(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_prescription_atomic(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, TEXT, JSONB) TO authenticated;

-- =============================================================================
-- 6. CRITICAL #6: Prevent cross-tenant audit_logs poisoning
-- =============================================================================

DROP POLICY IF EXISTS "Authenticated users insert own audit logs" ON public.audit_logs;
CREATE POLICY "Authenticated users insert own audit logs"
    ON public.audit_logs FOR INSERT
    WITH CHECK (
        (SELECT auth.role()) = 'authenticated'
        AND actor_user_id = (SELECT auth.uid())
        AND (clinic_id IS NULL OR public.is_clinic_member(clinic_id))
    );

-- =============================================================================
-- 7. CRITICAL #7: Add clinic-scoped storage.objects policies for private PHI
--    buckets: treatment-photos, clinical-attachments, documents
-- =============================================================================

DROP POLICY IF EXISTS "Clinic members manage treatment photos" ON storage.objects;
CREATE POLICY "Clinic members manage treatment photos"
    ON storage.objects FOR ALL
    USING (
        bucket_id = 'treatment-photos'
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
        bucket_id = 'treatment-photos'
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

DROP POLICY IF EXISTS "Clinic members manage clinical attachments" ON storage.objects;
CREATE POLICY "Clinic members manage clinical attachments"
    ON storage.objects FOR ALL
    USING (
        bucket_id = 'clinical-attachments'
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
        bucket_id = 'clinical-attachments'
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

DROP POLICY IF EXISTS "Clinic members manage documents" ON storage.objects;
CREATE POLICY "Clinic members manage documents"
    ON storage.objects FOR ALL
    USING (
        bucket_id = 'documents'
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
        bucket_id = 'documents'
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

-- =============================================================================
-- 8. CRITICAL #10: Enforce non-empty email match & prevent owner downgrade
--    in accept_clinic_invitation
-- =============================================================================

CREATE OR REPLACE FUNCTION public.accept_clinic_invitation(p_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT := lower(trim(COALESCE((SELECT auth.jwt() ->> 'email'), '')));
    v_inv RECORD;
    v_existing_role TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Please sign in first to accept this invitation');
    END IF;
    IF v_email = '' THEN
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
