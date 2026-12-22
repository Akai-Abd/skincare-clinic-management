-- Phase 7b: Revoke PUBLIC/anon execution from authenticated-only SECURITY DEFINER RPCs
REVOKE EXECUTE ON FUNCTION public.accept_clinic_invitation(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_prescription_atomic(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.link_patient_portal_user() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.accept_clinic_invitation(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_prescription_atomic(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_patient_portal_user() TO authenticated;
