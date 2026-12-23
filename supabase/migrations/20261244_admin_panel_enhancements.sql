-- =============================================================================
-- Migration: 20261244_admin_panel_enhancements.sql
-- Purpose: Forward-only schema for SaaS Admin Panel enhancements:
--   1. public.cron_runs (service_role only): cron execution observability.
--   2. public.platform_admins (service_role only): DB-managed operator roles & AAL2 flags.
--   3. public.admin_clinic_notes (service_role only): operator notes & tags per clinic.
--   4. public.license_signing_keys (service_role only): ECDSA public keyring for rotation.
--   5. public.get_admin_overview_metrics_v2(TIMESTAMPTZ): SECURITY DEFINER RPC returning
--      drift-aware, multi-currency, GST-split overview KPIs (service_role only).
--   6. public.delete_unused_coupon_atomic(UUID): SECURITY DEFINER RPC atomically
--      deleting a coupon only when redemptions_count = 0 and no orders reference it
--      (service_role only).
-- =============================================================================

-- =============================================================================
-- 1. CRON RUNS (service_role only)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.cron_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_name TEXT NOT NULL CHECK (btrim(job_name) <> ''),
    status TEXT NOT NULL CHECK (status IN ('ok', 'partial_error', 'error')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
    metrics JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
    error_summary TEXT
);

COMMENT ON TABLE public.cron_runs IS 'Cron job execution logs and summary metrics; accessible strictly via service_role.';

CREATE INDEX IF NOT EXISTS idx_cron_runs_job_started_at
    ON public.cron_runs (job_name, started_at DESC);

ALTER TABLE public.cron_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cron_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.cron_runs TO service_role;

-- =============================================================================
-- 2. PLATFORM ADMINS (service_role only)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.platform_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND email <> ''),
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'billing_desk', 'support')),
    require_aal2 BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_by_email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.platform_admins IS 'DB-managed SaaS platform admin roles and optional MFA (AAL2) enforcement flags; accessible strictly via service_role.';

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_admins FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_admins TO service_role;

DROP TRIGGER IF EXISTS trg_platform_admins_updated_at ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_updated_at
    BEFORE UPDATE ON public.platform_admins
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- =============================================================================
-- 3. ADMIN CLINIC NOTES (service_role only)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.admin_clinic_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
    author_email TEXT NOT NULL CHECK (btrim(author_email) <> ''),
    note TEXT NOT NULL CHECK (btrim(note) <> ''),
    tags TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.admin_clinic_notes IS 'Platform-operator-only internal notes and tags attached to clinics; accessible strictly via service_role.';

CREATE INDEX IF NOT EXISTS idx_admin_clinic_notes_clinic_created_at
    ON public.admin_clinic_notes (clinic_id, created_at DESC);

ALTER TABLE public.admin_clinic_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_clinic_notes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_clinic_notes TO service_role;

-- =============================================================================
-- 4. LICENSE SIGNING KEYS (service_role only; public keys only — never private keys)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.license_signing_keys (
    key_id TEXT PRIMARY KEY CHECK (btrim(key_id) <> ''),
    public_key_pem TEXT NOT NULL CHECK (btrim(public_key_pem) <> ''),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retiring', 'retired')),
    label TEXT NOT NULL DEFAULT '',
    created_by_email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    retired_at TIMESTAMPTZ
);

COMMENT ON TABLE public.license_signing_keys IS 'ECDSA P-256 public keyring for license verification and key rotation tracking; accessible strictly via service_role.';

ALTER TABLE public.license_signing_keys ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.license_signing_keys FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.license_signing_keys TO service_role;

