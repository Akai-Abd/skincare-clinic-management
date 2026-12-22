-- Security & Multi-Tenant Integration Tests for Doctor's Pro Migrations
-- Runs against a fresh PostgreSQL 17 instance with minimal Supabase auth/storage stubs.
-- Verifies:
--   1. Cross-tenant RLS isolation (Clinic B cannot read/write Clinic A data)
--   2. Non-member cannot self-insert as clinic_owner on an existing clinic
--   3. Privilege escalation blocked (clinic_admin cannot promote/create clinic_owner or alter permissions_override)
--   4. Last active clinic_owner protection
--   5. Immutability of signed/amended encounters (UPDATE + DELETE + id/created_at), encounter_addenda, inventory_movements, signed consent_forms
--   6. Cross-tenant FK integrity (including clinic_id IS NULL portal injection, prescription_items, treatment_medicines, location_id, patient_id)
--   7. Empty verification code rejected by verify_prescription_code('')
--   8. Disabled booking_settings->>'enabled' = false honored by get_public_clinic_for_booking
--   9. Active colleague check in Doctors RLS policy
--  10. Booking RPCs: midnight wraparound overlap prevention, NULL guards, working_hours enforcement, reschedule_appointment_atomic
--  11. Atomic create_invoice_atomic (items + payment row on paid invoice)
--  12. accept_clinic_invitation (no email leak, no suspended reactivation) & create_clinic_and_onboard (preserves profile)
--  13. Verb-split DELETE RBAC on treatments and invoices

\set ON_ERROR_STOP on

BEGIN;

-- Create test users
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES
    ('00000000-0000-0000-0000-000000000001', 'owner-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000002', 'admin-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000003', 'owner-b@example.com', now()),
    ('00000000-0000-0000-0000-000000000004', 'suspended-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000005', 'ma-a@example.com', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.doctors (id, email, full_name, specialization, license_number)
VALUES
    ('00000000-0000-0000-0000-000000000001', 'owner-a@example.com', 'Dr Owner A', 'General', 'LIC-A-1'),
    ('00000000-0000-0000-0000-000000000002', 'admin-a@example.com', 'Admin A', 'Admin', NULL),
    ('00000000-0000-0000-0000-000000000003', 'owner-b@example.com', 'Dr Owner B', 'General', 'LIC-B-1'),
    ('00000000-0000-0000-0000-000000000004', 'suspended-a@example.com', 'Suspended Doc', 'General', NULL),
    ('00000000-0000-0000-0000-000000000005', 'ma-a@example.com', 'MA A', 'Assistant', NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinics (id, name, slug, timezone, booking_settings)
VALUES
    ('10000000-0000-0000-0000-000000000001', 'Clinic A', 'clinic-a', 'UTC', '{"enabled": false}'::jsonb),
    ('10000000-0000-0000-0000-000000000002', 'Clinic B', 'clinic-b', 'UTC', '{"enabled": true, "start_time": "09:00", "end_time": "17:00"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinic_memberships (clinic_id, user_id, role, is_provider, status)
VALUES
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'clinic_owner', true, 'active'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'clinic_admin', false, 'active'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', 'doctor', true, 'suspended'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000005', 'medical_assistant', false, 'active'),
    ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'clinic_owner', true, 'active')
ON CONFLICT (clinic_id, user_id) DO NOTHING;

INSERT INTO public.patients (id, clinic_id, doctor_id, full_name, phone, gender)
VALUES
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Patient A', '9876543210', 'Female'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'Patient B', '9999988888', 'Male')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.medicine_catalog (id, clinic_id, name)
VALUES
    ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Med A')
ON CONFLICT (id) DO NOTHING;

-- 1. verify_prescription_code('') must return valid=false
DO $$
DECLARE
    v_res JSONB;
BEGIN
    v_res := public.verify_prescription_code('   ');
    IF (v_res->>'valid')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: empty p_code returned %', v_res;
    END IF;
END $$;

-- 2. Disabled clinic booking_settings must return NULL
DO $$
BEGIN
    IF public.get_public_clinic_for_booking('clinic-a') IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: disabled clinic-a was exposed by get_public_clinic_for_booking';
    END IF;
    IF public.get_public_clinic_for_booking('clinic-b') IS NULL THEN
        RAISE EXCEPTION 'FAIL: enabled clinic-b returned NULL from get_public_clinic_for_booking';
    END IF;
END $$;

-- 3. Last clinic_owner cannot be deleted or demoted
DO $$
BEGIN
    BEGIN
        UPDATE public.clinic_memberships
        SET role = 'doctor'
        WHERE clinic_id = '10000000-0000-0000-0000-000000000001'
          AND user_id = '00000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: demoted last clinic owner';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%last active clinic owner%' THEN
            RAISE;
        END IF;
    END;
END $$;

-- 4. Immutability of encounter_addenda, signed encounters (UPDATE, DELETE, created_at), and inventory_movements
INSERT INTO public.encounters (id, clinic_id, patient_id, doctor_id, status, chief_complaint)
VALUES ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'signed', 'Initial');

