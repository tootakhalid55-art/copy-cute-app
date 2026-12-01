// Executable PostgreSQL integration proofs. Every test uses an isolated
// in-memory database and never contacts production.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const root = new URL("../../", import.meta.url);
const migrationPath = "supabase/migrations/20261201120000_finance_read_rpc_tenant_isolation.sql";

test("financial read RPC migration preserves caller RLS and restricted grants", async () => {
  const migration = await readFile(new URL(migrationPath, root), "utf8");
  for (const name of ["get_document_open_balance", "get_party_balance", "get_aging_buckets"]) {
    assert.match(migration, new RegExp(`ALTER FUNCTION public\\.${name}\\([^;]+SECURITY INVOKER;`));
    assert.match(migration, new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\([^;]+FROM PUBLIC, anon;`));
  }
});

test("actual RPCs cannot read another tenant after migration (PostgreSQL)", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;
      CREATE TABLE public.org_members(org_id uuid, user_id uuid);
      CREATE TABLE public.parties(id uuid PRIMARY KEY, org_id uuid, type text);
      CREATE TABLE public.documents(id uuid PRIMARY KEY, org_id uuid, party_id uuid, kind text, issue_date date, due_date date, amount numeric);
      ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.parties ENABLE ROW LEVEL SECURITY;
      CREATE POLICY documents_read ON public.documents FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.org_members m WHERE m.org_id=documents.org_id AND m.user_id=auth.uid()));
      CREATE POLICY parties_read ON public.parties FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.org_members m WHERE m.org_id=parties.org_id AND m.user_id=auth.uid()));
      GRANT SELECT ON public.org_members, public.documents, public.parties TO authenticated, service_role;
      CREATE VIEW public.document_open_balances WITH(security_invoker=true) AS
        SELECT id AS document_id, org_id, party_id, kind, issue_date, due_date, amount AS open_as_target, amount AS unapplied_as_source FROM public.documents;
      GRANT SELECT ON public.document_open_balances TO authenticated, service_role;
      INSERT INTO public.org_members VALUES
        ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011'),
        ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012');
      INSERT INTO public.parties VALUES
        ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001','customer'),
        ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000002','customer');
      INSERT INTO public.documents VALUES
        ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','invoice','2026-11-01','2026-11-01',100),
        ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000022','invoice','2026-11-01','2026-11-01',900);
    `);
    const partyView = await readFile(new URL("supabase/migrations/20260723155724_a33369ce-b212-4238-8ec9-be4a46d3d03c.sql", root), "utf8");
    await db.exec(partyView.slice(partyView.indexOf("CREATE OR REPLACE VIEW public.party_balances"), partyView.indexOf("GRANT SELECT ON public.party_balances TO service_role;") + "GRANT SELECT ON public.party_balances TO service_role;".length));
    const original = await readFile(new URL("supabase/migrations/20260723143610_d97f7cd5-cf4a-404b-96ec-00af4101f478.sql", root), "utf8");
    for (const name of ["get_document_open_balance", "get_party_balance", "get_aging_buckets"]) {
      const start = original.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
      await db.exec(original.slice(start, original.indexOf("$$;", start) + 3));
    }
    await db.exec("SET ROLE authenticated; SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000011';");
    const count = await db.query("SELECT COUNT(*)::int AS count FROM public.document_open_balances");
    assert.equal(count.rows[0].count, 1, "direct view already enforces RLS");
    const readOther = "SELECT public.get_document_open_balance('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000032') AS balance";
    assert.equal(Number((await db.query(readOther)).rows[0].balance), 900, "reproduce pre-fix SECURITY DEFINER leak");
    await db.exec("RESET ROLE;");
    await db.exec(await readFile(new URL(migrationPath, root), "utf8"));
    // Re-applying is safe and does not change function bodies or financial data.
    await db.exec(await readFile(new URL(migrationPath, root), "utf8"));
    await db.exec("SET ROLE authenticated;");
    assert.equal((await db.query(readOther)).rows[0].balance, null);
    assert.equal((await db.query("SELECT public.get_party_balance('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000022') AS balance")).rows[0].balance, null);
    assert.equal((await db.query("SELECT * FROM public.get_aging_buckets('00000000-0000-0000-0000-000000000002','customer','2026-12-01')")).rows.length, 0);
    const own = await db.query("SELECT * FROM public.get_aging_buckets('00000000-0000-0000-0000-000000000001','customer','2026-12-01')");
    assert.equal(Number(own.rows[0].d1_30), 100);
    assert.equal(Number(own.rows[0].total), 100);
    await db.exec("SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000012';");
    assert.equal(Number((await db.query(readOther)).rows[0].balance), 900);
    await db.exec("SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000013';");
    assert.equal((await db.query(readOther)).rows[0].balance, null);
    await db.exec("RESET ROLE; SET ROLE anon;");
    await assert.rejects(db.query(readOther), /permission denied/);
    await db.exec("RESET ROLE; SET ROLE service_role;");
    assert.equal(Number((await db.query(readOther)).rows[0].balance), 900);
  } finally {
    await db.close();
  }
});

test("background invoice queue is service-role only (PostgreSQL)", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.ap_intake_queue(id int PRIMARY KEY, org_id text, payload jsonb, status text, next_run_at timestamptz, attempts int, max_attempts int, locked_at timestamptz);
      INSERT INTO public.ap_intake_queue VALUES(1,'other-organization','{"fileDataUrl":"private-scanned-document"}','queued',now(),0,3,null);
      CREATE FUNCTION public.cron_run_finance_health_all() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
      CREATE FUNCTION public.run_finance_health_check(uuid) RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
    `);
    const original = await readFile(new URL("supabase/migrations/20260723174538_13d09e70-a3f9-4a89-a2d8-827a06cdcf73.sql", root), "utf8");
    const start = original.indexOf("CREATE OR REPLACE FUNCTION public.ap_intake_queue_pick(");
    await db.exec(original.slice(start, original.indexOf("$$;", start) + 3));
    await db.exec("SET ROLE anon;");
    const before = await db.query("SELECT * FROM public.ap_intake_queue_pick(1)");
    assert.equal(before.rows[0].payload.fileDataUrl, "private-scanned-document", "reproduce anonymous pre-fix payload disclosure");
    assert.equal(before.rows[0].status, "processing");
    await db.exec("RESET ROLE; UPDATE public.ap_intake_queue SET status='queued', attempts=0, locked_at=null;");
    const migration = await readFile(new URL("supabase/migrations/20261201121000_background_rpc_privileges.sql", root), "utf8");
    await db.exec(migration);
    await db.exec(migration);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`RESET ROLE; SET ROLE ${role};`);
      await assert.rejects(db.query("SELECT * FROM public.ap_intake_queue_pick(1)"), /permission denied/);
      await assert.rejects(db.query("SELECT public.cron_run_finance_health_all()"), /permission denied/);
    }
    await db.exec("RESET ROLE; SET ROLE anon;");
    await assert.rejects(db.query("SELECT public.run_finance_health_check(null)"), /permission denied/);
    await db.exec("RESET ROLE; SET ROLE service_role;");
    const after = await db.query("SELECT * FROM public.ap_intake_queue_pick(1)");
    assert.equal(after.rows.length, 1);
    assert.equal(after.rows[0].attempts, 1, "unauthorized requests did not consume the queue");
    assert.equal(after.rows[0].status, "processing");
    assert.equal(Number((await db.query("SELECT public.cron_run_finance_health_all() AS count")).rows[0].count), 1);
  } finally {
    await db.close();
  }
});

test("legacy financial helpers and numbering respect tenant and role policies (PostgreSQL)", async () => {
  const db = new PGlite();
  try {
    const migration = await readFile(new URL("supabase/migrations/20261201122000_legacy_helper_tenant_isolation.sql", root), "utf8");
    const signatures = [...migration.matchAll(/'(public\.[a-z_]+\([a-z,]+\))'/g)].map(match => match[1]);
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.numbering_sequences(id uuid DEFAULT gen_random_uuid() PRIMARY KEY, org_id uuid, branch_id uuid, fiscal_year_id uuid, doc_type text, prefix text DEFAULT '', suffix text DEFAULT '', padding int DEFAULT 5, next_number bigint DEFAULT 1);
      CREATE TABLE public.journal_entries(id uuid, org_id uuid, entry_number text, total_debit numeric, total_credit numeric, status text);
      ALTER TABLE public.numbering_sequences ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
      CREATE POLICY numbering_read ON public.numbering_sequences FOR SELECT TO authenticated USING (org_id=current_setting('test.org')::uuid);
      CREATE POLICY numbering_write ON public.numbering_sequences FOR ALL TO authenticated USING (org_id=current_setting('test.org')::uuid AND current_setting('test.role')='accountant') WITH CHECK (org_id=current_setting('test.org')::uuid AND current_setting('test.role')='accountant');
      CREATE POLICY journal_read ON public.journal_entries FOR SELECT TO authenticated USING (org_id=current_setting('test.org')::uuid);
      GRANT SELECT,INSERT,UPDATE ON public.numbering_sequences TO authenticated, service_role;
      GRANT SELECT ON public.journal_entries TO authenticated, service_role;
      INSERT INTO public.numbering_sequences(org_id,doc_type,prefix,next_number) VALUES
        ('00000000-0000-0000-0000-000000000001','invoice','INV-',100),
        ('00000000-0000-0000-0000-000000000002','invoice','INV-',900);
      INSERT INTO public.journal_entries VALUES
        ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','JE-A',100,50,'posted'),
        ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000002','JE-B',900,800,'posted');
      CREATE FUNCTION public.recompute_document_financial_state(uuid,uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT $$;
    `);
    // Other signatures are metadata fixtures: the migration changes attributes
    // and grants only, never their calculations or argument/result contracts.
    for (const signature of signatures.filter(value => !/next_document_number|hc_unbalanced_journals/.test(value))) {
      await db.exec(`CREATE FUNCTION ${signature} RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;`);
    }
    for (const [name, file] of [
      ["next_document_number", "20260723133959_816fd8fe-f1c1-46fe-bf4e-993692c1b6e7.sql"],
      ["hc_unbalanced_journals", "20260723155724_a33369ce-b212-4238-8ec9-be4a46d3d03c.sql"],
    ]) {
      const original = await readFile(new URL(`supabase/migrations/${file}`, root), "utf8");
      const start = original.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
      await db.exec(original.slice(start, original.indexOf("$$;", start) + 3));
    }
    await db.exec("SET ROLE authenticated; SET test.org='00000000-0000-0000-0000-000000000001'; SET test.role='accountant';");
    const otherNumber = "SELECT public.next_document_number('00000000-0000-0000-0000-000000000002',null,null,'invoice') AS number";
    const ownNumber = "SELECT public.next_document_number('00000000-0000-0000-0000-000000000001',null,null,'invoice') AS number";
    assert.equal((await db.query(otherNumber)).rows[0].number, "INV-00900", "reproduce cross-tenant sequence advance before fix");
    assert.equal((await db.query("SELECT * FROM public.hc_unbalanced_journals('00000000-0000-0000-0000-000000000002')")).rows[0].entry_number, "JE-B");
    await db.exec("RESET ROLE; UPDATE public.numbering_sequences SET next_number=900 WHERE org_id='00000000-0000-0000-0000-000000000002';");
    await db.exec(migration);
    await db.exec(migration);
    for (const signature of signatures) {
      const result = await db.query("SELECT prosecdef, has_function_privilege('anon',oid,'EXECUTE') AS anon_execute, has_function_privilege('authenticated',oid,'EXECUTE') AS user_execute FROM pg_proc WHERE oid=$1::regprocedure", [signature]);
      assert.deepEqual(result.rows[0], { prosecdef: false, anon_execute: false, user_execute: true }, signature);
    }
    await db.exec("SET ROLE authenticated;");
    await assert.rejects(db.query(otherNumber), /row-level security/);
    assert.equal((await db.query(ownNumber)).rows[0].number, "INV-00100");
    assert.equal((await db.query("SELECT * FROM public.hc_unbalanced_journals('00000000-0000-0000-0000-000000000002')")).rows.length, 0);
    assert.equal((await db.query("SELECT * FROM public.hc_unbalanced_journals('00000000-0000-0000-0000-000000000001')")).rows[0].entry_number, "JE-A");
    await assert.rejects(db.query("SELECT public.recompute_document_financial_state(null,null)"), /permission denied/);
    await db.exec("SET test.role='viewer';");
    await assert.rejects(db.query(ownNumber), /row-level security/);
    await db.exec("RESET ROLE;");
    const state = await db.query("SELECT next_number::int AS number FROM public.numbering_sequences ORDER BY org_id");
    assert.deepEqual(state.rows.map(row => row.number), [101, 900], "blocked requests do not advance sequence counters");
  } finally {
    await db.close();
  }
});
