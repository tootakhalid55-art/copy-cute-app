import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const asModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const guardSource = await readFile(new URL("src/lib/cron-auth.server.ts", root), "utf8");
const guard = asModule(ts.transpileModule(guardSource, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText);

async function route(path, fixtures) {
  const key = `security-test-${path}`;
  globalThis[key] = fixtures;
  const source = (await readFile(new URL(path, root), "utf8"))
    .replace(/import \{ createFileRoute \} from "@tanstack\/react-router";/, "const createFileRoute = () => config => config;")
    .replace('"@/lib/cron-auth.server"', JSON.stringify(guard))
    .replace('import("@/integrations/supabase/client.server")', `Promise.resolve(globalThis[${JSON.stringify(key)}])`)
    .replaceAll('import("node:fs")', `Promise.resolve(globalThis[${JSON.stringify(key)}])`);
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return (await import(asModule(compiled))).Route.server.handlers;
}

test("storage bootstrap refuses public access before touching privileged storage", async () => {
  const previous = process.env.CRON_HOOK_SECRET;
  process.env.CRON_HOOK_SECRET = "operations-test-secret";
  let calls = 0;
  const handlers = await route("src/routes/api/public/ensure-storage.ts", {
    supabaseAdmin: { storage: { createBucket: async () => { calls++; return { error: null }; } } },
  });
  try {
    const get = await handlers.GET();
    assert.equal(get.status, 405);
    assert.equal(get.headers.get("allow"), "POST");
    for (const secret of [undefined, "wrong", "operations-test-secreu"]) {
      const request = new Request("https://example.test/api/public/ensure-storage", {
        method: "POST", headers: secret ? { "x-cron-secret": secret } : {},
      });
      assert.equal((await handlers.POST({ request })).status, 401);
    }
    assert.equal(calls, 0);
    const request = new Request("https://example.test/api/public/ensure-storage", { method: "POST", headers: { "x-cron-secret": process.env.CRON_HOOK_SECRET } });
    const response = await handlers.POST({ request });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
    assert.equal(calls, 5);
    delete process.env.CRON_HOOK_SECRET;
    assert.equal((await handlers.POST({ request })).status, 401);
    assert.equal(calls, 5);
  } finally {
    if (previous === undefined) delete process.env.CRON_HOOK_SECRET;
    else process.env.CRON_HOOK_SECRET = previous;
  }
});

test("diagnostic reads require operations authorization and redact logged credentials", async () => {
  const previous = process.env.CRON_HOOK_SECRET;
  process.env.CRON_HOOK_SECRET = "diagnostic-test-secret";
  let reads = 0;
  const handlers = await route("src/routes/api/public/client-log.ts", {
    existsSync: () => true,
    readFileSync: () => { reads++; return "failure: password=private-password\napi_key=private-api-key"; },
  });
  try {
    for (const suffix of ["", "?what=deploy"]) {
      const denied = await handlers.GET({ request: new Request(`https://example.test/api/public/client-log${suffix}`) });
      assert.equal(denied.status, 401);
      assert.equal(reads, 0);
    }
    const response = await handlers.GET({ request: new Request("https://example.test/api/public/client-log", { headers: { "x-cron-secret": process.env.CRON_HOOK_SECRET } }) });
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.equal(reads, 1);
    assert.doesNotMatch(body, /private-password|private-api-key/);
    assert.match(body, /redacted/);
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally {
    if (previous === undefined) delete process.env.CRON_HOOK_SECRET;
    else process.env.CRON_HOOK_SECRET = previous;
  }
});

test("public deployment status includes metadata only, and bootstrap keeps secret out of CLI arguments", async () => {
  const deploy = await readFile(new URL("scripts/vps-deploy.sh", root), "utf8");
  const publish = deploy.slice(deploy.indexOf("publish_status()"), deploy.indexOf("trap publish_status EXIT"));
  assert.doesNotMatch(publish, /tail -n|grep -vi/);
  assert.match(deploy, /umask 077/);
  assert.match(deploy, /mktemp \/tmp\/canar-env-backup/);
  assert.match(deploy, /node --env-file=/);
  assert.doesNotMatch(deploy, /curl.*x-cron-secret/);
});
