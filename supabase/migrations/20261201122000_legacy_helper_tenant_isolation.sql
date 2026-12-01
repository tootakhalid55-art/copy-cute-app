-- Legacy helper RPCs accept arbitrary organization/entity IDs. Use caller RLS
-- for lookups and sequence writes, instead of the database owner's privileges.
-- Calls from an already authorized SECURITY DEFINER posting function retain
-- that function's effective role; normal client calls retain their own RLS.
BEGIN;

DO $$
DECLARE signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.find_open_period(uuid,date)',
    'public.resolve_account(uuid,uuid,text,text)',
    'public.validate_tax_code(uuid,text,date)',
    'public.validate_posting(uuid,jsonb)',
    'public.check_credit(uuid,uuid,numeric)',
    'public.next_document_number(uuid,uuid,uuid,text)',
    'public.fa_require_account(uuid,uuid,text)',
    'public.fa_simulate_run(uuid,date,uuid)',
    'public.fa_explain_schedule(uuid)',
    'public.hc_unbalanced_journals(uuid)',
    'public.hc_orphan_allocations(uuid)',
    'public.hc_duplicate_allocations(uuid)',
    'public.hc_negative_open_balances(uuid)',
    'public.hc_duplicate_journal_refs(uuid)',
    'public.hc_invalid_posting_sequences(uuid)',
    'public.hc_failed_posting_events(uuid)',
    'public.hc_settlement_mismatch(uuid)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s SECURITY INVOKER', signature);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', signature);
  END LOOP;
END $$;

-- Recalculation is an internal part of the controlled settlement/trigger path,
-- not a public command to mutate the state of an arbitrary invoice.
REVOKE ALL ON FUNCTION public.recompute_document_financial_state(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_document_financial_state(uuid,uuid) TO service_role;

COMMIT;
