-- Revoke direct RPC execution of internal trigger function from PUBLIC, anon, and authenticated.
-- PostgreSQL fires triggers regardless of the invoking role's EXECUTE privilege on the trigger function.
REVOKE EXECUTE ON FUNCTION public.enforce_cross_tenant_fk_match() FROM PUBLIC, anon, authenticated;
