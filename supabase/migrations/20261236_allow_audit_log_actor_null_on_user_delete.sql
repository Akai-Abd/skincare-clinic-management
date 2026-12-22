-- Keep audit_logs append-only while allowing the auth.users ON DELETE SET NULL
-- foreign-key cascade to null out actor_user_id after the referenced user row
-- has actually been deleted. Direct updates/deletes remain blocked.

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND OLD.actor_user_id IS NOT NULL
       AND NEW.actor_user_id IS NULL
       AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id')
       AND NOT EXISTS (
           SELECT 1
           FROM auth.users u
           WHERE u.id = OLD.actor_user_id
       )
    THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prevent_audit_log_mutation() FROM PUBLIC, anon, authenticated;
