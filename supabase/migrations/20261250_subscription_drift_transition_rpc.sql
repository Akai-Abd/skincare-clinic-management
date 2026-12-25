-- Persist drifted subscription lifecycle transitions atomically via a service_role-only RPC.
-- Forward-only migration (does not modify earlier migrations or order-approval RPCs).
--
-- Transitions:
--   - active / trial with expires_at in [p_now - p_grace_days, p_now] -> grace_read_only
--   - active / trial / grace_read_only with expires_at < p_now - p_grace_days -> expired
-- Never touches suspended or already-expired rows; safe under repeated or concurrent execution.

CREATE OR REPLACE FUNCTION public.transition_drifted_subscriptions(
    p_now TIMESTAMPTZ DEFAULT now(),
    p_grace_days INTEGER DEFAULT 7
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := COALESCE(p_now, now());
    v_grace_days INTEGER := COALESCE(p_grace_days, 7);
    v_grace_cutoff TIMESTAMPTZ;
    v_to_grace INTEGER := 0;
    v_to_expired INTEGER := 0;
BEGIN
    IF v_grace_days < 0 THEN
        RAISE EXCEPTION 'p_grace_days must be non-negative';
    END IF;

    v_grace_cutoff := v_now - make_interval(days => v_grace_days);

    -- 1. Move newly past-due active/trial subscriptions into the read-only grace window.
    UPDATE public.clinic_subscriptions
    SET status = 'grace_read_only'
    WHERE status IN ('active', 'trial')
      AND expires_at <= v_now
      AND expires_at >= v_grace_cutoff;
    GET DIAGNOSTICS v_to_grace = ROW_COUNT;

    -- 2. Move subscriptions past the grace cutoff directly to expired (idempotent; never touches suspended/expired).
    UPDATE public.clinic_subscriptions
    SET status = 'expired'
    WHERE status IN ('active', 'trial', 'grace_read_only')
      AND expires_at < v_grace_cutoff;
    GET DIAGNOSTICS v_to_expired = ROW_COUNT;

    RETURN jsonb_build_object(
        'to_grace', v_to_grace,
        'to_expired', v_to_expired
    );
END;
$$;

COMMENT ON FUNCTION public.transition_drifted_subscriptions(TIMESTAMPTZ, INTEGER) IS
    'Idempotently transitions past-due active/trial subscriptions to grace_read_only and post-grace rows to expired. Service-role only.';

REVOKE EXECUTE ON FUNCTION public.transition_drifted_subscriptions(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_drifted_subscriptions(TIMESTAMPTZ, INTEGER) TO service_role;
