-- Phase 4 SaaS subscriptions, direct UPI/UTR orders, coupons, and ECDSA-signed licenses:
--   1. public.subscription_plans: public SELECT where is_active = true; writes service_role only.
--   2. public.subscription_coupons: zero anon/authenticated access; service_role only.
--   3. public.clinic_subscriptions: clinic_owner / clinic_admin SELECT own clinic; writes service_role / RPC only.
--   4. public.subscription_orders: clinic_owner / clinic_admin SELECT own clinic; partial unique index on
--      upper(btrim(utr_number)) WHERE utr_number IS NOT NULL blocks UTR replay; writes service_role only.
--   5. public.clinic_licenses: clinic_owner / clinic_admin SELECT own clinic; writes service_role / RPC only.
--   6. Atomic SECURITY DEFINER RPC: public.approve_subscription_order_atomic (service_role only).

-- =============================================================================
-- 1. SUBSCRIPTION PLANS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (btrim(slug) <> ''),
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    description TEXT NOT NULL DEFAULT '',
    billing_interval TEXT NOT NULL CHECK (billing_interval IN ('monthly', 'half_yearly', 'yearly')),
    duration_days INTEGER NOT NULL CHECK (duration_days > 0),
    base_price NUMERIC(12, 2) NOT NULL CHECK (base_price >= 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    gst_percent NUMERIC(5, 2) NOT NULL DEFAULT 18 CHECK (gst_percent >= 0 AND gst_percent <= 100),
    features JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(features) = 'array'),
    max_providers INTEGER NOT NULL CHECK (max_providers > 0),
    max_staff INTEGER NOT NULL CHECK (max_staff > 0),
    max_locations INTEGER NOT NULL CHECK (max_locations > 0),
    max_specialties INTEGER NOT NULL CHECK (max_specialties > 0),
    max_transfers INTEGER NOT NULL DEFAULT 1 CHECK (max_transfers >= 0),
    is_highlighted BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.subscription_plans IS 'Public SaaS subscription tiers; active plans readable by anon/authenticated, managed by service_role.';

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active subscription plans" ON public.subscription_plans;
CREATE POLICY "Public read active subscription plans"
    ON public.subscription_plans FOR SELECT
    TO anon, authenticated
    USING (is_active = true);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.subscription_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.subscription_plans TO anon, authenticated;
GRANT ALL ON public.subscription_plans TO service_role;

DROP TRIGGER IF EXISTS trg_subscription_plans_updated_at ON public.subscription_plans;
CREATE TRIGGER trg_subscription_plans_updated_at
    BEFORE UPDATE ON public.subscription_plans
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

INSERT INTO public.subscription_plans (
    slug, name, description, billing_interval, duration_days, base_price,
    currency, gst_percent, features, max_providers, max_staff, max_locations,
    max_specialties, max_transfers, is_highlighted, is_active, sort_order
)
VALUES
    (
        'starter-monthly',
        'Starter Monthly',
        'Flexible month-to-month plan for solo practitioners and small clinics.',
        'monthly',
        30,
        999,
        'INR',
        18,
        '["Up to 2 providers & 5 staff", "1 clinic location", "Core EHR, Rx & billing", "WhatsApp reminders", "CSV data exports"]'::jsonb,
        2,
        5,
        1,
        3,
        1,
        false,
        true,
        1
    ),
    (
        'growth-6-month',
        'Growth 6-Month',
        'Best balance of value and flexibility for growing multi-specialty clinics.',
        'half_yearly',
        183,
        4999,
        'INR',
        18,
        '["Up to 5 providers & 15 staff", "2 clinic locations", "Packages, claims & inventory ledger", "Custom encounter forms", "Priority WhatsApp support"]'::jsonb,
        5,
        15,
        2,
        10,
        2,
        true,
        true,
        2
    ),
    (
        'clinic-annual',
        'Clinic Annual',
        'Full-year value for established multi-location clinics and polyclinics.',
        'yearly',
        365,
        8999,
        'INR',
        18,
        '["Up to 15 providers & 50 staff", "5 clinic locations", "All clinical & revenue modules", "Up to 5 license transfers", "Dedicated onboarding assistance"]'::jsonb,
        15,
        50,
        5,
        20,
        5,
        false,
        true,
        3
    )
