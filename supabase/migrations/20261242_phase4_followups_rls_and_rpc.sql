-- Forward-only Phase 4 follow-up hardening:
--   1. Replace "Admins manage packages" (FOR ALL including doctor) on public.packages
--      with verb-split INSERT / UPDATE / DELETE policies restricted to clinic_owner / clinic_admin.
--      Existing "Clinic members view packages" SELECT policy remains intact.
--   2. Update public.approve_subscription_order_atomic:
--        - Lock public.subscription_plans with FOR SHARE instead of FOR UPDATE to reduce cross-clinic contention.
--        - Recompute stacked expiry inside ON CONFLICT (clinic_id) DO UPDATE so concurrent first-time approvals
--          stack duration_days instead of overwriting each other.
--        - Preserve scalar variables (no unassigned RECORD dereference) and service_role-only EXECUTE grant.

-- =============================================================================
-- 1. PACKAGES: split write RLS (clinic_owner / clinic_admin only)
-- =============================================================================
DROP POLICY IF EXISTS "Admins manage packages" ON public.packages;
DROP POLICY IF EXISTS "Admins insert packages" ON public.packages;
DROP POLICY IF EXISTS "Admins update packages" ON public.packages;
DROP POLICY IF EXISTS "Admins delete packages" ON public.packages;

CREATE POLICY "Admins insert packages"
    ON public.packages FOR INSERT
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

CREATE POLICY "Admins update packages"
    ON public.packages FOR UPDATE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']))
    WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

CREATE POLICY "Admins delete packages"
    ON public.packages FOR DELETE
    USING (public.has_clinic_role(clinic_id, ARRAY['clinic_owner', 'clinic_admin']));

-- =============================================================================
-- 2. Atomic RPC: approve_subscription_order_atomic (service_role only)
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
    FOR SHARE;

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
        expires_at = GREATEST(v_now, COALESCE(public.clinic_subscriptions.expires_at, v_now)) + make_interval(days => v_plan.duration_days),
        last_reminded_bucket = NULL,
        last_reminded_at = NULL
    RETURNING id, installation_id, expires_at INTO v_subscription_id, v_installation_id, v_new_expiry;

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
