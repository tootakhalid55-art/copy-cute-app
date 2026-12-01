import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
const load = async (file, replace = (source) => source) => {
  const source = replace(await readFile(file, "utf8"));
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
};
const { summarizeDashboard, dashboardCurrency } = await load(
  "src/lib/accounting/dashboard-summary.ts",
);
const doc = (id, more = {}) => ({
  id,
  doc_number: id,
  kind: "sales_invoice",
  status: "posted",
  currency: "SAR",
  issue_date: "2026-12-01",
  due_date: "2026-12-10",
  grand_total: 1150,
  ...more,
});
const balance = (id, more = {}) => ({
  document_id: id,
  kind: "invoice",
  status: "posted",
  currency: "SAR",
  issue_date: "2026-11-01",
  due_date: "2026-11-30",
  open_as_target: 650,
  ...more,
});
const summarize = (docs, balances = [], currency = "SAR") =>
  summarizeDashboard(docs, balances, currency, "2026-12-01", "2026-12-01");

test("activity respects currency, finalized status, period, and future dates", () => {
  const result = summarize([
    doc("real"),
    doc("usd", { currency: "USD" }),
    doc("draft", { status: "draft" }),
    doc("cancelled", { status: "cancelled" }),
    doc("pending", { status: "pending_approval" }),
    doc("before", { issue_date: "2026-11-30" }),
    doc("future", { issue_date: "2026-12-02" }),
  ]);
  assert.equal(result.sales, 1150);
  assert.equal(result.draftsSales, 1);
  assert.equal(result.pendingApproval, 1);
  assert.deepEqual(
    result.recent.map((d) => d.id),
    ["real"],
  );
});
test("balances use settlement values and sum all rows before limiting the action list", () => {
  const rows = Array.from({ length: 12 }, (_, i) => balance(String(i), { open_as_target: 10 }));
  const result = summarize([], rows);
  assert.equal(result.customer.total, 120);
  assert.equal(result.customer.overdue, 120);
  assert.equal(result.customer.overdueCount, 12);
  assert.equal(result.attention.length, 12);
});
test("due today is upcoming not overdue; 7-day boundary is inclusive; missing dates stay unclassified", () => {
  const result = summarize(
    [],
    [
      balance("past", { open_as_target: 1 }),
      balance("today", { due_date: "2026-12-01", open_as_target: 2 }),
      balance("7days", { due_date: "2026-12-08", open_as_target: 3 }),
      balance("8days", { due_date: "2026-12-09", open_as_target: 4 }),
      balance("missing", { due_date: null, open_as_target: 5 }),
    ],
  );
  assert.equal(result.customer.total, 15);
  assert.equal(result.customer.overdue, 1);
  assert.equal(result.customer.dueSoon, 5);
  assert.equal(result.customer.missingDue, 1);
});
test("supplier balances are separate; credit notes, USD, cancelled and future documents do not inflate receivables", () => {
  const result = summarize(
    [doc("real", { party_snapshot: { name: "Client" } })],
    [
      balance("real"),
      balance("vendor", { kind: "bill", open_as_target: 100 }),
      balance("credit", { kind: "credit_note" }),
      balance("fx", { currency: "USD" }),
      balance("cancel", { status: "cancelled" }),
      balance("future", { issue_date: "2026-12-02" }),
    ],
  );
  assert.equal(result.customer.total, 650);
  assert.equal(result.supplier.total, 100);
  assert.equal(result.attention.find((r) => r.id === "real").name, "Client");
});
test("invalid dates and nonfinite amounts are flagged, missing currency never silently becomes SAR", () => {
  const result = summarize(
    [
      doc("bad", { issue_date: "2026-02-30" }),
      doc("nan", { grand_total: "NaN" }),
      doc("unknown", { currency: null }),
    ],
    [balance("infinite", { open_as_target: Infinity })],
  );
  assert.equal(result.sales, 0);
  assert.equal(result.invalidRows, 3);
  assert.equal(dashboardCurrency(null), "غير محددة");
  assert.throws(() => summarizeDashboard([], [], "SAR", "2026-02-30", ""));
});

const calls = [];
globalThis.__dashboardClient = {
  from(table) {
    return {
      select(columns) {
        calls.push([table, "select", columns]);
        return this;
      },
      eq(key, value) {
        calls.push([table, "eq", key, value]);
        return this;
      },
      in(key, value) {
        calls.push([table, "in", key, value]);
        return this;
      },
      gt() {
        return this;
      },
      order(key) {
        calls.push([table, "order", key]);
        return this;
      },
      async range() {
        return { data: [], error: null };
      },
    };
  },
};
const { allDashboardPages, loadDashboardData, loadVoucherDocuments } = await load(
  "src/lib/accounting/dashboard-data.ts",
  (source) =>
    source.replace(
      /import \{ supabase \} from [^;]+;/,
      "const supabase = globalThis.__dashboardClient;",
    ),
);
test("paginator reads beyond both 500 and 1000 records with a stable key", async () => {
  const rows = Array.from({ length: 1123 }, (_, id) => ({ id, document_id: id }));
  let count = 0;
  const result = await allDashboardPages(
    () => ({
      order(key) {
        assert.equal(key, "document_id");
        return this;
      },
      async range(start, end) {
        count++;
        return { data: rows.slice(start, end + 1), error: null };
      },
    }),
    "document_id",
  );
  assert.equal(result.length, 1123);
  assert.equal(count, 3);
});
test("paginator fails instead of showing partial totals after a later page error", async () => {
  await assert.rejects(
    () =>
      allDashboardPages(() => ({
        order() {
          return this;
        },
        async range(start) {
          return start
            ? { data: null, error: new Error("offline") }
            : { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null };
        },
      })),
    /offline/,
  );
});
test("every dashboard query is scoped to the requested organization, and an empty scope is rejected", async () => {
  await assert.rejects(() => loadDashboardData(""));
  await loadDashboardData("org-A");
  assert.deepEqual(
    calls.filter((c) => c[1] === "eq"),
    [
      ["documents", "eq", "org_id", "org-A"],
      ["document_open_balances", "eq", "org_id", "org-A"],
    ],
  );
});
test("voucher loader is scoped and only requests receipt/payment documents", async () => {
  const start = calls.length;
  await assert.rejects(() => loadVoucherDocuments(""));
  await loadVoucherDocuments("org-B");
  assert.deepEqual(
    calls.slice(start).filter((c) => c[1] === "eq"),
    [["documents", "eq", "org_id", "org-B"]],
  );
  assert.deepEqual(
    calls.slice(start).filter((c) => c[1] === "in"),
    [["documents", "in", "kind", ["receipt_voucher", "payment_voucher"]]],
  );
});
test("pagination refuses duplicate IDs, changing counts, and truncated responses", async () => {
  await assert.rejects(
    () =>
      allDashboardPages(() => ({
        order() {
          return this;
        },
        async range() {
          return { data: [{ id: "same" }, { id: "same" }], error: null };
        },
      })),
    /تغيرت/,
  );
  await assert.rejects(
    () =>
      allDashboardPages(() => ({
        order() {
          return this;
        },
        async range(start) {
          return start
            ? { data: [], error: null, count: 501 }
            : { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null, count: 500 };
        },
      })),
    /تغيرت/,
  );
  await assert.rejects(
    () =>
      allDashboardPages(() => ({
        order() {
          return this;
        },
        async range() {
          return { data: [{ id: 1 }], error: null, count: 10 };
        },
      })),
    /لم تكتمل/,
  );
});