-- =============================================================================
-- 5. SECURITY DEFINER RPC: get_admin_overview_metrics_v2 (service_role only)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_admin_overview_metrics_v2(
    p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := COALESCE(p_now, now());
    v_grace_interval INTERVAL := INTERVAL '168 hours';
    v_expiring_7d_end TIMESTAMPTZ := v_now + INTERVAL '168 hours';
    v_expiring_14d_end TIMESTAMPTZ := v_now + INTERVAL '336 hours';
    v_month_start TIMESTAMPTZ := date_trunc('month', v_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    v_month_end TIMESTAMPTZ := (date_trunc('month', v_now AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC';
    v_total_clinics BIGINT := 0;
    v_no_subscription_count BIGINT := 0;
    v_active_count BIGINT := 0;
    v_trial_count BIGINT := 0;
    v_grace_count BIGINT := 0;
    v_expired_count BIGINT := 0;
    v_suspended_count BIGINT := 0;
    v_status_drift_count BIGINT := 0;
    v_expiring_7d_count BIGINT := 0;
    v_expiring_14d_count BIGINT := 0;
    v_pending_orders_count BIGINT := 0;
    v_active_licenses_count BIGINT := 0;
    v_revenue_by_currency JSONB := '[]'::jsonb;
    v_mrr_by_currency JSONB := '[]'::jsonb;
BEGIN
    SELECT COUNT(*)
    INTO v_total_clinics
    FROM public.clinics;

    SELECT COUNT(*)
    INTO v_no_subscription_count
    FROM public.clinics c
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.clinic_subscriptions cs
        WHERE cs.clinic_id = c.id
    );

    WITH evaluated_subs AS (
        SELECT
            cs.status AS stored_status,
            cs.expires_at,
            CASE
                WHEN cs.status = 'suspended' THEN 'suspended'
                WHEN cs.expires_at IS NULL THEN cs.status
                WHEN cs.status = 'expired' THEN 'expired'
                WHEN cs.expires_at <= v_now THEN
                    CASE
                        WHEN v_now > cs.expires_at + v_grace_interval THEN 'expired'
                        ELSE 'grace_read_only'
                    END
                WHEN cs.status = 'grace_read_only' THEN 'grace_read_only'
                WHEN cs.status = 'trial' THEN 'trial'
                ELSE 'active'
            END AS effective_status
        FROM public.clinic_subscriptions cs
    )
    SELECT
        COUNT(*) FILTER (WHERE effective_status = 'active'),
        COUNT(*) FILTER (WHERE effective_status = 'trial'),
        COUNT(*) FILTER (WHERE effective_status = 'grace_read_only'),
        COUNT(*) FILTER (WHERE effective_status = 'expired'),
        COUNT(*) FILTER (WHERE effective_status = 'suspended'),
        COUNT(*) FILTER (WHERE effective_status IS DISTINCT FROM stored_status),
        COUNT(*) FILTER (
            WHERE effective_status IN ('active', 'trial')
              AND expires_at IS NOT NULL
              AND expires_at >= v_now
              AND expires_at <= v_expiring_7d_end
        ),
        COUNT(*) FILTER (
            WHERE effective_status IN ('active', 'trial')
              AND expires_at IS NOT NULL
              AND expires_at >= v_now
              AND expires_at <= v_expiring_14d_end
        )
    INTO
        v_active_count,
        v_trial_count,
        v_grace_count,
        v_expired_count,
        v_suspended_count,
        v_status_drift_count,
        v_expiring_7d_count,
        v_expiring_14d_count
    FROM evaluated_subs;

    SELECT COUNT(*)
    INTO v_pending_orders_count
    FROM public.subscription_orders
    WHERE status = 'utr_submitted';

    SELECT COUNT(*)
    INTO v_active_licenses_count
    FROM public.clinic_licenses
    WHERE revoked_at IS NULL
      AND expires_at > v_now;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'currency', r.currency,
                'base_amount', r.base_amount,
                'gst_amount', r.gst_amount,
                'total_amount', r.total_amount,
                'order_count', r.order_count
            )
            ORDER BY r.currency
        ),
        '[]'::jsonb
    )
    INTO v_revenue_by_currency
    FROM (
        SELECT
            COALESCE(NULLIF(upper(btrim(o.currency)), ''), 'INR') AS currency,
            round(
                COALESCE(
                    SUM(
                        COALESCE(
                            o.taxable_amount,
                            GREATEST(0, COALESCE(o.total_amount, 0) - COALESCE(o.gst_amount, 0))
                        )
                    ),
                    0
                )::numeric,
                2
            ) AS base_amount,
            round(COALESCE(SUM(COALESCE(o.gst_amount, 0)), 0)::numeric, 2) AS gst_amount,
            round(COALESCE(SUM(COALESCE(o.total_amount, 0)), 0)::numeric, 2) AS total_amount,
            COUNT(*) AS order_count
        FROM public.subscription_orders o
        WHERE o.status = 'approved'
          AND o.reviewed_at IS NOT NULL
          AND o.reviewed_at >= v_month_start
          AND o.reviewed_at < v_month_end
        GROUP BY 1
    ) r;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'currency', m.currency,
                'estimated_mrr_base', round(m.raw_mrr::numeric, 2),
                'estimated_arr_base', round((m.raw_mrr * 12.0)::numeric, 2)
            )
            ORDER BY m.currency
        ),
        '[]'::jsonb
    )
    INTO v_mrr_by_currency
    FROM (
        SELECT
            COALESCE(NULLIF(upper(btrim(sp.currency)), ''), 'INR') AS currency,
            COALESCE(
                SUM(
                    CASE
                        WHEN sp.duration_days > 0 AND sp.base_price >= 0
                            THEN (sp.base_price::numeric * 30.0) / sp.duration_days::numeric
                        ELSE 0::numeric
                    END
                ),
                0::numeric
            ) AS raw_mrr
        FROM public.clinic_subscriptions cs
        INNER JOIN public.subscription_plans sp ON sp.id = cs.plan_id
        WHERE cs.status = 'active'
          AND (cs.expires_at IS NULL OR cs.expires_at > v_now)
        GROUP BY 1
    ) m;

    RETURN jsonb_build_object(
        'total_clinics', v_total_clinics,
        'no_subscription_count', v_no_subscription_count,
        'active_count', v_active_count,
        'trial_count', v_trial_count,
        'grace_count', v_grace_count,
        'expired_count', v_expired_count,
        'suspended_count', v_suspended_count,
        'status_drift_count', v_status_drift_count,
        'expiring_in_7d_count', v_expiring_7d_count,
        'expiring_in_14d_count', v_expiring_14d_count,
        'pending_orders_count', v_pending_orders_count,
        'active_licenses_count', v_active_licenses_count,
        'revenue_by_currency', v_revenue_by_currency,
        'mrr_by_currency', v_mrr_by_currency
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_admin_overview_metrics_v2(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_overview_metrics_v2(TIMESTAMPTZ) TO service_role;

-- =============================================================================
-- 6. SECURITY DEFINER RPC: delete_unused_coupon_atomic (service_role only)
--    Locks the coupon row FOR UPDATE before checking redemptions_count and
--    referencing subscription_orders rows so concurrent pending order inserts
--    cannot race with DELETE ... ON DELETE SET NULL.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.delete_unused_coupon_atomic(
    p_coupon_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_coupon RECORD;
    v_order_count BIGINT := 0;
BEGIN
    SELECT id, code, redemptions_count
    INTO v_coupon
    FROM public.subscription_coupons
    WHERE id = p_coupon_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Coupon was not found');
    END IF;

    IF v_coupon.redemptions_count > 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', format(
                'Cannot delete coupon with %s redemption(s). Disable it instead.',
                v_coupon.redemptions_count
            )
        );
    END IF;

    SELECT COUNT(*)
    INTO v_order_count
    FROM public.subscription_orders
    WHERE coupon_id = p_coupon_id;

    IF v_order_count > 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', format(
                'Cannot delete coupon with %s order(s). Disable it instead.',
                v_order_count
            )
        );
    END IF;

    DELETE FROM public.subscription_coupons
    WHERE id = p_coupon_id;

    RETURN jsonb_build_object(
        'success', true,
        'id', v_coupon.id,
        'code', v_coupon.code
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_unused_coupon_atomic(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_unused_coupon_atomic(UUID) TO service_role;