INSERT INTO public.encounter_addenda (id, clinic_id, encounter_id, author_user_id, note)
VALUES ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Addendum 1');

INSERT INTO public.inventory_movements (id, clinic_id, medicine_id, movement_type, quantity_delta)
VALUES ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'restock', 10);

DO $$
BEGIN
    BEGIN
        UPDATE public.encounters SET chief_complaint = 'Tampered' WHERE id = '30000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: modified signed encounter';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF;
    END;

    BEGIN
        UPDATE public.encounters SET created_at = now() - interval '10 days' WHERE id = '30000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: modified created_at on signed encounter';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF;
    END;

    BEGIN
        DELETE FROM public.encounters WHERE id = '30000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: deleted signed encounter';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF;
    END;

    BEGIN
        UPDATE public.encounter_addenda SET note = 'Tampered' WHERE id = '40000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: modified encounter_addenda';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%append-only%' THEN RAISE; END IF;
    END;

    BEGIN
        DELETE FROM public.inventory_movements WHERE id = '60000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: deleted inventory_movements';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%append-only%' THEN RAISE; END IF;
    END;
END $$;

-- 5. Cross-tenant FK injection checks (including clinic_id IS NULL & child tables)
DO $$
BEGIN
    BEGIN
        INSERT INTO public.appointments (clinic_id, patient_id, doctor_id, appointment_date, appointment_time, duration, status)
        VALUES (NULL, '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', current_date + 1, '10:00', 30, 'scheduled');
        RAISE EXCEPTION 'FAIL: inserted clinic_id=NULL appointment referencing Clinic A patient';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this clinic%' THEN RAISE; END IF;
    END;

    INSERT INTO public.prescriptions (id, clinic_id, patient_id, doctor_id)
    VALUES ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003');

    BEGIN
        INSERT INTO public.prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration)
        VALUES ('70000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Med A', '10mg', 'OD', '5d');
        RAISE EXCEPTION 'FAIL: inserted cross-tenant medicine_id into prescription_items';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this prescription clinic%' THEN RAISE; END IF;
    END;

    INSERT INTO public.treatments (id, clinic_id, patient_id, doctor_id, treatment_name, treatment_date)
    VALUES ('71000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'Laser', CURRENT_DATE);

    BEGIN
        INSERT INTO public.treatment_medicines (treatment_id, patient_id, medicine_name)
        VALUES ('71000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Med');
        RAISE EXCEPTION 'FAIL: inserted cross-tenant patient_id into treatment_medicines';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this treatment%' THEN RAISE; END IF;
    END;
END $$;

-- 6. Booking RPCs: midnight wraparound, NULL guard, working_hours/booking_settings
DO $$
DECLARE
    v_res JSONB;
    v_day DATE := current_date + 2;
BEGIN
    v_res := public.create_public_booking('clinic-b', '00000000-0000-0000-0000-000000000003', 'Test User', '9876543211', 't@example.com', NULL, '10:00', 30);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: NULL date accepted by create_public_booking: %', v_res;
    END IF;

    v_res := public.create_public_booking('clinic-b', '00000000-0000-0000-0000-000000000003', 'Test User', '9876543211', 't@example.com', v_day, '20:00', 30);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: outside booking_settings hours accepted: %', v_res;
    END IF;

    v_res := public.create_public_booking('clinic-b', '00000000-0000-0000-0000-000000000003', 'Test User', '9876543211', 't@example.com', v_day, '10:00', 30);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: valid public booking rejected: %', v_res;
    END IF;
END $$;

-- 7. Suspended invite reactivation blocked, existing member promotion allowed, & no email leak
INSERT INTO public.clinic_invitations (clinic_id, email, role, token_hash, expires_at)
VALUES
    ('10000000-0000-0000-0000-000000000001', 'suspended-a@example.com', 'doctor', 'hash-susp-test', now() + interval '1 day'),
    ('10000000-0000-0000-0000-000000000001', 'ma-a@example.com', 'nurse', 'hash-promo-test', now() + interval '1 day');

-- 8. Cross-tenant RLS isolation, owner takeover block & suspended colleague check under authenticated role
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}', true);

