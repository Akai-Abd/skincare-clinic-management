-- Migration: Create consent_forms table
-- Feature 10: Consent Form Management

CREATE TABLE IF NOT EXISTS consent_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id),
    patient_id UUID REFERENCES patients(id),
    treatment_id UUID REFERENCES treatments(id),
    form_type TEXT NOT NULL, -- 'general', 'treatment', 'photography', 'anesthesia'
    title TEXT NOT NULL,
    content TEXT, -- Rich text / markdown body
    status TEXT DEFAULT 'pending', -- 'pending', 'signed', 'declined', 'expired'
    signed_at TIMESTAMPTZ,
    signature_data TEXT, -- Base64 canvas signature
    signed_by_name TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE consent_forms ENABLE ROW LEVEL SECURITY;

-- RLS Policy: Doctors can manage their own consent forms
CREATE POLICY "Doctors manage own consent forms"
    ON consent_forms FOR ALL
    USING (doctor_id = auth.uid());
