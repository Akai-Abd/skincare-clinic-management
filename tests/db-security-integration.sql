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
--  14. Phase 4 SaaS subscriptions, coupons, orders (UTR replay protection), licenses, and service_role-only approval RPC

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

-- 13. Phase 3: split RLS on payments/patient_packages/insurance_claims, cross-tenant triggers,
--     inventory_movements UPDATE immutability, and atomic billing/package/inventory RPCs
RESET ROLE;

INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES
    ('00000000-0000-0000-0000-000000000006', 'doctor-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000007', 'pharmacist-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000008', 'receptionist-a@example.com', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.doctors (id, email, full_name, specialization, license_number)
VALUES
    ('00000000-0000-0000-0000-000000000006', 'doctor-a@example.com', 'Dr A', 'General', 'LIC-A-2'),
    ('00000000-0000-0000-0000-000000000007', 'pharmacist-a@example.com', 'Pharm A', 'Pharmacy', NULL),
    ('00000000-0000-0000-0000-000000000008', 'receptionist-a@example.com', 'Recep A', 'Front Desk', NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinic_memberships (clinic_id, user_id, role, is_provider, status)
VALUES
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000006', 'doctor', true, 'active'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000007', 'pharmacist', false, 'active'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000008', 'receptionist', false, 'active')
ON CONFLICT (clinic_id, user_id) DO NOTHING;

INSERT INTO public.medicine_catalog (id, clinic_id, name, stock)
VALUES
    ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Phase3 Med A', 0),
    ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'Phase3 Med B', 5)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.packages (id, clinic_id, name, total_sessions, price)
VALUES
    ('80000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Laser 2', 2, 2000),
    ('80000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Laser B', 2, 2000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.patient_packages (id, clinic_id, patient_id, package_id, sessions_total, sessions_used, amount_paid, status, expires_at)
VALUES
    ('81000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 2, 0, 2000, 'active', CURRENT_DATE + 30),
    ('81000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 2, 0, 2000, 'active', CURRENT_DATE - 1),
    ('81000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '80000000-0000-0000-0000-000000000002', 2, 0, 2000, 'active', CURRENT_DATE + 30)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.insurance_claims (id, clinic_id, patient_id, insurer_name, claimed_amount, status)
VALUES
    ('82000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Acme TPA', 1500, 'submitted')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.invoices (id, clinic_id, patient_id, doctor_id, invoice_number, currency, subtotal, total, amount_paid, status, payment_status)
VALUES
    ('83000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000006', 'INV-P3-PARTIAL', 'INR', 500, 500, 0, 'pending', 'pending'),
    ('83000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000006', 'INV-P3-CANCEL', 'INR', 500, 500, 0, 'cancelled', 'cancelled'),
    ('83000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'INV-P3-CLINICB', 'INR', 500, 500, 0, 'pending', 'pending')
ON CONFLICT (id) DO NOTHING;

-- 13a. Trigger immutability (UPDATE) & cross-tenant FK triggers & anon execute revocation
DO $$
BEGIN
    BEGIN
        UPDATE public.inventory_movements SET quantity_delta = 999 WHERE id = '60000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: updated inventory_movements';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%append-only%' THEN RAISE; END IF;
    END;

    BEGIN
        INSERT INTO public.payments (clinic_id, invoice_id, patient_id, amount, method)
        VALUES ('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 100, 'cash');
        RAISE EXCEPTION 'FAIL: inserted cross-tenant invoice into payments';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this clinic%' THEN RAISE; END IF;
    END;

    BEGIN
        INSERT INTO public.patient_packages (clinic_id, patient_id, package_id, sessions_total)
        VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000002', 2);
        RAISE EXCEPTION 'FAIL: inserted cross-tenant package_id into patient_packages';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this clinic%' THEN RAISE; END IF;
    END;

    BEGIN
        INSERT INTO public.insurance_claims (clinic_id, patient_id, insurer_name, claimed_amount)
        VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Bad TPA', 500);
        RAISE EXCEPTION 'FAIL: inserted cross-tenant patient_id into insurance_claims';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this clinic%' THEN RAISE; END IF;
    END;

    BEGIN
        INSERT INTO public.inventory_movements (clinic_id, medicine_id, movement_type, quantity_delta)
        VALUES ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', 'restock', 1);
        RAISE EXCEPTION 'FAIL: inserted cross-tenant medicine_id into inventory_movements';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%does not belong to this clinic%' THEN RAISE; END IF;
    END;

    IF has_function_privilege('anon', 'public.record_invoice_payment_atomic(uuid,uuid,numeric,text,text,boolean,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon can execute record_invoice_payment_atomic';
    END IF;
    IF has_function_privilege('anon', 'public.consume_patient_package_session_atomic(uuid,uuid,integer)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon can execute consume_patient_package_session_atomic';
    END IF;
    IF has_function_privilege('anon', 'public.record_inventory_movement_atomic(uuid,uuid,text,integer,text,text,uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon can execute record_inventory_movement_atomic';
    END IF;
END $$;

-- 13b. Pure doctor: can read payments/insurance_claims/patient_packages, CANNOT write or call Phase 3 RPCs
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000006","role":"authenticated"}', true);

DO $$
DECLARE
    v_count INTEGER;
    v_rows INTEGER;
    v_blocked BOOLEAN;
    v_res JSONB;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.payments WHERE clinic_id = '10000000-0000-0000-0000-000000000001';
    IF v_count < 1 THEN
        RAISE EXCEPTION 'FAIL: doctor could not read Clinic A payments';
    END IF;
    SELECT COUNT(*) INTO v_count FROM public.insurance_claims WHERE id = '82000000-0000-0000-0000-000000000001';
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: doctor could not read Clinic A insurance_claims';
    END IF;
    SELECT COUNT(*) INTO v_count FROM public.patient_packages WHERE id = '81000000-0000-0000-0000-000000000001';
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: doctor could not read Clinic A patient_packages';
    END IF;

    v_blocked := false;
    BEGIN
        INSERT INTO public.payments (clinic_id, invoice_id, patient_id, amount, method)
        VALUES ('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 50, 'cash');
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor inserted into payments';
    END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.payments SET notes = 'tampered' WHERE clinic_id = '10000000-0000-0000-0000-000000000001';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor updated payments';
    END IF;

    v_blocked := false;
    BEGIN
        DELETE FROM public.payments WHERE clinic_id = '10000000-0000-0000-0000-000000000001';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor deleted payments';
    END IF;

    v_blocked := false;
    BEGIN
        INSERT INTO public.insurance_claims (clinic_id, patient_id, insurer_name, claimed_amount)
        VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Doc TPA', 100);
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor inserted into insurance_claims';
    END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.insurance_claims SET status = 'approved' WHERE id = '82000000-0000-0000-0000-000000000001';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor updated insurance_claims';
    END IF;

    v_blocked := false;
    BEGIN
        INSERT INTO public.patient_packages (clinic_id, patient_id, package_id, sessions_total)
        VALUES ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 2);
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor inserted into patient_packages';
    END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.patient_packages SET sessions_used = 1 WHERE id = '81000000-0000-0000-0000-000000000001';
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows = 0 THEN v_blocked := true; END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: doctor updated patient_packages';
    END IF;

    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 100, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: doctor executed record_invoice_payment_atomic: %', v_res;
    END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: doctor executed consume_patient_package_session_atomic: %', v_res;
    END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'restock', 5, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: doctor executed record_inventory_movement_atomic: %', v_res;
    END IF;
END $$;

-- 13c. Receptionist: atomic split payments/refunds & package session consumption; blocked on inventory & deletes
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000008","role":"authenticated"}', true);

DO $$
DECLARE
    v_res JSONB;
    v_sum NUMERIC;
    v_paid NUMERIC;
    v_status TEXT;
    v_rows INTEGER;
BEGIN
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 0, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: zero payment accepted'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', -10, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: negative payment accepted'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 'NaN'::NUMERIC, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: NaN payment accepted'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000002', 100, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: cancelled invoice accepted payment'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000003', 100, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: cross-tenant invoice accepted payment'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 100, 'crypto', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: invalid payment method accepted'; END IF;

    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 200, 'upi', 'UTR-1', false, 'Part 1');
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'status') <> 'partial' THEN
        RAISE EXCEPTION 'FAIL: partial payment failed: %', v_res;
    END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 301, 'cash', NULL, false, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: overpayment accepted'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 201, 'cash', NULL, true, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: refund exceeding amount_paid accepted'; END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 50, 'upi', 'REF-1', true, 'Partial refund');
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'amount_paid')::NUMERIC <> 150 THEN
        RAISE EXCEPTION 'FAIL: partial refund failed: %', v_res;
    END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 350, 'card', 'CARD-1', false, 'Final');
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'status') <> 'paid' THEN
        RAISE EXCEPTION 'FAIL: final payment failed: %', v_res;
    END IF;
    SELECT COALESCE(SUM(amount), 0) INTO v_sum FROM public.payments WHERE invoice_id = '83000000-0000-0000-0000-000000000001';
    IF v_sum <> 500 THEN
        RAISE EXCEPTION 'FAIL: payments SUM expected 500, got %', v_sum;
    END IF;
    v_res := public.record_invoice_payment_atomic('10000000-0000-0000-0000-000000000001', '83000000-0000-0000-0000-000000000001', 500, 'card', 'REF-FULL', true, 'Full refund');
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'status') <> 'pending' THEN
        RAISE EXCEPTION 'FAIL: full refund did not reset invoice to pending: %', v_res;
    END IF;
    SELECT amount_paid, status INTO v_paid, v_status FROM public.invoices WHERE id = '83000000-0000-0000-0000-000000000001';
    IF v_paid <> 0 OR v_status <> 'pending' THEN
        RAISE EXCEPTION 'FAIL: invoice state after full refund was paid=%, status=%', v_paid, v_status;
    END IF;

    -- Package session consumption
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 0);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: zero package delta accepted'; END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000002', 1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: expired package consumed'; END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000003', 1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: cross-tenant package consumed'; END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', -1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: negative sessions_used accepted'; END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 3);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: over-consumption accepted'; END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'status') <> 'active' THEN
        RAISE EXCEPTION 'FAIL: consuming 1/2 failed: %', v_res;
    END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', -1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'sessions_used')::INTEGER <> 0 THEN
        RAISE EXCEPTION 'FAIL: reversing session failed: %', v_res;
    END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 2);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'status') <> 'completed' THEN
        RAISE EXCEPTION 'FAIL: completing package failed: %', v_res;
    END IF;
    v_res := public.consume_patient_package_session_atomic('10000000-0000-0000-0000-000000000001', '81000000-0000-0000-0000-000000000001', 1);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: completed package consumed'; END IF;

    -- Receptionist cannot mutate inventory or delete claims/packages
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'restock', 5, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: receptionist executed record_inventory_movement_atomic';
    END IF;
    DELETE FROM public.insurance_claims WHERE id = '82000000-0000-0000-0000-000000000001';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: receptionist deleted insurance_claim'; END IF;
    DELETE FROM public.patient_packages WHERE id = '81000000-0000-0000-0000-000000000001';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: receptionist deleted patient_package'; END IF;
