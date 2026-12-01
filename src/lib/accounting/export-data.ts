// Explicit allowlist; the caller's Supabase session and RLS remain authoritative.
// Never use a service-role client for user exports.
export const EXPORT_COLLECTIONS = [
  { key: "customers", label: "العملاء", table: "parties", party: "customer" },
  { key: "suppliers", label: "الموردون", table: "parties", party: "supplier" },
  { key: "items", label: "الأصناف", table: "items" },
  {
    key: "invoices",
    label: "فواتير المبيعات",
    table: "documents",
    kinds: ["sales_invoice", "standard_tax_invoice", "simplified_tax_invoice"],
  },
  { key: "quotations", label: "عروض الأسعار", table: "documents", kinds: ["sales_quotation"] },
  { key: "credit-notes", label: "الإشعارات الدائنة", table: "documents", kinds: ["credit_note"] },
  { key: "bills", label: "فواتير المشتريات", table: "documents", kinds: ["purchase_invoice"] },
  { key: "purchase-orders", label: "أوامر الشراء", table: "documents", kinds: ["purchase_order"] },
  { key: "debit-notes", label: "الإشعارات المدينة", table: "documents", kinds: ["debit_note"] },
  { key: "expenses", label: "المصروفات", table: "documents", kinds: ["expense_voucher"] },
  { key: "receipts", label: "سندات القبض", table: "documents", kinds: ["receipt_voucher"] },
  { key: "payments", label: "سندات الصرف", table: "documents", kinds: ["payment_voucher"] },
  { key: "accounts", label: "دليل الحسابات", table: "chart_of_accounts" },
  { key: "journal-entries", label: "القيود اليومية", table: "journal_entries" },
  { key: "allocations", label: "تخصيصات السداد", table: "payment_allocations" },
] as const;

export async function readExportPages(makeQuery: () => any, key = "id"): Promise<any[]> {
  const result: any[] = [];
  const seen = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const { data, error, count } = await makeQuery()
      .order(key, { ascending: true })
      .range(offset, offset + 499);
    if (error) throw new Error(error.message || "تعذر تحميل بيانات التصدير");
    if (!Array.isArray(data)) throw new Error("استجابة بيانات غير مكتملة");
    for (const row of data) {
      if (!row[key] || seen.has(row[key]))
        throw new Error("تغيرت البيانات أثناء القراءة؛ أعد المحاولة");
      seen.add(row[key]);
      result.push(row);
    }
    if (data.length < 500) {
      if (typeof count === "number" && count !== result.length)
        throw new Error("تعذر قراءة جميع السجلات؛ أعد المحاولة");
      return result;
    }
  }
}

export async function loadExportCollection(client: any, orgId: string, key: string) {
  if (!orgId) throw new Error("اختر المنشأة أولاً");
  const config = EXPORT_COLLECTIONS.find((item) => item.key === key);
  if (!config) throw new Error("مجموعة غير متاحة للتصدير");
  const records = await readExportPages(() => {
    let query = client.from(config.table).select("*", { count: "exact" }).eq("org_id", orgId);
    if ("party" in config) query = query.in("type", [config.party, "both"]);
    if ("kinds" in config) query = query.in("kind", config.kinds);
    return query;
  });
  if (!records.length || (config.table !== "documents" && config.table !== "journal_entries"))
    return records;
  const isDoc = config.table === "documents";
  const parent = config.table;
  const child = isDoc ? "document_lines" : "journal_lines";
  const fk = isDoc ? "document_id" : "entry_id";
  const children = await readExportPages(() => {
    let query = client
      .from(child)
      .select(`*, ${parent}!inner(org_id${isDoc ? ",kind" : ""})`, { count: "exact" })
      .eq(`${parent}.org_id`, orgId);
    if ("kinds" in config) query = query.in(`${parent}.kind`, config.kinds);
    return query;
  });
  const grouped = new Map<string, any[]>();
  for (const row of children) {
    const { [parent]: _parent, ...line } = row;
    const list = grouped.get(line[fk]) ?? [];
    list.push(line);
    grouped.set(line[fk], list);
  }
  return records.map((record) => ({
    ...record,
    lines: (grouped.get(record.id) ?? []).sort(
      (a, b) => (a.position ?? a.line_no ?? 0) - (b.position ?? b.line_no ?? 0),
    ),
  }));
}