ON CONFLICT (slug) DO NOTHING;

-- =============================================================================
-- 2. SUBSCRIPTION COUPONS (service_role only — zero anon/authenticated access)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_coupons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE CHECK (code = upper(btrim(code)) AND code <> ''),
    discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'flat')),
    discount_value NUMERIC(12, 2) NOT NULL CHECK (discount_value > 0),
    max_redemptions INTEGER CHECK (max_redemptions IS NULL OR max_redemptions > 0),
    redemptions_count INTEGER NOT NULL DEFAULT 0 CHECK (redemptions_count >= 0),
    min_base_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (min_base_amount >= 0),
    valid_from TIMESTAMPTZ,
    valid_until TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_subscription_coupons_percent_cap CHECK (discount_type <> 'percent' OR discount_value <= 100),
    CONSTRAINT chk_subscription_coupons_valid_range CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);

COMMENT ON TABLE public.subscription_coupons IS 'Private SaaS discount coupons; validated and redeemed server-side by service_role only.';

ALTER TABLE public.subscription_coupons ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.subscription_coupons FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.subscription_coupons TO service_role;

DROP TRIGGER IF EXISTS trg_subscription_coupons_updated_at ON public.subscription_coupons;
CREATE TRIGGER trg_subscription_coupons_updated_at
    BEFORE UPDATE ON public.subscription_coupons
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- =============================================================================
-- 3. CLINIC SUBSCRIPTIONS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.clinic_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL UNIQUE REFERENCES public.clinics(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'grace_read_only', 'expired', 'suspended')),
    installation_id TEXT NOT NULL UNIQUE CHECK (btrim(installation_id) <> ''),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    last_reminded_bucket INTEGER,
    last_reminded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.clinic_subscriptions IS 'Current SaaS subscription state per clinic; readable by clinic_owner/clinic_admin, mutated via service_role/RPC only.';

CREATE INDEX IF NOT EXISTS idx_clinic_subscriptions_status_expires_at
    ON public.clinic_subscriptions (status, expires_at);

ALTER TABLE public.clinic_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinic admins read clinic subscriptions" ON public.clinic_subscriptions;
CREATE POLICY "Clinic admins read clinic subscriptions"
    ON public.clinic_subscriptions FOR SELECT
    TO authenticated
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.clinic_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON public.clinic_subscriptions FROM PUBLIC, anon;
GRANT SELECT ON public.clinic_subscriptions TO authenticated;
GRANT ALL ON public.clinic_subscriptions TO service_role;

DROP TRIGGER IF EXISTS trg_clinic_subscriptions_updated_at ON public.clinic_subscriptions;
CREATE TRIGGER trg_clinic_subscriptions_updated_at
    BEFORE UPDATE ON public.clinic_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- =============================================================================
