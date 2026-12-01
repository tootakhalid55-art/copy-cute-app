-- Read RPCs must not elevate callers above the RLS policies of their views.
-- These three functions were SECURITY DEFINER without a membership check.
-- Keep their result contracts and calculations; execute as the caller instead.
BEGIN;

ALTER FUNCTION public.get_document_open_balance(uuid, uuid) SECURITY INVOKER;
ALTER FUNCTION public.get_party_balance(uuid, uuid) SECURITY INVOKER;
ALTER FUNCTION public.get_aging_buckets(uuid, text, date) SECURITY INVOKER;

-- Do not allow unauthenticated execution, even if default privileges changed.
REVOKE ALL ON FUNCTION public.get_document_open_balance(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_party_balance(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_aging_buckets(uuid, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_document_open_balance(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_party_balance(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_aging_buckets(uuid, text, date) TO authenticated, service_role;

COMMIT;
