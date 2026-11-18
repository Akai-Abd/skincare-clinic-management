-- Migration: Multi-Tenant Row Level Security (RLS) Scoping
-- Secures clinical, patient, and billing records so each doctor/clinic accesses only their own data.

-- 1. Safely backfill legacy records with NULL doctor_id to the primary doctor profile
DO $$
DECLARE
    primary_doc_id UUID;
BEGIN
    SELECT id INTO primary_doc_id FROM doctors ORDER BY created_at ASC LIMIT 1;
    IF primary_doc_id IS NOT NULL THEN
        UPDATE patients SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE appointments SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE treatments SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE treatment_catalog SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE medicines SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE prescriptions SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE prescription_templates SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE invoices SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
        UPDATE communication_logs SET doctor_id = primary_doc_id WHERE doctor_id IS NULL;
    END IF;
END $$;

-- 2. Drop legacy global authenticated policies
DROP POLICY IF EXISTS "Authenticated staff access patients" ON patients;
DROP POLICY IF EXISTS "Authenticated staff access appointments" ON appointments;
DROP POLICY IF EXISTS "Authenticated staff access treatments" ON treatments;
DROP POLICY IF EXISTS "Authenticated staff access treatment_medicines" ON treatment_medicines;
DROP POLICY IF EXISTS "Authenticated staff access catalog" ON treatment_catalog;
DROP POLICY IF EXISTS "Authenticated staff access medicines" ON medicines;
DROP POLICY IF EXISTS "Authenticated staff access prescriptions" ON prescriptions;
DROP POLICY IF EXISTS "Authenticated staff access templates" ON prescription_templates;
DROP POLICY IF EXISTS "Authenticated staff access invoices" ON invoices;
DROP POLICY IF EXISTS "Authenticated staff access communication" ON communication_logs;

-- 3. Create scoped multi-tenant policies
-- PATIENTS
CREATE POLICY "Doctors manage own patients" ON patients
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- APPOINTMENTS
CREATE POLICY "Doctors manage own appointments" ON appointments
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- TREATMENTS
CREATE POLICY "Doctors manage own treatments" ON treatments
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- TREATMENT MEDICINES (Linked via treatment_id)
CREATE POLICY "Doctors manage own treatment medicines" ON treatment_medicines
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM treatments
            WHERE treatments.id = treatment_medicines.treatment_id
            AND treatments.doctor_id = auth.uid()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM treatments
            WHERE treatments.id = treatment_medicines.treatment_id
            AND treatments.doctor_id = auth.uid()
        )
    );

-- TREATMENT CATALOG
CREATE POLICY "Doctors manage own catalog" ON treatment_catalog
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- MEDICINES INVENTORY
CREATE POLICY "Doctors manage own medicines" ON medicines
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- PRESCRIPTIONS
CREATE POLICY "Doctors manage own prescriptions" ON prescriptions
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- PRESCRIPTION TEMPLATES
CREATE POLICY "Doctors manage own templates" ON prescription_templates
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- INVOICES
CREATE POLICY "Doctors manage own invoices" ON invoices
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());

-- COMMUNICATION LOGS
CREATE POLICY "Doctors manage own communication" ON communication_logs
    FOR ALL
    USING (doctor_id = auth.uid())
    WITH CHECK (doctor_id = auth.uid());
