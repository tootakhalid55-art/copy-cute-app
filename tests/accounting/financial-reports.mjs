import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source = await readFile("src/lib/accounting/financial-reports.ts", "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const {
  calculateFinancialReport: calculate,
  financialAccountLedger,
  financialAccountType,
  allFinancialPages,
  loadFinancialReportData,
} = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
function fixture() {
  const accounts = [
    ["cash", "asset", 1000],
    ["equity", "equity", 1000],
    ["revenue", "revenue", 0],
    ["vat", "liability", 0],
    ["expense", "expense", 0],
    ["cogs", "cost_of_sales", 0],
    ["other-income", "other_income", 0],
    ["other-expense", "other_expense", 0],
  ].map(([id, type, opening_balance], i) => ({
    id,
    org_id: "org",
    code: String(i),
    name: id,
    type,
    opening_balance,
  }));
  const data = { accounts, entries: [], lines: [] };
  const post = (id, date, lines, status = "posted") => {
    data.entries.push({
      id,
      org_id: "org",
      entry_number: id,
      entry_date: date,
      status,
      total_debit: lines.reduce((n, l) => n + l[1], 0),
      total_credit: lines.reduce((n, l) => n + l[2], 0),
    });
    data.lines.push(
      ...lines.map(([account_id, debit, credit], i) => ({
        id: `${id}-${i}`,
        org_id: "org",
        entry_id: id,
        account_id,
        line_no: i,
        debit,
        credit,
      })),
    );
  };
  return { data, post };
}
const report = (data) => calculate(data, "2026-07-01", "2026-09-30");

test("preserves signed contra movements, base currency and complete balance equation", () => {
  const { data, post } = fixture();
  post("prior-sale", "2026-06-30", [
    ["cash", 115, 0],
    ["revenue", 0, 100],
    ["vat", 0, 15],
  ]);
  post("refund", "2026-07-01", [
    ["revenue", 150, 0],
    ["vat", 22.5, 0],
    ["cash", 0, 172.5],
  ]);
  post("expense-refund", "2026-08-01", [
    ["cash", 20, 0],
    ["expense", 0, 20],
  ]);
  post("cogs", "2026-09-01", [
    ["cogs", 30, 0],
    ["cash", 0, 30],
  ]);
  post("other-income", "2026-09-01", [
    ["cash", 5, 0],
    ["other-income", 0, 5],
  ]);
  post("other-expense", "2026-09-01", [
    ["other-expense", 3, 0],
    ["cash", 0, 3],
  ]);
  post(
    "draft",
    "2026-09-30",
    [
      ["cash", 999, 0],
      ["revenue", 0, 999],
    ],
    "draft",
  );
  post("future", "2026-10-01", [
    ["cash", 999, 0],
    ["revenue", 0, 999],
  ]);
  const r = report(data);
  assert.deepEqual(r.issues, []);
  assert.equal(r.profit.revenue, -150);
  assert.equal(r.profit.expenses, -20);
  assert.equal(r.profit.cogs, 30);
  assert.equal(r.profit.net, -158);
  assert.equal(r.balance.assets, 934.5);
  assert.equal(r.balance.liabilities, -7.5);
  assert.equal(r.balance.equity, 1000);
  assert.equal(r.balance.unclosedEarnings, -58);
  assert.equal(r.balance.difference, 0);
  const ledger = financialAccountLedger(r, "cash", "2026-07-01");
  assert.equal(ledger.opening, 1115);
  assert.equal(ledger.closing, 934.5);
  assert.equal(ledger.lines.at(-1).running, ledger.closing);
  assert.equal(ledger.lines.length, 5);
  assert.equal(r.rows.find((row) => row.account.id === "equity").opening, -1000);
});

