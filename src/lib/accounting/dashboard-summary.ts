/** Business activity, not a substitute for the ledger financial statements. */
export type DashboardDocument = {
  id: string;
  kind: string;
  status: string;
  doc_number: string;
  issue_date: string | null;
  due_date: string | null;
  currency: string | null;
  grand_total: number | string;
  party_snapshot?: { name?: string } | null;
  created_at?: string;
};
export type DashboardBalance = {
  document_id: string;
  kind: string;
  status: string;
  currency: string | null;
  issue_date: string | null;
  due_date: string | null;
  open_as_target: number | string;
  doc_number?: string;
};
export const SALES_KINDS = [
  "sales_invoice",
  "standard_tax_invoice",
  "simplified_tax_invoice",
  "invoice",
];
export const PURCHASE_KINDS = ["purchase_invoice", "bill"];
const FINAL_STATUSES = new Set(["posted", "paid", "partially_paid", "issued", "archived"]);
export function calendarDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function dateOnly(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
}
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export function dashboardCurrency(value: string | null | undefined) {
  return value?.trim().toUpperCase() || "غير محددة";
}
export function summarizeDashboard(
  documents: DashboardDocument[],
  balances: DashboardBalance[],
  currency: string,
  today: string,
  from: string,
) {
  const date = dateOnly(today);
  if (!date || (from && (!dateOnly(from) || from > date)))
    throw new Error("الفترة المحددة غير صحيحة");
  const week = new Date(`${date}T12:00:00Z`);
  week.setUTCDate(week.getUTCDate() + 7);
  const nextWeek = week.toISOString().slice(0, 10);
  const docs = documents.filter((d) => dashboardCurrency(d.currency) === currency);
  const byId = new Map(documents.map((d) => [d.id, d]));
  let invalidRows = 0;
  const inPeriod = docs.filter((d) => {
    if (!FINAL_STATUSES.has(d.status)) return false;
    const issued = dateOnly(d.issue_date);
    if (!issued || !Number.isFinite(Number(d.grand_total))) {
      invalidRows++;
      return false;
    }
    return issued <= date && (!from || issued >= from);
  });
  const sum = (kinds: string[]) =>
    round(
      inPeriod
        .filter((d) => kinds.includes(d.kind))
        .reduce((total, d) => total + Number(d.grand_total), 0),
    );
  const open = balances
    .filter((b) => dashboardCurrency(b.currency) === currency && FINAL_STATUSES.has(b.status))
    .flatMap((b) => {
      const side = SALES_KINDS.includes(b.kind)
        ? "customer"
        : PURCHASE_KINDS.includes(b.kind)
          ? "supplier"
          : null;
      if (!side) return [];
      const amount = Number(b.open_as_target);
      const issued = dateOnly(b.issue_date);
      if (!Number.isFinite(amount) || !issued) {
        invalidRows++;
        return [];
      }
      if (amount <= 0.009 || issued > date) return [];
      // Missing due dates are explicitly flagged; do not invent a payment term.
      const due = dateOnly(b.due_date);
      const doc = byId.get(b.document_id);
      return [
        {
          id: b.document_id,
          side,
          amount: round(amount),
          due,
          overdue: !!due && due < date,
          dueSoon: !!due && due >= date && due <= nextWeek,
          ref: doc?.doc_number || b.doc_number || "—",
          name: doc?.party_snapshot?.name || "طرف غير محدد",
        },
      ];
    });
  const totals = (side: string) => {
    const rows = open.filter((b) => b.side === side);
    return {
      total: round(rows.reduce((s, b) => s + b.amount, 0)),
      overdue: round(rows.filter((b) => b.overdue).reduce((s, b) => s + b.amount, 0)),
      dueSoon: round(rows.filter((b) => b.dueSoon).reduce((s, b) => s + b.amount, 0)),
      missingDue: rows.filter((b) => !b.due).length,
      overdueCount: rows.filter((b) => b.overdue).length,
    };
  };
  return {
    sales: sum(SALES_KINDS),
    purchases: sum(PURCHASE_KINDS),
    customer: totals("customer"),
    supplier: totals("supplier"),
    invalidRows,
    draftsSales: docs.filter((d) => d.status === "draft" && SALES_KINDS.includes(d.kind)).length,
    draftsPurchases: docs.filter((d) => d.status === "draft" && PURCHASE_KINDS.includes(d.kind))
      .length,
    pendingApproval: docs.filter((d) => d.status === "pending_approval").length,
    pendingDocuments: docs
      .filter((d) => d.status === "pending_approval")
      .sort((a, b) => (a.created_at || "").localeCompare(b.created_at || "")),
    attention: open
      .filter((b) => b.overdue || b.dueSoon)
      .sort(
        (a, b) =>
          Number(b.overdue) - Number(a.overdue) ||
          (a.due || "").localeCompare(b.due || "") ||
          b.amount - a.amount,
      ),
    recent: [...inPeriod]
      .sort(
        (a, b) =>
          (b.issue_date || "").localeCompare(a.issue_date || "") ||
          (b.created_at || "").localeCompare(a.created_at || ""),
      )
      .slice(0, 8),
    documentCount: docs.length,
  };
}
