-- Phase 4–6 Migration: Payments/Packages/Insurance, Inventory Ledger,
-- Public Tokenized Consent Links, Notification Templates & Patient Portal Readiness

-- 1. PAYMENTS (Split / partial payments + refunds)
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    amount NUMERIC NOT NULL CHECK (amount <> 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'upi', 'bank_transfer', 'insurance', 'cheque', 'wallet', 'other')),
    reference TEXT,
    is_refund BOOLEAN NOT NULL DEFAULT false,
    notes TEXT,
    recorded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_invoice ON public.payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_clinic_date ON public.payments(clinic_id, paid_at DESC);

-- 2. MULTI-SESSION PACKAGES (Derm lasers, Dental aligners, Physio, Dialysis, Chemo)
CREATE TABLE IF NOT EXISTS public.packages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    specialty_key TEXT,
    name TEXT NOT NULL,
    description TEXT,
    total_sessions INTEGER NOT NULL DEFAULT 1 CHECK (total_sessions > 0),
    price NUMERIC NOT NULL DEFAULT 0,
    validity_days INTEGER DEFAULT 365,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.patient_packages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    package_id UUID NOT NULL REFERENCES public.packages(id) ON DELETE RESTRICT,
    sessions_total INTEGER NOT NULL,
    sessions_used INTEGER NOT NULL DEFAULT 0,
    amount_paid NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired', 'cancelled')),
    expires_at DATE,
    purchased_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. INSURANCE / TPA CLAIMS
CREATE TABLE IF NOT EXISTS public.insurance_claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
    insurer_name TEXT NOT NULL,
    policy_number TEXT,
    claim_reference TEXT,
    claimed_amount NUMERIC NOT NULL DEFAULT 0,
    approved_amount NUMERIC DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'pre_auth', 'approved', 'rejected', 'settled')),
    notes TEXT,
    submitted_at TIMESTAMPTZ,
    settled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. INVENTORY LEDGER (Auditable pharmacy stock movements)
CREATE TABLE IF NOT EXISTS public.inventory_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    medicine_id UUID NOT NULL REFERENCES public.medicine_catalog(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('restock', 'dispense', 'adjustment', 'expired', 'return')),
    quantity_delta INTEGER NOT NULL,
    batch_number TEXT,
    reason TEXT,
    reference_id UUID,
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_movements_med ON public.inventory_movements(clinic_id, medicine_id, created_at DESC);

-- 5. PUBLIC TOKENIZED CONSENT SIGNING LINKS (Hashed single-use expiring tokens)
CREATE TABLE IF NOT EXISTS public.consent_signing_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    consent_form_id UUID NOT NULL REFERENCES public.consent_forms(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. NOTIFICATION TEMPLATES
CREATE TABLE IF NOT EXISTS public.notification_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'sms')),
    event_key TEXT NOT NULL, -- 'appointment_reminder', 'post_visit', 'recall_due', 'consent_request'
    subject TEXT,
    body_template TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (clinic_id, channel, event_key)
);

-- RLS Policies
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.insurance_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_signing_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinic finance access payments" ON public.payments;
CREATE POLICY "Clinic finance access payments"
    ON public.payments FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']));

DROP POLICY IF EXISTS "Clinic members view packages" ON public.packages;
CREATE POLICY "Clinic members view packages"
    ON public.packages FOR SELECT
    USING (public.is_clinic_member(clinic_id));

DROP POLICY IF EXISTS "Admins manage packages" ON public.packages;
CREATE POLICY "Admins manage packages"
    ON public.packages FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']));

DROP POLICY IF EXISTS "Clinic access patient packages" ON public.patient_packages;
CREATE POLICY "Clinic access patient packages"
    ON public.patient_packages FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant']));

DROP POLICY IF EXISTS "Clinic finance access claims" ON public.insurance_claims;
CREATE POLICY "Clinic finance access claims"
    ON public.insurance_claims FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant']));

DROP POLICY IF EXISTS "Clinic inventory ledger access" ON public.inventory_movements;
CREATE POLICY "Clinic inventory ledger access"
    ON public.inventory_movements FOR ALL
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'pharmacist']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'pharmacist']));

DROP POLICY IF EXISTS "Clinic manages consent signing tokens" ON public.consent_signing_tokens;
CREATE POLICY "Clinic manages consent signing tokens"
    ON public.consent_signing_tokens FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'nurse', 'receptionist']));

DROP POLICY IF EXISTS "Clinic manages notification templates" ON public.notification_templates;
CREATE POLICY "Clinic manages notification templates"
    ON public.notification_templates FOR ALL
    USING (public.is_clinic_member(clinic_id))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin', 'doctor']));
