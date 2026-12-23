-- Fix PostgreSQL error 54000 ("null character not permitted") in submit_public_consent_with_storage_path.
-- Postgres TEXT values cannot contain NUL bytes, and calling chr(0) always raises at runtime.

CREATE OR REPLACE FUNCTION public.submit_public_consent_with_storage_path(
    p_token_hash TEXT,
    p_signed_by_name TEXT,
    p_signature_storage_path TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_token RECORD;
BEGIN
    IF length(btrim(COALESCE(p_signed_by_name, ''))) < 2 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Signer name is required');
    END IF;
    IF p_signature_storage_path IS NULL
       OR strpos(p_signature_storage_path, '..') > 0
       OR strpos(p_signature_storage_path, '\') > 0
       OR strpos(p_signature_storage_path, '%') > 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid signature storage path');
    END IF;

    SELECT id, consent_form_id, clinic_id, expires_at, used_at
    INTO v_token
    FROM public.consent_signing_tokens
    WHERE token_hash = p_token_hash
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Signing link is invalid');
    END IF;
    IF v_token.used_at IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'This consent link has already been used');
    END IF;
    IF v_token.expires_at < now() THEN
        RETURN jsonb_build_object('success', false, 'error', 'This consent link has expired');
    END IF;
    IF left(p_signature_storage_path, length(v_token.clinic_id::TEXT) + 1) <> (v_token.clinic_id::TEXT || '/') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid signature storage scope');
    END IF;

    UPDATE public.consent_forms
    SET status = 'signed',
        signed_at = now(),
        signed_by_name = btrim(p_signed_by_name),
        signature_storage_path = p_signature_storage_path,
        signature_data = NULL
    WHERE id = v_token.consent_form_id
      AND status = 'pending';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Consent form is no longer pending');
    END IF;

    UPDATE public.consent_signing_tokens
    SET used_at = now()
    WHERE id = v_token.id;

    INSERT INTO public.audit_logs (clinic_id, action, resource_type, resource_id, metadata)
    VALUES (
        v_token.clinic_id,
        'sign',
        'consent_form',
        v_token.consent_form_id::TEXT,
        jsonb_build_object('via', 'public_token', 'storage', 'consent-signatures')
    );

    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.submit_public_consent_with_storage_path(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_consent_with_storage_path(TEXT, TEXT, TEXT) TO service_role;