END $$;

-- 13d. Pharmacist: atomic inventory movements with sign, reason, tenant, and non-negative stock guards
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000007","role":"authenticated"}', true);

DO $$
DECLARE
    v_res JSONB;
    v_stock INTEGER;
    v_moves INTEGER;
BEGIN
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'unknown', 1, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: invalid movement type accepted'; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'restock', 0, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: zero movement accepted'; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'restock', -5, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: negative restock accepted'; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'dispense', 5, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: positive dispense accepted'; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'adjustment', -1, NULL, '   ', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: adjustment without reason accepted'; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', 'restock', 1, NULL, NULL, NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: cross-tenant medicine accepted'; END IF;

    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'restock', 10, 'BATCH-1', 'Opening stock', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'stock')::INTEGER <> 10 THEN
        RAISE EXCEPTION 'FAIL: restock failed: %', v_res;
    END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'dispense', -11, NULL, 'Rx overdraw', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: negative stock allowed'; END IF;
    SELECT stock INTO v_stock FROM public.medicine_catalog WHERE id = '50000000-0000-0000-0000-000000000002';
    SELECT COUNT(*) INTO v_moves FROM public.inventory_movements WHERE medicine_id = '50000000-0000-0000-0000-000000000002';
    IF v_stock <> 10 OR v_moves <> 1 THEN
        RAISE EXCEPTION 'FAIL: failed dispense mutated state: stock=%, moves=%', v_stock, v_moves;
    END IF;

    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'dispense', -4, 'BATCH-1', 'Dispensed', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'stock')::INTEGER <> 6 THEN RAISE EXCEPTION 'FAIL: dispense failed: %', v_res; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'expired', -2, 'BATCH-1', 'Expired', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'stock')::INTEGER <> 4 THEN RAISE EXCEPTION 'FAIL: expired failed: %', v_res; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'return', 1, 'BATCH-1', 'Patient return', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'stock')::INTEGER <> 5 THEN RAISE EXCEPTION 'FAIL: return failed: %', v_res; END IF;
    v_res := public.record_inventory_movement_atomic('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'adjustment', -1, 'BATCH-1', 'Damaged vial', NULL);
    IF (v_res->>'success')::boolean IS DISTINCT FROM true OR (v_res->>'stock')::INTEGER <> 4 THEN RAISE EXCEPTION 'FAIL: adjustment failed: %', v_res; END IF;
END $$;

-- 13e. Clinic owner: payments remain undeletable via RLS, while claims/packages can be deleted
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
    v_rows INTEGER;
BEGIN
    DELETE FROM public.payments WHERE invoice_id = '83000000-0000-0000-0000-000000000001';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 0 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner deleted payments ledger rows';
    END IF;

    DELETE FROM public.insurance_claims WHERE id = '82000000-0000-0000-0000-000000000001';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner could not delete insurance_claims';
    END IF;

    DELETE FROM public.patient_packages WHERE id = '81000000-0000-0000-0000-000000000002';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner could not delete patient_packages';
    END IF;
END $$;

-- 14. Phase 4: SaaS subscriptions, coupons, orders, licenses, UTR replay protection, and service_role-only approval RPC
RESET ROLE;

INSERT INTO public.subscription_plans (
    id, slug, name, description, billing_interval, duration_days, base_price,
    currency, gst_percent, features, max_providers, max_staff, max_locations,
    max_specialties, max_transfers, is_highlighted, is_active, sort_order
)
VALUES (
    '90000000-0000-0000-0000-000000000001', 'inactive-legacy', 'Legacy Plan',
    'Inactive plan for RLS test', 'monthly', 30, 499, 'INR', 18,
    '["Legacy"]'::jsonb, 1, 2, 1, 1, 0, false, false, 99
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.subscription_coupons (
    id, code, discount_type, discount_value, max_redemptions, redemptions_count,
    min_base_amount, is_active
)
VALUES
    ('91000000-0000-0000-0000-000000000001', 'LAUNCH10', 'percent', 10, 1, 0, 500, true),
    ('91000000-0000-0000-0000-000000000002', 'EXHAUSTED', 'flat', 100, 1, 1, 0, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinic_subscriptions (
    id, clinic_id, plan_id, status, installation_id, started_at, expires_at, last_reminded_bucket
)
VALUES
    (
        '92000000-0000-0000-0000-000000000001',
        '10000000-0000-0000-0000-000000000001',
        (SELECT id FROM public.subscription_plans WHERE slug = 'starter-monthly'),
        'active',
        'inst-clinic-a-test',
        now() - interval '20 days',
        now() + interval '10 days',
        7
    ),
    (
        '92000000-0000-0000-0000-000000000002',
        '10000000-0000-0000-0000-000000000002',
        (SELECT id FROM public.subscription_plans WHERE slug = 'starter-monthly'),
        'trial',
        'inst-clinic-b-test',
        now(),
        now() + interval '14 days',
        NULL
    )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.subscription_orders (
    id, clinic_id, plan_id, coupon_id, order_number, created_by, contact_whatsapp,
    billing_name, billing_address, base_amount, discount_amount, taxable_amount,
    gst_percent, gst_amount, total_amount, currency, status, utr_number, utr_submitted_at
)
VALUES
    (
        '93000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
        (SELECT id FROM public.subscription_plans WHERE slug = 'starter-monthly'),
        NULL, 'ORD-P4-PENDING', '00000000-0000-0000-0000-000000000001', '9876543210',
        'Clinic A', 'Addr A', 999, 0, 999, 18, 179.82, 1178.82, 'INR', 'pending_payment', NULL, NULL
    ),
    (
        '93000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
        (SELECT id FROM public.subscription_plans WHERE slug = 'growth-6-month'),
        '91000000-0000-0000-0000-000000000001', 'ORD-P4-DUP1', '00000000-0000-0000-0000-000000000001', '9876543210',
        'Clinic A', 'Addr A', 4999, 499.90, 4499.10, 18, 809.84, 5308.94, 'INR', 'utr_submitted', 'UTR-P4-DUP1', now()
    ),
    (
        '93000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002',
        (SELECT id FROM public.subscription_plans WHERE slug = 'clinic-annual'),
        NULL, 'ORD-P4-B1', '00000000-0000-0000-0000-000000000003', '9999988888',
        'Clinic B', 'Addr B', 8999, 0, 8999, 18, 1619.82, 10618.82, 'INR', 'utr_submitted', 'UTR-P4-B1', now()
    ),
    (
        '93000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
        (SELECT id FROM public.subscription_plans WHERE slug = 'starter-monthly'),
        '91000000-0000-0000-0000-000000000002', 'ORD-P4-EXH1', '00000000-0000-0000-0000-000000000001', '9876543210',
        'Clinic A', 'Addr A', 999, 100, 899, 18, 161.82, 1060.82, 'INR', 'utr_submitted', 'UTR-P4-EXH1', now()
    )
ON CONFLICT (id) DO NOTHING;

-- 14a. RLS flags, seed data, UTR replay protection, privilege matrix, and atomic approval RPC
DO $$
DECLARE
    v_table TEXT;
    v_rls BOOLEAN;
    v_count INTEGER;
    v_res JSONB;
    v_prev_expiry TIMESTAMPTZ;
    v_new_expiry TIMESTAMPTZ;
    v_inst_id TEXT;
    v_bucket INTEGER;
    v_order_status TEXT;
    v_redemptions INTEGER;
BEGIN
    FOREACH v_table IN ARRAY ARRAY[
        'subscription_plans',
        'subscription_coupons',
        'clinic_subscriptions',
        'subscription_orders',
        'clinic_licenses'
    ] LOOP
        SELECT c.relrowsecurity INTO v_rls
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = v_table;

        IF v_rls IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'FAIL: RLS not enabled on public.%', v_table;
        END IF;
    END LOOP;

    SELECT COUNT(*) INTO v_count
    FROM public.subscription_plans
    WHERE slug IN ('starter-monthly', 'growth-6-month', 'clinic-annual') AND is_active = true AND gst_percent = 18;
    IF v_count <> 3 THEN
        RAISE EXCEPTION 'FAIL: expected 3 seeded active plans, got %', v_count;
    END IF;

    -- Duplicate normalized UTR replay (case/whitespace variation) must fail
    BEGIN
        INSERT INTO public.subscription_orders (
            clinic_id, plan_id, order_number, base_amount, taxable_amount, gst_percent,
            gst_amount, total_amount, status, utr_number
        )
        VALUES (
            '10000000-0000-0000-0000-000000000002',
            (SELECT id FROM public.subscription_plans WHERE slug = 'starter-monthly'),
            'ORD-P4-REPLAY', 999, 999, 18, 179.82, 1178.82, 'utr_submitted', '  utr-p4-dup1  '
        );
        RAISE EXCEPTION 'FAIL: duplicate normalized utr_number accepted';
    EXCEPTION WHEN unique_violation THEN
        NULL;
    END;

    -- Blank UTR must fail CHECK constraint
    BEGIN
        INSERT INTO public.subscription_orders (
            clinic_id, plan_id, order_number, base_amount, taxable_amount, gst_percent,
            gst_amount, total_amount, status, utr_number
        )
        VALUES (
            '10000000-0000-0000-0000-000000000002',
            (SELECT id FROM public.subscription_plans WHERE slug = 'starter-monthly'),
            'ORD-P4-BLANK-UTR', 999, 999, 18, 179.82, 1178.82, 'utr_submitted', '   '
        );
        RAISE EXCEPTION 'FAIL: blank utr_number accepted';
    EXCEPTION WHEN check_violation THEN
        NULL;
    END;

    -- Function execute privileges
    IF has_function_privilege('anon', 'public.approve_subscription_order_atomic(uuid,text,text,jsonb,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon can execute approve_subscription_order_atomic';
    END IF;
    IF has_function_privilege('authenticated', 'public.approve_subscription_order_atomic(uuid,text,text,jsonb,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: authenticated can execute approve_subscription_order_atomic';
    END IF;
    IF NOT has_function_privilege('service_role', 'public.approve_subscription_order_atomic(uuid,text,text,jsonb,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: service_role cannot execute approve_subscription_order_atomic';
    END IF;

    -- Table privileges defense-in-depth
    IF has_table_privilege('anon', 'public.subscription_coupons', 'SELECT')
       OR has_table_privilege('authenticated', 'public.subscription_coupons', 'SELECT') THEN
        RAISE EXCEPTION 'FAIL: anon/authenticated granted SELECT on subscription_coupons';
    END IF;
    FOREACH v_table IN ARRAY ARRAY[
        'subscription_plans',
        'subscription_coupons',
        'clinic_subscriptions',
        'subscription_orders',
        'clinic_licenses'
    ] LOOP
        IF has_table_privilege('anon', 'public.' || v_table, 'INSERT, UPDATE, DELETE')
           OR has_table_privilege('authenticated', 'public.' || v_table, 'INSERT, UPDATE, DELETE') THEN
            RAISE EXCEPTION 'FAIL: anon/authenticated granted write privileges on public.%', v_table;
        END IF;
    END LOOP;

    -- Atomic approval rejection cases (zero partial writes)
    SELECT expires_at INTO v_prev_expiry FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000001';

    v_res := public.approve_subscription_order_atomic(
        '93000000-0000-0000-0000-000000000099', 'ops@example.com', 'k1', '{"plan":"growth-6-month"}'::jsonb, 'c2ln'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: missing order approved: %', v_res;
    END IF;

    v_res := public.approve_subscription_order_atomic(
        '93000000-0000-0000-0000-000000000001', 'ops@example.com', 'k1', '{"plan":"starter-monthly"}'::jsonb, 'c2ln'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: pending_payment order approved: %', v_res;
    END IF;

    v_res := public.approve_subscription_order_atomic(
        '93000000-0000-0000-0000-000000000004', 'ops@example.com', 'k1', '{"plan":"starter-monthly"}'::jsonb, 'c2ln'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: exhausted coupon order approved: %', v_res;
    END IF;
    SELECT status INTO v_order_status FROM public.subscription_orders WHERE id = '93000000-0000-0000-0000-000000000004';
    SELECT COUNT(*) INTO v_count FROM public.clinic_licenses WHERE order_id = '93000000-0000-0000-0000-000000000004';
    IF v_order_status <> 'utr_submitted' OR v_count <> 0 THEN
        RAISE EXCEPTION 'FAIL: exhausted coupon failure mutated state: status=%, licenses=%', v_order_status, v_count;
    END IF;

    -- Happy path approval stacks onto existing future expiry, consumes coupon, resets reminder bucket, inserts license
    v_res := public.approve_subscription_order_atomic(
        '93000000-0000-0000-0000-000000000002', 'OPS@Example.com', 'key-2026-01',
        '{"plan":"growth-6-month","installation_id":"should-not-overwrite"}'::jsonb, 'c2lnbmF0dXJl'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: valid order approval failed: %', v_res;
    END IF;

    SELECT expires_at, installation_id, last_reminded_bucket
    INTO v_new_expiry, v_inst_id, v_bucket
    FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000001';
    IF v_new_expiry < v_prev_expiry + interval '182 days' THEN
        RAISE EXCEPTION 'FAIL: expiry did not stack onto existing expiry: prev=%, new=%', v_prev_expiry, v_new_expiry;
    END IF;
    IF v_inst_id <> 'inst-clinic-a-test' OR v_bucket IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: subscription update wrong: inst=%, bucket=%', v_inst_id, v_bucket;
    END IF;

    SELECT redemptions_count INTO v_redemptions FROM public.subscription_coupons WHERE id = '91000000-0000-0000-0000-000000000001';
    IF v_redemptions <> 1 THEN
        RAISE EXCEPTION 'FAIL: coupon redemptions_count expected 1, got %', v_redemptions;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.clinic_licenses WHERE order_id = '93000000-0000-0000-0000-000000000002' AND key_id = 'key-2026-01';
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: clinic_licenses row missing after approval';
    END IF;

    -- Re-approving same order must fail
    v_res := public.approve_subscription_order_atomic(
        '93000000-0000-0000-0000-000000000002', 'ops@example.com', 'key-2026-01', '{}'::jsonb, 'c2ln'
    );
    IF (v_res->>'success')::boolean IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'FAIL: already-approved order approved twice: %', v_res;
    END IF;
END $$;

-- 14b. anon: can read active plans only; blocked from coupons, clinic tables, and approval RPC
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

DO $$
DECLARE
    v_count INTEGER;
    v_blocked BOOLEAN;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.subscription_plans;
    IF v_count <> 3 THEN
        RAISE EXCEPTION 'FAIL: anon expected 3 active plans, got %', v_count;
    END IF;

    v_blocked := false;
    BEGIN
        PERFORM 1 FROM public.subscription_coupons LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: anon read subscription_coupons'; END IF;

    v_blocked := false;
    BEGIN
        PERFORM 1 FROM public.clinic_subscriptions LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: anon read clinic_subscriptions'; END IF;

    v_blocked := false;
    BEGIN
        PERFORM 1 FROM public.subscription_orders LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: anon read subscription_orders'; END IF;

    v_blocked := false;
    BEGIN
        PERFORM 1 FROM public.clinic_licenses LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: anon read clinic_licenses'; END IF;

    v_blocked := false;
    BEGIN
        PERFORM public.approve_subscription_order_atomic(
            '93000000-0000-0000-0000-000000000003', 'anon@example.com', 'k', '{}'::jsonb, 'sig'
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: anon executed approve_subscription_order_atomic'; END IF;
END $$;

-- 14c. clinic_owner of Clinic A: reads own clinic SaaS records only; cannot self-approve, forge license, or read coupons
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
    v_count INTEGER;
    v_blocked BOOLEAN;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.subscription_plans;
    IF v_count <> 3 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner expected 3 active plans, got %', v_count;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.clinic_subscriptions;
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner expected 1 own subscription, got %', v_count;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.subscription_orders;
    IF v_count <> 3 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner expected 3 own orders, got %', v_count;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.clinic_licenses;
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: clinic_owner expected 1 own license, got %', v_count;
    END IF;

    v_blocked := false;
    BEGIN
        PERFORM 1 FROM public.subscription_coupons LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: clinic_owner read subscription_coupons'; END IF;

    v_blocked := false;
    BEGIN
        UPDATE public.subscription_orders SET status = 'approved' WHERE id = '93000000-0000-0000-0000-000000000001';
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: clinic_owner updated subscription_orders'; END IF;

    v_blocked := false;
    BEGIN
        INSERT INTO public.clinic_licenses (clinic_id, installation_id, key_id, payload, signature_b64, expires_at)
        VALUES ('10000000-0000-0000-0000-000000000001', 'inst-clinic-a-test', 'forged', '{}'::jsonb, 'forged', now() + interval '10 years');
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: clinic_owner inserted forged clinic_licenses row'; END IF;

    v_blocked := false;
    BEGIN
        PERFORM public.approve_subscription_order_atomic(
            '93000000-0000-0000-0000-000000000001', 'owner-a@example.com', 'k', '{}'::jsonb, 'sig'
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: clinic_owner executed approve_subscription_order_atomic'; END IF;
END $$;

-- 14d. doctor of Clinic A: cannot read clinic_subscriptions, subscription_orders, clinic_licenses, or coupons
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000006","role":"authenticated"}', true);

DO $$
DECLARE
    v_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.clinic_subscriptions;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: doctor read clinic_subscriptions'; END IF;

    SELECT COUNT(*) INTO v_count FROM public.subscription_orders;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: doctor read subscription_orders'; END IF;

    SELECT COUNT(*) INTO v_count FROM public.clinic_licenses;
    IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL: doctor read clinic_licenses'; END IF;
END $$;

-- 14e. clinic_admin of Clinic A: can read own clinic SaaS records only; cannot write or approve
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
    v_count INTEGER;
    v_blocked BOOLEAN;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.clinic_subscriptions;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: clinic_admin expected 1 own subscription, got %', v_count; END IF;

    SELECT COUNT(*) INTO v_count FROM public.subscription_orders;
    IF v_count <> 3 THEN RAISE EXCEPTION 'FAIL: clinic_admin expected 3 own orders, got %', v_count; END IF;

    SELECT COUNT(*) INTO v_count FROM public.clinic_licenses;
    IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL: clinic_admin expected 1 own license, got %', v_count; END IF;

    v_blocked := false;
    BEGIN
        PERFORM public.approve_subscription_order_atomic(
            '93000000-0000-0000-0000-000000000001', 'admin-a@example.com', 'k', '{}'::jsonb, 'sig'
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: clinic_admin executed approve_subscription_order_atomic'; END IF;
END $$;

-- 15. Phase 4 follow-up: split RLS on public.packages blocks doctor INSERT while clinic_admin/owner allowed
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000006","role":"authenticated"}', true);

DO $$
DECLARE
    v_blocked BOOLEAN;
BEGIN
    v_blocked := false;
    BEGIN
        INSERT INTO public.packages (clinic_id, name, total_sessions, price)
        VALUES ('10000000-0000-0000-0000-000000000001', 'Doctor Unauthorized Pkg', 3, 1500);
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: doctor inserted into public.packages'; END IF;
END $$;

-- 16. Task 3: transition_drifted_subscriptions RPC is service_role-only, idempotent, and preserves suspended/expired rows
RESET ROLE;

DO $$
DECLARE
    v_plan_id UUID;
    v_now TIMESTAMPTZ := '2026-12-25T12:00:00Z'::TIMESTAMPTZ;
    v_res JSONB;
    v_status TEXT;
    v_blocked BOOLEAN;
BEGIN
    IF has_function_privilege('anon', 'public.transition_drifted_subscriptions(timestamptz,integer)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon can execute transition_drifted_subscriptions';
    END IF;
    IF has_function_privilege('authenticated', 'public.transition_drifted_subscriptions(timestamptz,integer)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: authenticated can execute transition_drifted_subscriptions';
    END IF;
    IF NOT has_function_privilege('service_role', 'public.transition_drifted_subscriptions(timestamptz,integer)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: service_role cannot execute transition_drifted_subscriptions';
    END IF;

    SELECT id INTO v_plan_id FROM public.subscription_plans WHERE slug = 'starter-monthly' LIMIT 1;

    -- Create isolated test clinics for drift matrix
    INSERT INTO public.clinics (id, name, slug, timezone)
    VALUES
        ('10000000-0000-0000-0000-000000000101', 'Drift Active Grace', 'drift-active-grace', 'UTC'),
        ('10000000-0000-0000-0000-000000000102', 'Drift Trial Boundary', 'drift-trial-boundary', 'UTC'),
        ('10000000-0000-0000-0000-000000000103', 'Drift Grace To Expired', 'drift-grace-expired', 'UTC'),
        ('10000000-0000-0000-0000-000000000104', 'Drift Active Deep Past', 'drift-active-deep-past', 'UTC'),
        ('10000000-0000-0000-0000-000000000105', 'Drift Active Future', 'drift-active-future', 'UTC'),
        ('10000000-0000-0000-0000-000000000106', 'Drift Grace Stay', 'drift-grace-stay', 'UTC'),
        ('10000000-0000-0000-0000-000000000107', 'Drift Suspended Stay', 'drift-suspended-stay', 'UTC'),
        ('10000000-0000-0000-0000-000000000108', 'Drift Expired Stay', 'drift-expired-stay', 'UTC')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.clinic_subscriptions (id, clinic_id, plan_id, status, installation_id, started_at, expires_at)
    VALUES
        ('92000000-0000-0000-0000-000000000101', '10000000-0000-0000-0000-000000000101', v_plan_id, 'active', 'inst-drift-101', v_now - interval '32 days', v_now - interval '2 days'),
        ('92000000-0000-0000-0000-000000000102', '10000000-0000-0000-0000-000000000102', v_plan_id, 'trial', 'inst-drift-102', v_now - interval '14 days', v_now),
        ('92000000-0000-0000-0000-000000000103', '10000000-0000-0000-0000-000000000103', v_plan_id, 'grace_read_only', 'inst-drift-103', v_now - interval '38 days', v_now - interval '8 days'),
        ('92000000-0000-0000-0000-000000000104', '10000000-0000-0000-0000-000000000104', v_plan_id, 'active', 'inst-drift-104', v_now - interval '40 days', v_now - interval '10 days'),
        ('92000000-0000-0000-0000-000000000105', '10000000-0000-0000-0000-000000000105', v_plan_id, 'active', 'inst-drift-105', v_now - interval '25 days', v_now + interval '5 days'),
        ('92000000-0000-0000-0000-000000000106', '10000000-0000-0000-0000-000000000106', v_plan_id, 'grace_read_only', 'inst-drift-106', v_now - interval '33 days', v_now - interval '3 days'),
        ('92000000-0000-0000-0000-000000000107', '10000000-0000-0000-0000-000000000107', v_plan_id, 'suspended', 'inst-drift-107', v_now - interval '50 days', v_now - interval '20 days'),
        ('92000000-0000-0000-0000-000000000108', '10000000-0000-0000-0000-000000000108', v_plan_id, 'expired', 'inst-drift-108', v_now - interval '50 days', v_now - interval '20 days')
    ON CONFLICT (id) DO NOTHING;

    -- Negative p_grace_days must be rejected
    v_blocked := false;
    BEGIN
        PERFORM public.transition_drifted_subscriptions(v_now, -1);
    EXCEPTION WHEN raise_exception THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: negative p_grace_days accepted by transition_drifted_subscriptions';
    END IF;

    -- First run transitions expected rows
    v_res := public.transition_drifted_subscriptions(v_now, 7);
    IF (v_res->>'to_grace')::integer < 2 OR (v_res->>'to_expired')::integer < 2 THEN
        RAISE EXCEPTION 'FAIL: unexpected transition counts: %', v_res;
    END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000101';
    IF v_status <> 'grace_read_only' THEN RAISE EXCEPTION 'FAIL: 101 expected grace_read_only, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000102';
    IF v_status <> 'grace_read_only' THEN RAISE EXCEPTION 'FAIL: 102 expected grace_read_only, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000103';
    IF v_status <> 'expired' THEN RAISE EXCEPTION 'FAIL: 103 expected expired, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000104';
    IF v_status <> 'expired' THEN RAISE EXCEPTION 'FAIL: 104 expected expired, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000105';
    IF v_status <> 'active' THEN RAISE EXCEPTION 'FAIL: 105 expected active, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000106';
    IF v_status <> 'grace_read_only' THEN RAISE EXCEPTION 'FAIL: 106 expected grace_read_only, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000107';
    IF v_status <> 'suspended' THEN RAISE EXCEPTION 'FAIL: 107 expected suspended, got %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000108';
    IF v_status <> 'expired' THEN RAISE EXCEPTION 'FAIL: 108 expected expired, got %', v_status; END IF;

    -- Second run with identical timestamp must be a no-op (idempotent, zero regressions)
    v_res := public.transition_drifted_subscriptions(v_now, 7);
    IF (v_res->>'to_grace')::integer <> 0 OR (v_res->>'to_expired')::integer <> 0 THEN
        RAISE EXCEPTION 'FAIL: second run was not idempotent: %', v_res;
    END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000107';
    IF v_status <> 'suspended' THEN RAISE EXCEPTION 'FAIL: 107 regressed from suspended to %', v_status; END IF;

    SELECT status INTO v_status FROM public.clinic_subscriptions WHERE id = '92000000-0000-0000-0000-000000000108';
    IF v_status <> 'expired' THEN RAISE EXCEPTION 'FAIL: 108 regressed from expired to %', v_status; END IF;
END $$;

-- Verify anon and authenticated cannot invoke transition_drifted_subscriptions at runtime
SET LOCAL ROLE anon;
DO $$
DECLARE
    v_blocked BOOLEAN := false;
BEGIN
    BEGIN
        PERFORM public.transition_drifted_subscriptions();
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: anon executed transition_drifted_subscriptions';
    END IF;
END $$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_blocked BOOLEAN := false;
BEGIN
    BEGIN
        PERFORM public.transition_drifted_subscriptions();
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := true;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'FAIL: authenticated executed transition_drifted_subscriptions';
    END IF;
END $$;

ROLLBACK;
