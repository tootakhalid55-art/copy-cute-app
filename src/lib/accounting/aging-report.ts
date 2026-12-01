export type OpenAgingDocument = {
  document_id: string;
  party_id: string | null;
  kind: string;
  currency: string;
  issue_date: string | null;
  due_date: string | null;
  open_as_target: number | string;
};
export type CurrentAgingRow = {
  partyId: string;
  name: string;
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d91_plus: number;
  undated: number;
  total: number;
  count: number;
};
function dateValue(value: string | null): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}
/** Age CURRENT settlement balances. This deliberately does not promise historical balances. */
export function currentAging(
  docs: OpenAgingDocument[],
  names: Record<string, string>,
  type: "customer" | "supplier",
  currency: string,
  classificationDate: string,
) {
  const at = dateValue(classificationDate);
  if (at === null) throw new Error("تاريخ التصنيف غير صالح");
  const grouped = new Map<string, CurrentAgingRow>();
  for (const doc of docs) {
    if (doc.kind !== (type === "customer" ? "invoice" : "bill")) continue;
    if (!/^[A-Z]{3}$/.test(doc.currency || ""))
      throw new Error("توجد فاتورة بلا عملة صالحة؛ صحح بياناتها قبل اعتماد التقرير");
    if (doc.currency !== currency) continue;
    const value = Number(doc.open_as_target);
    if (!Number.isFinite(value)) throw new Error("رصيد غير صالح؛ راجع سلامة البيانات");
    const cents = Math.round(value * 100);
    if (cents <= 0) continue;
    const id = doc.party_id ?? "unassigned";
    const row = grouped.get(id) ?? {
      partyId: id,
      name: names[id] ?? "طرف غير محدد",
      current: 0,
      d1_30: 0,
      d31_60: 0,
      d61_90: 0,
      d91_plus: 0,
      undated: 0,
      total: 0,
      count: 0,
    };
    const due = dateValue(doc.due_date);
    const days = due === null ? null : Math.floor((at - due) / 86400000);
    const bucket =
      days === null
        ? "undated"
        : days <= 0
          ? "current"
          : days <= 30
            ? "d1_30"
            : days <= 60
              ? "d31_60"
              : days <= 90
                ? "d61_90"
                : "d91_plus";
    row[bucket] += cents;
    row.total += cents;
    row.count++;
    grouped.set(id, row);
  }
  return [...grouped.values()]
    .sort((a, b) => b.total - a.total)
    .map((row) => ({
      ...row,
      current: row.current / 100,
      d1_30: row.d1_30 / 100,
      d31_60: row.d31_60 / 100,
      d61_90: row.d61_90 / 100,
      d91_plus: row.d91_plus / 100,
      undated: row.undated / 100,
      total: row.total / 100,
    }));
}
