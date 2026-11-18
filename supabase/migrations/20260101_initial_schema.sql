-- Baseline Migration: Core Schema for SkinCare Clinic Pro
-- Creates tables, primary keys, foreign keys, and RLS policies

-- 1. DOCTORS (Profiles linked to auth.users)
CREATE TABLE IF NOT EXISTS doctors (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    full_name TEXT NOT NULL,
    specialization TEXT DEFAULT 'Dermatologist',
    clinic_name TEXT DEFAULT 'SkinCare Clinic',
    clinic_address TEXT,
    phone TEXT,
    clinic_logo_url TEXT,
    print_settings JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. PATIENTS
CREATE TABLE IF NOT EXISTS patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    patient_code TEXT UNIQUE,
    age INTEGER,
    date_of_birth DATE,
    gender TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    address_street TEXT,
    address_city TEXT,
    profile_photo_url TEXT,
    status TEXT DEFAULT 'Active',
    skin_type TEXT,
    medical_history TEXT,
    allergies TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. APPOINTMENTS
CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    duration INTEGER DEFAULT 30,
    type TEXT DEFAULT 'Consultation',
    status TEXT DEFAULT 'scheduled', -- 'scheduled', 'completed', 'cancelled', 'no-show'
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 4. TREATMENTS
CREATE TABLE IF NOT EXISTS treatments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    treatment_date DATE NOT NULL,
    treatment_name TEXT NOT NULL,
    skin_concern TEXT,
    status TEXT DEFAULT 'Completed', -- 'Completed', 'Scheduled'
    notes TEXT,
    cost NUMERIC DEFAULT 0,
    before_photos TEXT[] DEFAULT '{}',
    after_photos TEXT[] DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. TREATMENT MEDICINES (Linked to specific treatment sessions)
CREATE TABLE IF NOT EXISTS treatment_medicines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    treatment_id UUID NOT NULL REFERENCES treatments(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES patients(id) ON DELETE CASCADE,
    medicine_name TEXT NOT NULL,
    medicine_type TEXT,
    dosage TEXT,
    frequency TEXT,
    duration TEXT,
    timing TEXT[] DEFAULT '{}',
    special_instructions TEXT,
    quantity TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 6. TREATMENT CATALOG
CREATE TABLE IF NOT EXISTS treatment_catalog (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    default_cost NUMERIC DEFAULT 0,
    duration_minutes INTEGER DEFAULT 30,
    category TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. MEDICINES (Pharmacy Inventory)
CREATE TABLE IF NOT EXISTS medicines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT,
    stock INTEGER DEFAULT 0,
    unit_price NUMERIC DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 8. PRESCRIPTIONS
CREATE TABLE IF NOT EXISTS prescriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
    notes TEXT,
    medicines JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. PRESCRIPTION TEMPLATES
CREATE TABLE IF NOT EXISTS prescription_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    template_name TEXT NOT NULL,
    skin_concern TEXT,
    medicines JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 10. INVOICES
CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    invoice_number TEXT NOT NULL,
    total NUMERIC NOT NULL DEFAULT 0,
    status TEXT DEFAULT 'pending', -- 'paid', 'pending', 'cancelled'
    payment_status TEXT DEFAULT 'pending',
    payment_method TEXT,
    items JSONB DEFAULT '[]'::jsonb,
    invoice_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 11. COMMUNICATION LOGS
CREATE TABLE IF NOT EXISTS communication_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
    type TEXT DEFAULT 'call', -- 'call', 'whatsapp', 'email', 'sms'
    note TEXT,
    log_date TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_patients_doctor ON patients(doctor_id);
CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_treatments_patient ON treatments(patient_id);
CREATE INDEX IF NOT EXISTS idx_invoices_patient ON invoices(patient_id);

-- Enable Row Level Security
ALTER TABLE doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE treatments ENABLE ROW LEVEL SECURITY;
ALTER TABLE treatment_medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE treatment_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescription_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE communication_logs ENABLE ROW LEVEL SECURITY;

-- Standard Authenticated Policies
DO $$
BEGIN
    -- DOCTORS
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Doctors manage self' AND tablename = 'doctors') THEN
        CREATE POLICY "Doctors manage self" ON doctors FOR ALL USING (auth.uid() = id);
    END IF;

    -- ALL TABLES ACCESS FOR AUTHENTICATED CLINIC STAFF/DOCTORS
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access patients' AND tablename = 'patients') THEN
        CREATE POLICY "Authenticated staff access patients" ON patients FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access appointments' AND tablename = 'appointments') THEN
        CREATE POLICY "Authenticated staff access appointments" ON appointments FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access treatments' AND tablename = 'treatments') THEN
        CREATE POLICY "Authenticated staff access treatments" ON treatments FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access treatment_medicines' AND tablename = 'treatment_medicines') THEN
        CREATE POLICY "Authenticated staff access treatment_medicines" ON treatment_medicines FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access catalog' AND tablename = 'treatment_catalog') THEN
        CREATE POLICY "Authenticated staff access catalog" ON treatment_catalog FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access medicines' AND tablename = 'medicines') THEN
        CREATE POLICY "Authenticated staff access medicines" ON medicines FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access prescriptions' AND tablename = 'prescriptions') THEN
        CREATE POLICY "Authenticated staff access prescriptions" ON prescriptions FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access templates' AND tablename = 'prescription_templates') THEN
        CREATE POLICY "Authenticated staff access templates" ON prescription_templates FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access invoices' AND tablename = 'invoices') THEN
        CREATE POLICY "Authenticated staff access invoices" ON invoices FOR ALL USING (auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated staff access communication' AND tablename = 'communication_logs') THEN
        CREATE POLICY "Authenticated staff access communication" ON communication_logs FOR ALL USING (auth.role() = 'authenticated');
    END IF;
END $$;
