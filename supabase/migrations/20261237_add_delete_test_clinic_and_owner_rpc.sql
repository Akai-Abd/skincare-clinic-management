-- Service-role-only helper to cleanly delete a clinic and any clinic_owner
-- accounts that have no remaining memberships in other clinics.
-- Fails closed if the clinic has patient rows unless p_allow_with_patients = true.

CREATE OR REPLACE FUNCTION public.admin_delete_clinic_and_owner(
    p_clinic_id UUID,
    p_allow_with_patients BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clinic_name TEXT;
    v_patient_count INTEGER := 0;
    v_owner_ids UUID[];
    v_deleted_owner_ids UUID[] := ARRAY[]::UUID[];
    v_uid UUID;
BEGIN
    IF p_clinic_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Clinic ID is required');
    END IF;

    SELECT name INTO v_clinic_name
    FROM public.clinics
    WHERE id = p_clinic_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Clinic not found');
    END IF;

    SELECT COUNT(*) INTO v_patient_count
    FROM public.patients
    WHERE clinic_id = p_clinic_id;

    IF v_patient_count > 0 AND NOT COALESCE(p_allow_with_patients, false) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', format('Clinic has %s patient record(s); pass p_allow_with_patients => true to confirm deletion', v_patient_count),
            'patient_count', v_patient_count
        );
    END IF;

    SELECT COALESCE(array_agg(DISTINCT cm.user_id), ARRAY[]::UUID[])
    INTO v_owner_ids
    FROM public.clinic_memberships cm
    WHERE cm.clinic_id = p_clinic_id
      AND cm.role = 'clinic_owner';

    -- Delete clinic first so clinic_memberships, catalog, and templates cascade cleanly
    -- and protect_last_clinic_owner() allows removing the membership.
    DELETE FROM public.clinics
    WHERE id = p_clinic_id;

    -- Only delete owners who belong to no other clinic.
    -- Deleting from auth.users cascades public.doctors and safely anonymizes
    -- audit_logs.actor_user_id via prevent_audit_log_mutation().
    FOREACH v_uid IN ARRAY v_owner_ids LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM public.clinic_memberships cm
            WHERE cm.user_id = v_uid
        ) THEN
            DELETE FROM auth.users
            WHERE id = v_uid;

            IF FOUND THEN
                v_deleted_owner_ids := array_append(v_deleted_owner_ids, v_uid);
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'clinic_id', p_clinic_id,
        'clinic_name', v_clinic_name,
        'patient_count', v_patient_count,
        'deleted_owner_ids', to_jsonb(v_deleted_owner_ids)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_delete_clinic_and_owner(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_clinic_and_owner(UUID, BOOLEAN) TO service_role;
