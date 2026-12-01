import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source = await readFile("src/lib/accounting/voucher-movement.ts", "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { summarizeVoucherMovement } = await import(
  "data:text/javascript;base64," + Buffer.from(js).toString("base64")
);
const voucher = (id, more = {}) => ({
  id,
  doc_number: id,
  kind: "receipt_voucher",
  status: "posted",
  issue_date: "2026-12-01",
  currency: "SAR",
  grand_total: 100,
  ...more,
});
const calculate = (docs) => summarizeVoucherMovement(docs, "2026-12-01", "2026-12-31", "SAR");
test("only posted vouchers contribute; expense invoices cannot be counted as cash twice", () => {
  const report = calculate([
    voucher("receipt"),
    voucher("payment", { kind: "payment_voucher", grand_total: 30 }),
    voucher("expense", { kind: "expense_voucher", grand_total: 30 }),
    voucher("draft", { status: "draft" }),
    voucher("cancelled", { status: "cancelled" }),
    voucher("issued", { status: "issued" }),
    voucher("approval", { status: "approved" }),
  ]);
  assert.equal(report.receipts, 100);
  assert.equal(report.payments, 30);
  assert.equal(report.net, 70);
  assert.equal(report.rows.length, 2);
});
test("currencies and period boundaries remain separate", () => {
  const report = calculate([
    voucher("first"),
    voucher("last", { issue_date: "2026-12-31", status: "paid" }),
    voucher("partial", { status: "partially_paid" }),
    voucher("before", { issue_date: "2026-11-30" }),
    voucher("after", { issue_date: "2027-01-01" }),
    voucher("usd", { currency: "USD" }),
    voucher("unknown", { currency: null }),
  ]);
  assert.equal(report.receipts, 300);
  assert.equal(report.rows.length, 3);
});
test("invalid data is explicitly reported and invalid periods rejected", () => {
  const report = calculate([
    voucher("date", { issue_date: "2026-02-30" }),
    voucher("amount", { grand_total: "NaN" }),
    voucher("negative", { grand_total: -2 }),
    voucher("missing", { grand_total: null }),
  ]);
  assert.equal(report.issues.length, 4);
  assert.equal(report.receipts, 0);
  assert.throws(() => summarizeVoucherMovement([], "", "2026-12-31", "SAR"));
  assert.throws(() => summarizeVoucherMovement([], "2027-01-01", "2026-12-31", "SAR"));
});
test("large datasets and decimal totals are retained", () => {
  const report = calculate(
    Array.from({ length: 1234 }, (_, id) => voucher(String(id), { grand_total: 0.1 })),
  );
  assert.equal(report.rows.length, 1234);
  assert.equal(report.receipts, 123.4);
});
