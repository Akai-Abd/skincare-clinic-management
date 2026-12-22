-- Phase 0 Migration: Canonical Schema Reconciliation, Audit Logging & Private PHI Storage
-- Safe to run on clean or existing Doctor's Pro / legacy SkinCare Supabase databases.

-- 1. Ensure canonical medicine_catalog table exists (reconciles legacy `medicines` table drift)
CREATE TABLE IF NOT EXISTS public.medicine_catalog (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES public.doctors(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    generic_name TEXT,
    brand_name TEXT,
    description TEXT,
    category TEXT,
    form TEXT DEFAULT 'tablet', -- tablet, capsule, syrup, injection, cream, drops, inhaler, etc.
    strength TEXT,
    sku TEXT,
    batch_number TEXT,
    expiry_date DATE,
    stock INTEGER DEFAULT 0,
    min_stock_alert INTEGER DEFAULT 10,
    unit_price NUMERIC DEFAULT 0,
    tax_rate NUMERIC DEFAULT 0,
    supplier TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Ensure additional columns exist if medicine_catalog was created previously
ALTER TABLE public.medicine_catalog
    ADD COLUMN IF NOT EXISTS generic_name TEXT,
    ADD COLUMN IF NOT EXISTS brand_name TEXT,
    ADD COLUMN IF NOT EXISTS form TEXT DEFAULT 'tablet',
    ADD COLUMN IF NOT EXISTS strength TEXT,
    ADD COLUMN IF NOT EXISTS sku TEXT,
    ADD COLUMN IF NOT EXISTS batch_number TEXT,
    ADD COLUMN IF NOT EXISTS expiry_date DATE,
    ADD COLUMN IF NOT EXISTS min_stock_alert INTEGER DEFAULT 10,
    ADD COLUMN IF NOT EXISTS tax_rate NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS supplier TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE public.medicine_catalog ENABLE ROW LEVEL SECURITY;

-- Fix missing write policies on medicine_catalog (previously SELECT-only)
DROP POLICY IF EXISTS "Doctors can view own medicine catalog" ON public.medicine_catalog;
DROP POLICY IF EXISTS "Doctors manage own medicine catalog" ON public.medicine_catalog;
CREATE POLICY "Doctors manage own medicine catalog"
    ON public.medicine_catalog FOR ALL
    USING ((SELECT auth.uid()) = doctor_id)
    WITH CHECK ((SELECT auth.uid()) = doctor_id);

-- 2. Ensure normalized prescription_items and invoice_items exist cleanly
CREATE TABLE IF NOT EXISTS public.prescription_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prescription_id UUID NOT NULL REFERENCES public.prescriptions(id) ON DELETE CASCADE,
    medicine_id UUID REFERENCES public.medicine_catalog(id) ON DELETE SET NULL,
    medicine_name TEXT NOT NULL,
    dosage TEXT NOT NULL,
    frequency TEXT NOT NULL,
    duration TEXT NOT NULL,
    route TEXT,
    timing TEXT[] DEFAULT '{}',
    quantity TEXT,
    instructions TEXT,
    allergy_override_reason TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prescription_items_prescription ON public.prescription_items(prescription_id);

CREATE TABLE IF NOT EXISTS public.invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    code TEXT,
    quantity NUMERIC NOT NULL DEFAULT 1,
    unit_price NUMERIC NOT NULL DEFAULT 0,
    tax_rate NUMERIC DEFAULT 0,
    total NUMERIC NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON public.invoice_items(invoice_id);

-- 3. Immutable Compliance Audit Log Table (HIPAA / GDPR / India DPDP ready)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID,
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (action IN (
        'view', 'create', 'update', 'delete', 'export', 'sign', 'print', 'invite', 'login', 'override'
    )),
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_clinic_created ON public.audit_logs(clinic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON public.audit_logs(resource_type, resource_id);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Prevent UPDATE / DELETE on audit_logs even by privileged app sessions
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Temporary Phase 0 insert/read policy (upgraded to clinic-owner/admin RBAC in Phase 1)
DROP POLICY IF EXISTS "Authenticated users insert own audit logs" ON public.audit_logs;
CREATE POLICY "Authenticated users insert own audit logs"
    ON public.audit_logs FOR INSERT
    WITH CHECK ((SELECT auth.role()) = 'authenticated' AND actor_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Actors view own audit logs" ON public.audit_logs;
CREATE POLICY "Actors view own audit logs"
    ON public.audit_logs FOR SELECT
    USING (actor_user_id = (SELECT auth.uid()));

-- 4. Ensure doctors table has explicit INSERT policy for self-serve signup
DROP POLICY IF EXISTS "Doctors can insert own profile" ON public.doctors;
CREATE POLICY "Doctors can insert own profile"
    ON public.doctors FOR INSERT
    WITH CHECK ((SELECT auth.uid()) = id);

-- 5. Make PHI storage buckets PRIVATE (served via short-lived signed URLs)
UPDATE storage.buckets
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id IN ('patient-photos', 'treatment-photos');

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'clinical-attachments',
    'clinical-attachments',
    false,
    15728640,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Ensure SELECT on private patient/treatment photos requires auth + folder ownership
DROP POLICY IF EXISTS "Doctors can view patient photos" ON storage.objects;
CREATE POLICY "Doctors can view patient photos"
    ON storage.objects FOR SELECT
    USING (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can view treatment photos" ON storage.objects;
CREATE POLICY "Doctors can view treatment photos"
    ON storage.objects FOR SELECT
    USING (
        bucket_id = 'treatment-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );
