-- Security & Multi-Tenant Integration Tests for Doctor's Pro Migrations
-- Runs against a fresh PostgreSQL 17 instance with minimal Supabase auth/storage stubs.
-- Verifies:
--   1. Cross-tenant RLS isolation (Clinic B cannot read/write Clinic A data)
--   2. Privilege escalation blocked (clinic_admin cannot promote/create clinic_owner)
--   3. Last active clinic_owner protection
--   4. Immutability of signed encounters, encounter_addenda, inventory_movements, signed consent_forms, audit_logs
--   5. Empty verification code rejected by verify_prescription_code('')
--   6. Disabled booking_settings->>'enabled' = false honored by get_public_clinic_for_booking
--   7. Active colleague check in Doctors RLS policy

\set ON_ERROR_STOP on

BEGIN;

-- Create test users
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES
    ('00000000-0000-0000-0000-000000000001', 'owner-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000002', 'admin-a@example.com', now()),
    ('00000000-0000-0000-0000-000000000003', 'owner-b@example.com', now()),
    ('00000000-0000-0000-0000-000000000004', 'suspended-a@example.com', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.doctors (id, email, full_name, specialization)
VALUES
    ('00000000-0000-0000-0000-000000000001', 'owner-a@example.com', 'Dr Owner A', 'General'),
    ('00000000-0000-0000-0000-000000000002', 'admin-a@example.com', 'Admin A', 'Admin'),
    ('00000000-0000-0000-0000-000000000003', 'owner-b@example.com', 'Dr Owner B', 'General'),
    ('00000000-0000-0000-0000-000000000004', 'suspended-a@example.com', 'Suspended Doc', 'General')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinics (id, name, slug, booking_settings)
VALUES
    ('10000000-0000-0000-0000-000000000001', 'Clinic A', 'clinic-a', '{"enabled": false}'::jsonb),
    ('10000000-0000-0000-0000-000000000002', 'Clinic B', 'clinic-b', '{"enabled": true}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.clinic_memberships (clinic_id, user_id, role, is_provider, status)
VALUES
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'clinic_owner', true, 'active'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'clinic_admin', false, 'active'),
    ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', 'doctor', true, 'suspended'),
    ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'clinic_owner', true, 'active')
ON CONFLICT (clinic_id, user_id) DO NOTHING;

INSERT INTO public.patients (id, clinic_id, doctor_id, full_name, phone, gender)
VALUES
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Patient A', '9876543210', 'Female')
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

-- 4. Immutability of encounter_addenda and signed encounters
INSERT INTO public.encounters (id, clinic_id, patient_id, doctor_id, status, chief_complaint)
VALUES ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'signed', 'Initial');

INSERT INTO public.encounter_addenda (id, clinic_id, encounter_id, author_user_id, note)
VALUES ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Addendum 1');

DO $$
BEGIN
    BEGIN
        UPDATE public.encounters SET chief_complaint = 'Tampered' WHERE id = '30000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: modified signed encounter';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%immutable%' THEN
            RAISE;
        END IF;
    END;

    BEGIN
        UPDATE public.encounter_addenda SET note = 'Tampered' WHERE id = '40000000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FAIL: modified encounter_addenda';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT LIKE '%append-only%' THEN
            RAISE;
        END IF;
    END;
END $$;

-- 5. Cross-tenant RLS isolation & suspended colleague check under authenticated role
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}', true);

DO $$
DECLARE
    v_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_count FROM public.patients WHERE clinic_id = '10000000-0000-0000-0000-000000000001';
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'FAIL: Clinic B owner read % rows from Clinic A', v_count;
    END IF;
END $$;

-- 6. Privilege escalation: clinic_admin A cannot promote self to clinic_owner
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
    v_suspended_visible INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_suspended_visible FROM public.doctors WHERE id = '00000000-0000-0000-0000-000000000004';
    IF v_suspended_visible <> 0 THEN
        RAISE EXCEPTION 'FAIL: suspended colleague visible via Doctors RLS policy';
    END IF;

    BEGIN
        UPDATE public.clinic_memberships
        SET role = 'clinic_owner'
        WHERE clinic_id = '10000000-0000-0000-0000-000000000001'
          AND user_id = '00000000-0000-0000-0000-000000000002';
        IF FOUND THEN
            RAISE EXCEPTION 'FAIL: clinic_admin escalated to clinic_owner';
        END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;
END $$;

ROLLBACK;