test("includes the original reversed journal and the separately dated reversing journal", () => {
  const { data, post } = fixture();
  post(
    "original",
    "2026-06-01",
    [
      ["cash", 200, 0],
      ["revenue", 0, 200],
    ],
    "reversed",
  );
  post("reverse", "2026-07-01", [
    ["revenue", 200, 0],
    ["cash", 0, 200],
  ]);
  const before = calculate(data, "2026-01-01", "2026-06-30"),
    after = report(data);
  assert.equal(before.balance.unclosedEarnings, 200);
  assert.equal(after.profit.net, -200);
  assert.equal(after.balance.unclosedEarnings, 0);
  assert.equal(after.balance.assets, 1000);
  assert.deepEqual(after.issues, []);
});

test("closing entries do not double count profit transferred to equity", () => {
  const { data, post } = fixture();
  post("sale", "2026-07-01", [
    ["cash", 50, 0],
    ["revenue", 0, 50],
  ]);
  post("close", "2026-09-30", [
    ["revenue", 50, 0],
    ["equity", 0, 50],
  ]);
  const r = report(data);
  assert.equal(r.balance.equity, 1050);
  assert.equal(r.balance.unclosedEarnings, 0);
  assert.equal(r.balance.difference, 0);
});

test("classification follows the explicit account type, not words in account names", () => {
  assert.equal(financialAccountType({ type: "asset", name: "Office rent deposit" }), "asset");
  assert.equal(
    financialAccountType({ type: "cost_of_sales", name: "Inventory cost" }),
    "cost_of_sales",
  );
  assert.equal(
    financialAccountType({ type: "other_income", name: "Bank interest" }),
    "other_income",
  );
});

test("invalid periods and incomplete/unbalanced journal data are visible", () => {
  const { data, post } = fixture();
  assert.throws(() => calculate(data, "2026-09-30", "2026-07-01"));
  assert.throws(() => calculate(data, "2026-02-30", "2026-07-01"));
  post("broken", "2026-08-01", [
    ["cash", 50, 0],
    ["revenue", 0, 50],
  ]);
  data.lines.pop();
  assert.ok(report(data).issues.some((issue) => issue.includes("broken")));
  assert.ok(report(data).issues.some((issue) => issue.includes("ميزان")));
  data.lines[0].account_id = "missing";
  assert.ok(report(data).issues.some((issue) => issue.includes("حساب مفقود")));
});

test("pagination reads beyond 1,000 and rejects any failed page", async () => {
  const all = Array.from({ length: 1501 }, (_, id) => ({ id }));
  const offsets = [];
  const make = () => ({
    order(column) {
      assert.equal(column, "id");
      return this;
    },
    async range(from, to) {
      offsets.push(from);
      return { data: all.slice(from, to + 1), error: null };
    },
  });
  assert.equal((await allFinancialPages(make)).length, 1501);
  assert.deepEqual(offsets, [0, 500, 1000, 1500]);
  await assert.rejects(
    () =>
      allFinancialPages(() => ({
        order() {
          return this;
        },
        async range(from) {
          return from ? { error: Error("page failed") } : { data: all.slice(0, 500) };
        },
      })),
    /page failed/,
  );
  await assert.rejects(
    () =>
      allFinancialPages(() => ({
        order() {
          return this;
        },
        async range() {
          return { data: all.slice(0, 500) };
        },
      })),
    /تغيرت/,
  );
});

test("loader scopes every query to the selected organization and rejects foreign responses", async () => {
  const calls = [];
  let leak = false;
  const client = {
    from(table) {
      const filters = [];
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters.push([key, value]);
          return this;
        },
        in(key, values) {
          assert.equal(key, "status");
          assert.deepEqual(values, ["posted", "reversed"]);
          return this;
        },
        order() {
          return this;
        },
        async range() {
          calls.push({ table, filters });
          return { data: leak ? [{ id: "foreign", org_id: "another" }] : [], error: null };
        },
      };
    },
  };
  await loadFinancialReportData(client, "org");
  assert.equal(calls.length, 3);
  for (const call of calls) assert.deepEqual(call.filters, [["org_id", "org"]]);
  leak = true;
  await assert.rejects(() => loadFinancialReportData(client, "org"), /منشأة/);
  await assert.rejects(() => loadFinancialReportData(client, ""));
});
