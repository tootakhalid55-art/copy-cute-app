-- Background jobs operate across organizations with the service role.
-- They must never inherit PostgreSQL's default PUBLIC function execution.
BEGIN;

REVOKE ALL ON FUNCTION public.ap_intake_queue_pick(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ap_intake_queue_pick(integer) TO service_role;

REVOKE ALL ON FUNCTION public.cron_run_finance_health_all() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_run_finance_health_all() TO service_role;

-- The per-org health function checks membership for signed-in callers, while
-- allowing the service-role scheduler without a user ID. Anonymous calls must
-- be blocked at the function privilege boundary.
REVOKE ALL ON FUNCTION public.run_finance_health_check(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_finance_health_check(uuid) TO authenticated, service_role;

COMMIT;
