-- =============================================================================
-- Migration: 20261243_admin_license_metadata.sql
-- Purpose: Store platform-operator-only license issuance metadata (order/manual/transfer,
--          client notes/payment reference, and replacement lineage) in a private
--          service_role-only table so operator notes are never exposed to clinic-scoped
--          SELECT policies on public.clinic_licenses, and ECDSA-signed payloads stay unchanged.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.admin_license_records (
    license_id UUID PRIMARY KEY REFERENCES public.clinic_licenses(id) ON DELETE CASCADE,
    license_type TEXT NOT NULL DEFAULT 'order'
        CHECK (license_type IN ('order', 'manual', 'transfer')),
    client_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(client_metadata) = 'object'),
    replaced_license_id UUID REFERENCES public.clinic_licenses(id) ON DELETE SET NULL,
    issued_by_email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.admin_license_records IS 'Platform-operator-only issuance metadata and transfer lineage for clinic_licenses; accessible strictly via service_role.';

CREATE INDEX IF NOT EXISTS idx_admin_license_records_replaced_license_id
    ON public.admin_license_records (replaced_license_id)
    WHERE replaced_license_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_admin_license_records_license_type
    ON public.admin_license_records (license_type);

ALTER TABLE public.admin_license_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_license_records FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_license_records TO service_role;
