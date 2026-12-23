-- Move consent form signatures from Postgres base64 (signature_data) to a dedicated private,
-- immutable Storage bucket (consent-signatures). Keeps signature_data nullable for legacy rows.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'consent-signatures',
    'consent-signatures',
    false,
    524288, -- 512 KB max per signature image
    ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 524288,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'];

-- Immutable legal records: active clinic members may read and insert within their clinic folder,
-- with no UPDATE or DELETE policy.
DROP POLICY IF EXISTS "Clinic members read consent signatures" ON storage.objects;
CREATE POLICY "Clinic members read consent signatures"
    ON storage.objects FOR SELECT
    USING (
        bucket_id = 'consent-signatures'
        AND (SELECT auth.role()) = 'authenticated'
        AND EXISTS (
            SELECT 1 FROM public.clinic_memberships cm
            WHERE cm.user_id = (SELECT auth.uid())
              AND cm.status = 'active'
              AND cm.clinic_id::text = (storage.foldername(name))[1]
        )
    );

DROP POLICY IF EXISTS "Clinic members insert consent signatures" ON storage.objects;
CREATE POLICY "Clinic members insert consent signatures"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'consent-signatures'
        AND (SELECT auth.role()) = 'authenticated'
        AND EXISTS (
            SELECT 1 FROM public.clinic_memberships cm
            WHERE cm.user_id = (SELECT auth.uid())
              AND cm.status = 'active'
              AND cm.clinic_id::text = (storage.foldername(name))[1]
        )
    );

ALTER TABLE public.consent_forms
    ADD COLUMN IF NOT EXISTS signature_storage_path TEXT;

CREATE OR REPLACE FUNCTION public.enforce_signed_consent_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF OLD.status = 'signed' THEN
        RAISE EXCEPTION 'Signed consent forms are legally immutable and cannot be modified or deleted.';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    IF NEW.status = 'signed' AND (
        (
            NULLIF(btrim(COALESCE(NEW.signature_storage_path, '')), '') IS NULL
            AND NULLIF(btrim(COALESCE(NEW.signature_data, '')), '') IS NULL
        )
        OR NULLIF(btrim(COALESCE(NEW.signed_by_name, '')), '') IS NULL
    ) THEN
        RAISE EXCEPTION 'Consent forms cannot be marked signed without signature data and signer name.';
    END IF;
    RETURN NEW;
END;
$$;

-- Service-role helper: validates a remote consent signing token before uploading the signature image.
CREATE OR REPLACE FUNCTION public.validate_public_consent_token_for_signing(p_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_token RECORD;
    v_status TEXT;
BEGIN
    SELECT id, consent_form_id, clinic_id, expires_at, used_at
    INTO v_token
    FROM public.consent_signing_tokens
    WHERE token_hash = p_token_hash;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', false, 'error', 'Signing link is invalid');
    END IF;
    IF v_token.used_at IS NOT NULL THEN
        RETURN jsonb_build_object('valid', false, 'error', 'This consent link has already been used');
    END IF;
    IF v_token.expires_at < now() THEN
        RETURN jsonb_build_object('valid', false, 'error', 'This consent link has expired');
    END IF;

    SELECT status INTO v_status
    FROM public.consent_forms
    WHERE id = v_token.consent_form_id;

    IF v_status IS DISTINCT FROM 'pending' THEN
        RETURN jsonb_build_object('valid', false, 'error', 'Consent form is no longer pending');
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'consent_form_id', v_token.consent_form_id,
        'clinic_id', v_token.clinic_id
    );
END;
$$;

-- Service-role atomic finalizer: stores the Storage object path instead of base64 image data.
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
       OR strpos(p_signature_storage_path, '%') > 0
       OR strpos(p_signature_storage_path, chr(0)) > 0 THEN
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

REVOKE EXECUTE ON FUNCTION public.validate_public_consent_token_for_signing(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_public_consent_token_for_signing(TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.submit_public_consent_with_storage_path(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_consent_with_storage_path(TEXT, TEXT, TEXT) TO service_role;

-- Prevent direct base64 bypass of the Storage-backed consent signing flow.
REVOKE EXECUTE ON FUNCTION public.submit_public_consent_by_token(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_consent_by_token(TEXT, TEXT, TEXT) TO service_role;
