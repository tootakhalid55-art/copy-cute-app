export type MovementVoucher = {
  id: string;
  kind: string;
  status: string;
  issue_date: string | null;
  currency: string | null;
  grand_total: number | string;
  doc_number: string;
};
const postedStatuses = new Set(["posted", "paid", "partially_paid"]);
const voucherKinds = new Set(["receipt_voucher", "payment_voucher"]);
export function validVoucherDate(value: string | null): value is string {
  return (
    !!value &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function summarizeVoucherMovement(
  documents: MovementVoucher[],
  from: string,
  to: string,
  currency: string,
) {
  if (!validVoucherDate(from) || !validVoucherDate(to) || from > to)
    throw new Error("حدد فترة صحيحة؛ تاريخ البداية لا يتجاوز تاريخ النهاية");
  let receipts = 0,
    payments = 0;
  const issues: string[] = [],
    rows: MovementVoucher[] = [];
  for (const doc of documents) {
    if (
      !voucherKinds.has(doc.kind) ||
      !postedStatuses.has(doc.status) ||
      (doc.currency?.trim().toUpperCase() || "غير محددة") !== currency
    )
      continue;
    if (!validVoucherDate(doc.issue_date)) {
      issues.push(`تاريخ غير صالح للسند ${doc.doc_number}`);
      continue;
    }
    if (doc.issue_date < from || doc.issue_date > to) continue;
    const amount = Number(doc.grand_total);
    if (doc.grand_total == null || !Number.isFinite(amount) || amount < 0) {
      issues.push(`مبلغ غير صالح للسند ${doc.doc_number}`);
      continue;
    }
    rows.push(doc);
    if (doc.kind === "receipt_voucher") receipts += amount;
    else payments += amount;
  }
  const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  return {
    receipts: round(receipts),
    payments: round(payments),
    net: round(receipts - payments),
    issues,
    rows: rows.sort(
      (a, b) =>
        a.issue_date!.localeCompare(b.issue_date!) || a.doc_number.localeCompare(b.doc_number),
    ),
  };
}
