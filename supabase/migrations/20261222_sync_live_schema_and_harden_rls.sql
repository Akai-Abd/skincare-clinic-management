-- Migration: Sync live schema mismatches and harden RLS / Storage policies
-- Mirrors the migration applied to the hosted Supabase database.

-- 1. Create missing consent_forms table with proper cascades and indexes
CREATE TABLE IF NOT EXISTS public.consent_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    treatment_id UUID REFERENCES public.treatments(id) ON DELETE SET NULL,
    form_type TEXT NOT NULL CHECK (form_type IN ('general', 'treatment', 'photography', 'anesthesia')),
    title TEXT NOT NULL,
    content TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'signed', 'declined', 'expired')),
    signed_at TIMESTAMPTZ,
    signature_data TEXT,
    signed_by_name TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consent_forms_doctor_id ON public.consent_forms(doctor_id);
CREATE INDEX IF NOT EXISTS idx_consent_forms_patient_id ON public.consent_forms(patient_id);
CREATE INDEX IF NOT EXISTS idx_consent_forms_treatment_id ON public.consent_forms(treatment_id);

ALTER TABLE public.consent_forms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Doctors manage own consent forms" ON public.consent_forms;
CREATE POLICY "Doctors manage own consent forms"
    ON public.consent_forms FOR ALL
    USING ((SELECT auth.uid()) = doctor_id)
    WITH CHECK ((SELECT auth.uid()) = doctor_id);

-- 2. Add missing columns required by app code
ALTER TABLE public.medicine_catalog
    ADD COLUMN IF NOT EXISTS min_stock_alert INTEGER DEFAULT 10;

ALTER TABLE public.treatments
    ADD COLUMN IF NOT EXISTS after_photos TEXT[] DEFAULT '{}';

-- 3. Align column defaults with CHECK constraints and app values
ALTER TABLE public.appointments
    ALTER COLUMN status SET DEFAULT 'scheduled';

ALTER TABLE public.invoices
    ALTER COLUMN payment_status SET DEFAULT 'pending';

UPDATE public.invoices
SET payment_status = 'paid'
WHERE status = 'paid' AND (payment_status IS NULL OR payment_status = 'Unpaid');

-- 4. Pin search_path on handle_updated_at()
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

-- 5. Backfill NULL doctor_id values before tightening RLS
DO $$
DECLARE
    primary_doc_id UUID;
BEGIN
    SELECT id INTO primary_doc_id FROM public.doctors ORDER BY created_at ASC LIMIT 1;
    IF primary_doc_id IS NOT NULL THEN
        UPDATE public.patients SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.appointments SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.treatments SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.invoices SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.prescriptions SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.medicine_catalog SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.treatment_catalog SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.prescription_templates SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE public.communication_logs SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
    END IF;
END $$;

-- 6. Harden overly permissive RLS policies on public schema
DROP POLICY IF EXISTS "Enable read access for all users" ON public.doctors;
DROP POLICY IF EXISTS "Doctors can view own profile" ON public.doctors;
CREATE POLICY "Doctors can view own profile"
    ON public.doctors FOR SELECT
    USING ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Doctors can update own profile" ON public.doctors;
CREATE POLICY "Doctors can update own profile"
    ON public.doctors FOR UPDATE
    USING ((SELECT auth.uid()) = id)
    WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Public prescriptions access" ON public.prescriptions;
DROP POLICY IF EXISTS "Authenticated prescriptions insert" ON public.prescriptions;
DROP POLICY IF EXISTS "Authenticated prescriptions update" ON public.prescriptions;
DROP POLICY IF EXISTS "Doctors can manage own prescriptions" ON public.prescriptions;
CREATE POLICY "Doctors can manage own prescriptions"
    ON public.prescriptions FOR ALL
    USING ((SELECT auth.uid()) = doctor_id)
    WITH CHECK ((SELECT auth.uid()) = doctor_id);

DROP POLICY IF EXISTS "Public prescription_items access" ON public.prescription_items;
DROP POLICY IF EXISTS "Authenticated prescription_items insert" ON public.prescription_items;
DROP POLICY IF EXISTS "Doctors can manage own prescription_items" ON public.prescription_items;
CREATE POLICY "Doctors can manage own prescription_items"
    ON public.prescription_items FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.prescriptions
            WHERE prescriptions.id = prescription_items.prescription_id
            AND prescriptions.doctor_id = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.prescriptions
            WHERE prescriptions.id = prescription_items.prescription_id
            AND prescriptions.doctor_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS "Public invoice_items access" ON public.invoice_items;
DROP POLICY IF EXISTS "Authenticated invoice_items insert" ON public.invoice_items;
DROP POLICY IF EXISTS "Authenticated invoice_items update" ON public.invoice_items;
DROP POLICY IF EXISTS "Doctors can manage own invoice_items" ON public.invoice_items;
CREATE POLICY "Doctors can manage own invoice_items"
    ON public.invoice_items FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.invoices
            WHERE invoices.id = invoice_items.invoice_id
            AND invoices.doctor_id = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.invoices
            WHERE invoices.id = invoice_items.invoice_id
            AND invoices.doctor_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS "Public medicine_catalog queries" ON public.medicine_catalog;
DROP POLICY IF EXISTS "Doctors can view own medicine catalog" ON public.medicine_catalog;
CREATE POLICY "Doctors can view own medicine catalog"
    ON public.medicine_catalog FOR SELECT
    USING ((SELECT auth.uid()) = doctor_id);

-- 7. Enforce size & MIME limits on storage buckets
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id IN ('clinic-assets', 'patient-photos', 'treatment-photos');

UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
WHERE id = 'documents';

-- 8. Harden storage.objects policies with authentication and folder ownership
DROP POLICY IF EXISTS "Authenticated Upload" ON storage.objects;
DROP POLICY IF EXISTS "Doctors can upload clinic assets" ON storage.objects;
CREATE POLICY "Doctors can upload clinic assets"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'clinic-assets'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can delete clinic assets" ON storage.objects;
CREATE POLICY "Doctors can delete clinic assets"
    ON storage.objects FOR DELETE
    USING (
        bucket_id = 'clinic-assets'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can upload patient photos" ON storage.objects;
CREATE POLICY "Doctors can upload patient photos"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can update patient photos" ON storage.objects;
CREATE POLICY "Doctors can update patient photos"
    ON storage.objects FOR UPDATE
    USING (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    )
    WITH CHECK (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can delete patient photos" ON storage.objects;
CREATE POLICY "Doctors can delete patient photos"
    ON storage.objects FOR DELETE
    USING (
        bucket_id = 'patient-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can upload treatment photos" ON storage.objects;
CREATE POLICY "Doctors can upload treatment photos"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'treatment-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can delete treatment photos" ON storage.objects;
CREATE POLICY "Doctors can delete treatment photos"
    ON storage.objects FOR DELETE
    USING (
        bucket_id = 'treatment-photos'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can upload documents" ON storage.objects;
CREATE POLICY "Doctors can upload documents"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'documents'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can view documents" ON storage.objects;
CREATE POLICY "Doctors can view documents"
    ON storage.objects FOR SELECT
    USING (
        bucket_id = 'documents'
        AND (SELECT auth.role()) = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Doctors can view clinic assets" ON storage.objects;