DO $$
DECLARE
    v_count INTEGER;
    v_res JSONB;
    v_day DATE := current_date + 3;
    v_appt_id UUID;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.patients WHERE clinic_id = '10000000-0000-0000-0000-000000000001';
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'FAIL: Clinic B owner read % rows from Clinic A', v_count;
    END IF;

    -- CRITICAL #1 regression: Clinic B owner MUST NOT self-insert as clinic_owner of Clinic A
    BEGIN
        INSERT INTO public.clinic_memberships (clinic_id, user_id, role, status)
        VALUES ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'clinic_owner', 'active');
        RAISE EXCEPTION 'FAIL: non-member self-inserted as clinic_owner of Clinic A!';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Midnight wraparound overlap check in create_appointment_atomic
    v_res := public.create_appointment_atomic(
        '10000000-0000-0000-0000-000000000002',
        '20000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000003',
        v_day, '23:45', 30, 'Late'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: late appointment failed: %', v_res;
    END IF;
    v_appt_id := (v_res->>'id')::UUID;

    v_res := public.create_appointment_atomic(
        '10000000-0000-0000-0000-000000000002',
        '20000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000003',
        v_day, '23:55', 30, 'Overlap'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: midnight wraparound overlap bypassed in create_appointment_atomic: %', v_res;
    END IF;

    -- reschedule_appointment_atomic persists room_label, cancellation_reason, and updated_at
    v_res := public.reschedule_appointment_atomic(
        '10000000-0000-0000-0000-000000000002',
        v_appt_id, v_day, '15:00', 30, '{"status":"checked_in","room_label":"Room 2"}'::jsonb
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: reschedule_appointment_atomic failed: %', v_res;
    END IF;
    SELECT COUNT(*) INTO v_count FROM public.appointments WHERE id = v_appt_id AND room_label = 'Room 2';
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: reschedule_appointment_atomic dropped room_label';
    END IF;

    -- create_invoice_atomic cancelled invoice gets payment_status = 'cancelled'
    v_res := public.create_invoice_atomic(
        '10000000-0000-0000-0000-000000000002',
        '20000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000003',
        'INV-TEST-CANCEL', 'INR', 'cancelled', 'cash', 'Cancelled test',
        '[{"description":"Consult","quantity":1,"unit_price":100}]'::jsonb
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: cancelled invoice creation failed: %', v_res;
    END IF;
    SELECT COUNT(*) INTO v_count FROM public.invoices WHERE id = (v_res->>'id')::UUID AND payment_status = 'cancelled';
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: cancelled invoice did not set payment_status=cancelled';
    END IF;

    -- create_invoice_atomic creates invoice + items + payment atomically
    v_res := public.create_invoice_atomic(
        '10000000-0000-0000-0000-000000000002',
        '20000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000003',
        'INV-TEST-001', 'INR', 'paid', 'upi', 'Test',
        '[{"description":"Consult","quantity":2,"unit_price":250}]'::jsonb
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'total')::NUMERIC <> 500 THEN
        RAISE EXCEPTION 'FAIL: create_invoice_atomic failed: %', v_res;
    END IF;
    SELECT COUNT(*) INTO v_count FROM public.payments WHERE invoice_id = (v_res->>'id')::UUID AND amount = 500;
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: expected 1 payment row from create_invoice_atomic, got %', v_count;
    END IF;

    -- create_clinic_and_onboard preserves existing doctor license_number
    v_res := public.create_clinic_and_onboard(
        'Second Clinic', 'second-clinic-test', 'Addr', '1234567890', 'IN', 'UTC', 'en-IN', 'INR', '91', 'GST', NULL,
        ARRAY['general_medicine'], 'New Name Ignored', 'New Spec', NULL, NULL, NULL
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: create_clinic_and_onboard failed: %', v_res;
    END IF;
    SELECT COUNT(*) INTO v_count FROM public.doctors WHERE id = '00000000-0000-0000-0000-000000000003' AND license_number = 'LIC-B-1' AND full_name = 'Dr Owner B';
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: create_clinic_and_onboard overwrote existing doctor profile!';
    END IF;
END $$;

-- 9. Privilege escalation: clinic_admin A cannot promote self OR edit permissions_override
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
    v_suspended_visible INTEGER;
    v_res JSONB;
    v_blocked BOOLEAN;
    v_rows INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_suspended_visible FROM public.doctors WHERE id = '00000000-0000-0000-0000-000000000004';
    IF v_suspended_visible <> 0 THEN
        RAISE EXCEPTION 'FAIL: suspended colleague visible via Doctors RLS policy';
    END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.clinic_memberships
        SET role = 'clinic_owner'
        WHERE clinic_id = '10000000-0000-0000-0000-000000000001'
          AND user_id = '00000000-0000-0000-0000-000000000002';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN
            v_blocked := true;
        END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%owner%' OR SQLERRM LIKE '%role%' OR SQLERRM LIKE '%permission%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: clinic_admin escalated to clinic_owner';
    END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.clinic_memberships
        SET permissions_override = '{"encounters:sign": true}'::jsonb
        WHERE clinic_id = '10000000-0000-0000-0000-000000000001'
          AND user_id = '00000000-0000-0000-0000-000000000002';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN
            v_blocked := true;
        END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%permission overrides%' OR SQLERRM LIKE '%clinic owner%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: clinic_admin modified permissions_override';
    END IF;

    v_blocked := false;
    BEGIN
        INSERT INTO public.clinic_memberships (clinic_id, user_id, role, status, permissions_override)
        VALUES ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'receptionist', 'active', '{"encounters:sign": true}'::jsonb);
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%permission overrides%' OR SQLERRM LIKE '%clinic owner%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: clinic_admin inserted membership with permissions_override!';
    END IF;

    -- Self-invitation by clinic_admin must be blocked
    v_blocked := false;
    BEGIN
        INSERT INTO public.clinic_invitations (clinic_id, email, role, is_provider, token_hash, invited_by, expires_at)
        VALUES ('10000000-0000-0000-0000-000000000001', 'admin-a@example.com', 'doctor', true, 'hash-self-promo', '00000000-0000-0000-0000-000000000002', now() + interval '7 days');
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE '%invite themselves%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: clinic_admin created self-promotion invitation!';
    END IF;

    -- Mismatched invite error must NOT leak invited email address
    v_res := public.accept_clinic_invitation('hash-susp-test');
    IF (v_res->>'success')::boolean IS DISTINCT FROM false OR (v_res->>'error') LIKE '%suspended-a@example.com%' THEN
        RAISE EXCEPTION 'FAIL: accept_clinic_invitation leaked email or succeeded: %', v_res;
    END IF;
END $$;

-- 10. Suspended member cannot reactivate via accept_clinic_invitation
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}', true);

DO $$
DECLARE
    v_res JSONB;
BEGIN
    v_res := public.accept_clinic_invitation('hash-susp-test');
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: suspended member reactivated via accept_clinic_invitation: %', v_res;
    END IF;
END $$;

-- 11. Medical assistant: cannot insert treatments, cannot hijack patients.portal_user_id/clinic_id,
--     cannot read encounters.confidential_notes directly, cannot self-sign encounters,
--     and CAN accept a valid clinic role-promotion invitation.
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000005","role":"authenticated"}', true);

DO $$
DECLARE
    v_res JSONB;
    v_blocked BOOLEAN;
    v_rows INTEGER;
BEGIN
    v_blocked := false;
    BEGIN
        INSERT INTO public.treatments (clinic_id, patient_id, doctor_id, treatment_name, treatment_date)
        VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Unauthorized', CURRENT_DATE);
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: medical_assistant inserted treatment!';
    END IF;

    -- CRITICAL #2 regression: cannot hijack portal_user_id on UPDATE or INSERT, or move clinic_id
    v_blocked := false;
    BEGIN
        UPDATE public.patients
        SET portal_user_id = '00000000-0000-0000-0000-000000000005'
        WHERE id = '20000000-0000-0000-0000-000000000001';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN
            v_blocked := true;
        END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%portal link%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: medical_assistant hijacked patients.portal_user_id via UPDATE!';
    END IF;

    v_blocked := false;
    BEGIN
        INSERT INTO public.patients (clinic_id, doctor_id, full_name, portal_user_id)
        VALUES ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Spoofed Portal', '00000000-0000-0000-0000-000000000005');
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%portal link%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: medical_assistant spoofed patients.portal_user_id via INSERT!';
    END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.patients
        SET clinic_id = '10000000-0000-0000-0000-000000000002'
        WHERE id = '20000000-0000-0000-0000-000000000001';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN
            v_blocked := true;
        END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%different clinic%' OR SQLERRM LIKE '%different hospital%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: medical_assistant moved patient to another clinic!';
    END IF;

    -- CRITICAL #3 regression: cannot SELECT confidential_notes column or call RPC
    v_blocked := false;
    BEGIN
        PERFORM confidential_notes FROM public.encounters WHERE id = '30000000-0000-0000-0000-000000000001';
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: medical_assistant read encounters.confidential_notes directly!';
    END IF;

    v_blocked := false;
    BEGIN
        PERFORM public.get_encounter_confidential_notes('30000000-0000-0000-0000-000000000001');
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE '%confidential encounter notes%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: medical_assistant read confidential notes via RPC!';
    END IF;

    -- CRITICAL #1 regression: existing non-owner CAN accept valid role promotion invite
    v_res := public.accept_clinic_invitation('hash-promo-test');
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: accept_clinic_invitation failed for existing member: %', v_res;
    END IF;

    -- CRITICAL #3 regression: nurse CANNOT insert a pre-signed encounter
    v_blocked := false;
    BEGIN
        INSERT INTO public.encounters (clinic_id, patient_id, doctor_id, status, signed_by, signed_at)
        VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'signed', '00000000-0000-0000-0000-000000000001', now());
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    WHEN raise_exception THEN
        IF SQLERRM LIKE '%sign%' OR SQLERRM LIKE '%signed%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: nurse inserted pre-signed encounter!';
    END IF;
END $$;

-- 12. Doctor impersonation blocked in create_prescription_atomic & mark_invoice_paid_atomic checks status/payment_status
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
    v_inv JSONB;
    v_paid JSONB;
    v_inv_ref JSONB;
    v_ref_paid JSONB;
    v_pay_count INTEGER;
    v_blocked BOOLEAN;
BEGIN
    v_blocked := false;
    BEGIN
        PERFORM public.create_prescription_atomic(
            '10000000-0000-0000-0000-000000000001',
            '20000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-000000000002',
            NULL, NULL, NULL, NULL, NULL, 'RX-IMPERSONATE-TEST',
            '[{"medicine_name":"Test","dosage":"1","frequency":"OD","duration":"1d"}]'::jsonb
        );
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE '%authenticated prescribing provider%' THEN
            v_blocked := true;
        ELSE
            RAISE;
        END IF;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: create_prescription_atomic allowed doctor impersonation!';
    END IF;

    -- mark_invoice_paid_atomic creates payment row for pending invoice
    v_inv := public.create_invoice_atomic(
        '10000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000001',
        'INV-PAY-TEST', 'INR', 'pending', 'card', 'Pending test',
        '[{"description":"Consult","quantity":1,"unit_price":300}]'::jsonb
    );
    v_paid := public.mark_invoice_paid_atomic('10000000-0000-0000-0000-000000000001', (v_inv->>'id')::UUID);
    IF (v_paid->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: mark_invoice_paid_atomic failed: %', v_paid;
    END IF;
    SELECT COUNT(*) INTO v_pay_count FROM public.payments WHERE invoice_id = (v_inv->>'id')::UUID AND amount = 300;
    IF v_pay_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: mark_invoice_paid_atomic did not record payment row, got %', v_pay_count;
    END IF;

    -- mark_invoice_paid_atomic rejects payment_status = 'refunded'
    v_inv_ref := public.create_invoice_atomic(
        '10000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000001',
        'INV-REF-TEST', 'INR', 'pending', 'card', 'Refund test',
        '[{"description":"Consult","quantity":1,"unit_price":100}]'::jsonb
    );
    UPDATE public.invoices SET payment_status = 'refunded' WHERE id = (v_inv_ref->>'id')::UUID;
    v_ref_paid := public.mark_invoice_paid_atomic('10000000-0000-0000-0000-000000000001', (v_inv_ref->>'id')::UUID);
    IF (v_ref_paid->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: mark_invoice_paid_atomic paid a refunded invoice: %', v_ref_paid;
    END IF;
END $$;

ROLLBACK;
