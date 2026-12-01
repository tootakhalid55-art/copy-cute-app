import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
async function load(path) {
  const text = await readFile(path, "utf8");
  const js = ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
}
const { csvCell, toCsv } = await load("src/lib/accounting/csv.ts");
const { readExportPages, loadExportCollection } = await load("src/lib/accounting/export-data.ts");
const { currentAging } = await load("src/lib/accounting/aging-report.ts");

test("spreadsheet export quotes multiline values, neutralizes text formulas and preserves negative numbers", () => {
  for (const value of ["=1+1", " +cmd", "\t@SUM(A1)", "-2+3"])
    assert.ok(csvCell(value).startsWith("\"'"));
  assert.equal(csvCell(-15.5), '"-15.5"');
  assert.equal(csvCell('الاسم "أ"\nسطر'), '"الاسم ""أ""\nسطر"');
  assert.ok(toCsv(["الاسم"], [["أ"]]).startsWith("\uFEFF"));
});

test("pagination exports beyond 1000 rows and never emits partial results after failure", async () => {
  const all = Array.from({ length: 1234 }, (_, i) => ({ id: String(i) }));
  const make =
    (fail = false, cap = false) =>
    () => ({
      order() {
        return this;
      },
      async range(from, to) {
        if (fail && from >= 500) return { error: { message: "page failed" } };
        return { data: all.slice(from, cap ? from + 100 : to + 1), count: all.length };
      },
    });
  assert.equal((await readExportPages(make())).length, 1234);
  await assert.rejects(readExportPages(make(true)), /page failed/);
  await assert.rejects(readExportPages(make(false, true)), /جميع/);
  await assert.rejects(
    readExportPages(() => ({
      order() {
        return this;
      },
      async range() {
        return { data: [{ id: "same" }, { id: "same" }] };
      },
    })),
    /تغيرت/,
  );
});

test("document and journal exports include all child lines and scope every request to the org", async () => {
  const calls = [];
  const client = {
    from(table) {
      const call = { table, filters: [] };
      calls.push(call);
      return {
        select() {
          return this;
        },
        eq(k, v) {
          call.filters.push([k, v]);
          return this;
        },
        in(k, v) {
          call.filters.push([k, v]);
          return this;
        },
        order() {
          return this;
        },
        async range(from, to) {
          const child = table === "document_lines" || table === "journal_lines";
          const rows = child
            ? Array.from({ length: 1102 }, (_, i) => ({
                id: String(i),
                document_id: "d",
                entry_id: "d",
                position: i,
                documents: { org_id: "org" },
                journal_entries: { org_id: "org" },
              }))
            : [{ id: "d", org_id: "org" }];
          return { data: rows.slice(from, to + 1), count: rows.length };
        },
      };
    },
  };
  const docs = await loadExportCollection(client, "org", "invoices");
  assert.equal(docs[0].lines.length, 1102);
  assert.equal(docs[0].lines[0].documents, undefined);
  const journal = await loadExportCollection(client, "org", "journal-entries");
  assert.equal(journal[0].lines.length, 1102);
  assert.ok(
    calls.every((c) => c.filters.some(([key, value]) => key.endsWith("org_id") && value === "org")),
  );
  await assert.rejects(loadExportCollection(client, "", "invoices"));
  await assert.rejects(loadExportCollection(client, "org", "users"));
});

test("aging uses remaining balances with exact boundary dates, currency and side segregation", () => {
  const at = "2026-12-01";
  const make = (id, days, extra = {}) => ({
    document_id: id,
    party_id: "p",
    kind: "invoice",
    currency: "SAR",
    issue_date: "2026-01-01",
    due_date: new Date(Date.parse(at) - days * 86400000).toISOString().slice(0, 10),
    open_as_target: "12.35",
    ...extra,
  });
  const docs = [0, 1, 30, 31, 60, 61, 90, 91].map((days) => make(String(days), days));
  docs.push(make("otherCurrency", 1, { currency: "USD", open_as_target: 999 }));
  docs.push(make("ap", 1, { kind: "bill", open_as_target: 600 }));
  docs.push(make("closed", 1, { open_as_target: 0 }));
  const row = currentAging(docs, { p: "عميل ومورد" }, "customer", "SAR", at)[0];
  assert.deepEqual(
    [row.current, row.d1_30, row.d31_60, row.d61_90, row.d91_plus],
    [12.35, 24.7, 24.7, 24.7, 12.35],
  );
  assert.equal(row.total, 98.8);
  assert.equal(row.count, 8);
  assert.equal(currentAging(docs, {}, "supplier", "SAR", at)[0].total, 600);
  assert.equal(currentAging(docs, {}, "customer", "USD", at)[0].total, 999);
});

test("aging exposes missing dates and invalid values instead of losing them", () => {
  const doc = {
    document_id: "d",
    party_id: null,
    kind: "invoice",
    currency: "SAR",
    due_date: null,
    issue_date: null,
    open_as_target: 15,
  };
  const row = currentAging([doc], {}, "customer", "SAR", "2026-12-01")[0];
  assert.equal(row.undated, 15);
  assert.equal(row.total, 15);
  assert.throws(() => currentAging([doc], {}, "customer", "SAR", "2026-02-30"));
  assert.throws(() =>
    currentAging([{ ...doc, open_as_target: "bad" }], {}, "customer", "SAR", "2026-12-01"),
  );
  assert.throws(
    () => currentAging([{ ...doc, currency: "" }], {}, "customer", "SAR", "2026-12-01"),
    /عملة/,
  );
});