-- 4. SUBSCRIPTION ORDERS (direct UPI/UTR workflow; UTR replay blocked by index)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
    coupon_id UUID REFERENCES public.subscription_coupons(id) ON DELETE SET NULL,
    order_number TEXT NOT NULL UNIQUE CHECK (btrim(order_number) <> ''),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    contact_whatsapp TEXT,
    billing_name TEXT NOT NULL DEFAULT '',
    billing_address TEXT NOT NULL DEFAULT '',
    base_amount NUMERIC(12, 2) NOT NULL CHECK (base_amount >= 0),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_amount NUMERIC(12, 2) NOT NULL CHECK (taxable_amount >= 0),
    gst_percent NUMERIC(5, 2) NOT NULL DEFAULT 18 CHECK (gst_percent >= 0 AND gst_percent <= 100),
    gst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (gst_amount >= 0),
    total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment', 'utr_submitted', 'approved', 'rejected', 'cancelled')),
    utr_number TEXT CHECK (utr_number IS NULL OR btrim(utr_number) <> ''),
    utr_submitted_at TIMESTAMPTZ,
    reviewed_by_email TEXT,
    reviewed_at TIMESTAMPTZ,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.subscription_orders IS 'SaaS subscription purchase orders and UTR submissions; mutated exclusively via validated server actions using service_role.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_orders_utr_unique
    ON public.subscription_orders (upper(btrim(utr_number)))
    WHERE utr_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscription_orders_clinic_created_at
    ON public.subscription_orders (clinic_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_orders_status_created_at
    ON public.subscription_orders (status, created_at DESC);

ALTER TABLE public.subscription_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinic admins read subscription orders" ON public.subscription_orders;
CREATE POLICY "Clinic admins read subscription orders"
    ON public.subscription_orders FOR SELECT
    TO authenticated
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.subscription_orders FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON public.subscription_orders FROM PUBLIC, anon;
GRANT SELECT ON public.subscription_orders TO authenticated;
GRANT ALL ON public.subscription_orders TO service_role;

DROP TRIGGER IF EXISTS trg_subscription_orders_updated_at ON public.subscription_orders;
CREATE TRIGGER trg_subscription_orders_updated_at
    BEFORE UPDATE ON public.subscription_orders
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- =============================================================================
-- 5. CLINIC LICENSES (ECDSA-signed activation keys)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.clinic_licenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES public.clinic_subscriptions(id) ON DELETE SET NULL,
    order_id UUID REFERENCES public.subscription_orders(id) ON DELETE SET NULL,
    installation_id TEXT NOT NULL CHECK (btrim(installation_id) <> ''),
    key_id TEXT NOT NULL CHECK (btrim(key_id) <> ''),
    payload JSONB NOT NULL,
    signature_b64 TEXT NOT NULL CHECK (btrim(signature_b64) <> ''),
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    revoked_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.clinic_licenses IS 'Issued ECDSA-signed license records per clinic; readable by clinic_owner/clinic_admin, written by service_role only.';

CREATE INDEX IF NOT EXISTS idx_clinic_licenses_clinic_issued_at
    ON public.clinic_licenses (clinic_id, issued_at DESC);

ALTER TABLE public.clinic_licenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinic admins read clinic licenses" ON public.clinic_licenses;
CREATE POLICY "Clinic admins read clinic licenses"
    ON public.clinic_licenses FOR SELECT
    TO authenticated
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.clinic_licenses FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON public.clinic_licenses FROM PUBLIC, anon;
GRANT SELECT ON public.clinic_licenses TO authenticated;
GRANT ALL ON public.clinic_licenses TO service_role;

-- =============================================================================
-- 6. Atomic RPC: approve_subscription_order_atomic (service_role only)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.approve_subscription_order_atomic(
    p_order_id UUID,
    p_actor_email TEXT,
    p_key_id TEXT,
    p_payload JSONB,
    p_signature_b64 TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_email TEXT := lower(NULLIF(btrim(COALESCE(p_actor_email, '')), ''));
    v_key_id TEXT := NULLIF(btrim(COALESCE(p_key_id, '')), '');
    v_signature_b64 TEXT := NULLIF(btrim(COALESCE(p_signature_b64, '')), '');
    v_order RECORD;
    v_plan RECORD;
    v_coupon RECORD;
    v_existing_inst TEXT;
    v_existing_expires TIMESTAMPTZ;
    v_now TIMESTAMPTZ := now();
    v_base_expiry TIMESTAMPTZ;
    v_new_expiry TIMESTAMPTZ;
    v_installation_id TEXT;
    v_subscription_id UUID;
    v_license_id UUID;
BEGIN
    IF p_order_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Order ID is required');
    END IF;

    IF v_actor_email IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Actor email is required');
    END IF;

    IF v_key_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'License key ID is required');
    END IF;

    IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
        RETURN jsonb_build_object('success', false, 'error', 'License payload must be a JSON object');
    END IF;

    IF v_signature_b64 IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'License signature is required');
    END IF;

    SELECT id, clinic_id, plan_id, coupon_id, status
    INTO v_order
    FROM public.subscription_orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Subscription order not found');
    END IF;

    IF v_order.status <> 'utr_submitted' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Only orders with submitted UTR can be approved');
    END IF;

    SELECT id, duration_days
    INTO v_plan
    FROM public.subscription_plans
    WHERE id = v_order.plan_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Subscription plan not found');
    END IF;

    IF v_order.coupon_id IS NOT NULL THEN
        SELECT id, max_redemptions, redemptions_count
        INTO v_coupon
        FROM public.subscription_coupons
        WHERE id = v_order.coupon_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('success', false, 'error', 'Subscription coupon not found');
        END IF;

        IF NOT (v_coupon.max_redemptions IS NULL OR v_coupon.redemptions_count < v_coupon.max_redemptions) THEN
            RETURN jsonb_build_object('success', false, 'error', 'Coupon redemption limit has been reached');
        END IF;
    END IF;

    SELECT installation_id, expires_at
    INTO v_existing_inst, v_existing_expires
    FROM public.clinic_subscriptions
    WHERE clinic_id = v_order.clinic_id
    FOR UPDATE;

    v_base_expiry := GREATEST(v_now, COALESCE(v_existing_expires, v_now));
    v_new_expiry := v_base_expiry + make_interval(days => v_plan.duration_days);
    v_installation_id := COALESCE(
        v_existing_inst,
        NULLIF(btrim(COALESCE(p_payload->>'installation_id', '')), ''),
        'inst_' || replace(gen_random_uuid()::TEXT, '-', '')
    );

    IF v_order.coupon_id IS NOT NULL THEN
        UPDATE public.subscription_coupons
        SET redemptions_count = redemptions_count + 1
        WHERE id = v_order.coupon_id;
    END IF;

    INSERT INTO public.clinic_subscriptions (
        clinic_id, plan_id, status, installation_id,
        started_at, expires_at, last_reminded_bucket, last_reminded_at
    )
    VALUES (
        v_order.clinic_id, v_plan.id, 'active', v_installation_id,
        v_now, v_new_expiry, NULL, NULL
    )
    ON CONFLICT (clinic_id) DO UPDATE SET
        plan_id = EXCLUDED.plan_id,
        status = 'active',
        expires_at = EXCLUDED.expires_at,
        last_reminded_bucket = NULL,
        last_reminded_at = NULL
    RETURNING id, installation_id INTO v_subscription_id, v_installation_id;

    UPDATE public.subscription_orders
    SET status = 'approved',
        reviewed_by_email = v_actor_email,
        reviewed_at = v_now,
        rejection_reason = NULL
    WHERE id = v_order.id;

    INSERT INTO public.clinic_licenses (
        clinic_id, subscription_id, order_id, installation_id,
        key_id, payload, signature_b64, issued_at, expires_at
    )
    VALUES (
        v_order.clinic_id, v_subscription_id, v_order.id, v_installation_id,
        v_key_id, p_payload, v_signature_b64, v_now, v_new_expiry
    )
    RETURNING id INTO v_license_id;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order.id,
        'clinic_id', v_order.clinic_id,
        'plan_id', v_plan.id,
        'subscription_id', v_subscription_id,
        'license_id', v_license_id,
        'installation_id', v_installation_id,
        'status', 'active',
        'expires_at', v_new_expiry
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.approve_subscription_order_atomic(UUID, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_subscription_order_atomic(UUID, TEXT, TEXT, JSONB, TEXT) TO service_role;
