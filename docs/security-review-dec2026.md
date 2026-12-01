# Security review — December 2026

This is a focused source review and isolated regression test report, not a
penetration-test certification or proof of production database policy state.
No production customer records were created, modified, or disclosed in testing.

A read-only production probe of the three balance/aging RPCs used anonymous
credentials and zero UUIDs. All three returned HTTP 401 / PostgreSQL `42501`
(permission denied), confirming that anonymous execution was already blocked
there. This does not establish the effective rights of an authenticated member
of a different organization; that production path was not exercised.

## Confirmed source issues and fixes

| Area | Before | Change | Evidence |
| --- | --- | --- | --- |
| Financial read RPCs | Three `SECURITY DEFINER` functions accepted arbitrary organization IDs without a membership guard. Their invoker-security views inherited the privileged function owner. | Execute as the caller; remove PUBLIC/anonymous execution. | Real PostgreSQL test reproduced another organization's balance before the migration, then verified null/empty responses afterward and retained own-organization results. |
| Background queue | `ap_intake_queue_pick` inherited PUBLIC execution and returned private queued file payloads while locking rows across organizations. | Service-role-only execution; same restriction for the all-organization finance-health scheduler. | Actual queue function reproduced anonymous disclosure in an in-memory fixture; after migration anonymous and authenticated calls fail without consuming the queue, service-role processing still works. |
| Legacy helpers | Health, configuration and asset lookup helpers used owner privileges; numbering could advance another organization's counter. | Seventeen helpers execute with caller RLS and authenticated/service-role grants. Internal document-state recomputation is removed from client execution. | Actual health/numbering functions tested with two organizations and viewer/accountant policies. Other helper signatures and permissions are tested with metadata fixtures; their full business calculations are unchanged and not individually exercised here. |
| Storage bootstrap | Anonymous GET could create application buckets with the service role and return internal errors. | Authenticated operations POST using the existing cron secret; GET returns 405; failures are redacted. | Executable route tests verify no storage access occurs for missing/wrong/unconfigured secrets. |
| Diagnostics | Anonymous GET returned combined client/deploy logs. | Require the operations secret; retain no-store and credential redaction; normalize embedded newlines. | Route test denies public reads and verifies authorized redaction. |
| Deployment | Public status included raw build-log tails; fixed temporary environment backup could be readable under a permissive umask. | Publish only exit/time/commit metadata, use a private unique temporary backup and remove it on exit. | Contract test plus deployment-script review. |

Platform-administrator operations were also tested by executing every exported
handler with an ordinary authenticated organization owner. They reject the caller
before opening the privileged client. Organization ownership is not platform access.

## Deployment requirements

Application deployment alone does **not** apply SQL migrations. Apply these in order
using the database-owner migration connection, then verify production grants:

1. `20261201120000_finance_read_rpc_tenant_isolation.sql`
2. `20261201121000_background_rpc_privileges.sql`
3. `20261201122000_legacy_helper_tenant_isolation.sql`

Each migration is transactional and re-runnable, changes no financial amounts,
and preserves function bodies. Missing signatures stop the relevant transaction;
investigate schema drift instead of removing failing statements without review.

The production deploy script must use `scripts/bootstrap-storage.mjs` via
`node --env-file=.env`. It sends the existing `CRON_HOOK_SECRET` in memory to the
loopback-only bootstrap request; never put that secret in shell arguments or logs.
Existing legacy `deploy-status.txt` files containing logs must be overwritten by the
new deployment metadata (or removed) when releasing this change.

Run the executable security suite with:

```sh
node --test tests/security/*.mjs
```

PGlite is pinned as a development dependency. These SQL tests always run against
isolated PostgreSQL instances, require no credentials, and never skip silently.

## Dependency security update

The initial npm audit reported 23 affected dependency entries (8 critical, 8 high,
7 moderate). Compatible lockfile updates and removal of the unused direct Zod 3 dependency reduced this to **zero known advisories in npm audit**.
TanStack Start is pinned to `1.168.60`, with React Router `1.170.41` and router
plugin `1.168.42`; this release closes the
[server-function reflected-XSS advisory](https://github.com/TanStack/router/security/advisories/GHSA-qx66-fv34-fjm8)
while retaining the existing `inputValidator` API. The automatically selected
newer Start release removed that alias, so it was replaced with this verified
compatible patched release instead of changing every application validator.
Seroval resolves to `1.8.3`, beyond the fix for its
[serialized RegExp injection advisory](https://github.com/lxsmnsyc/seroval/security/advisories/GHSA-9wx9-5pv9-3349).
Vite resolves to `8.4.0` in the lockfile.

The unused direct dependency Zod `3.25.76` was affected by
[GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).
The published fix requires Zod `4.6.6` or later. Searches found no Zod imports in
application source, scripts or tests. `npm explain` confirmed the remaining
consumer was an optional peer compatible with v4, while TanStack already used
its own v4 dependency. Removing the unused direct dependency and refreshing
compatible optional peers eliminated that advisory. No application validators
were rewritten and no `npm audit fix --force` was used. A clean audit reports
known package advisories only and is not proof of complete application security.

Validation after the final dependency resolution: clean `npm ci`,
`npx tsc --noEmit`, all 62 combined regression tests (including security) and
`npm run build` passed with zero skipped tests. Deployment and live SQL
verification remain separate release checks.

## Remaining review scope

- Production RPC attributes, function grants, RLS policies and the migration
  ledger must be independently checked after applying the migrations.
- Historical core-table policies allow all organization members to write some
  draft business records. Posting/settlement RPCs have separate role checks;
  complete viewer/read-only enforcement across every direct-table write needs a
  dedicated role-by-operation integration suite against the deployed schema.
- Client log ingestion remains a best-effort public write endpoint for current
  browser diagnostics. Add authenticated ingestion, rate limiting and strict
  streamed body limits as a separate change; its read endpoint is now private.
- Public email/WhatsApp intake verifies signed payloads. WhatsApp tenant routing
  still uses `org_id` in the URL; move it to a server-controlled receiver mapping
  before enabling that channel for multiple independent organizations.
- Browser organization switching/cache isolation, every storage policy, every
  SQL RPC, backup restoration, external-provider permissions and full-user-flow
  penetration testing are outside this focused test proof.
