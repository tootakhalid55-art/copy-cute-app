import { supabase } from "@/integrations/supabase/client";
import type { DashboardDocument, DashboardBalance } from "./dashboard-summary";

/** Stable pagination avoids Supabase's default row limit silently changing KPIs. */
export async function allDashboardPages<T>(makeQuery: () => any, id = "id"): Promise<T[]> {
  const result: T[] = [];
  const seen = new Set<unknown>();
  let expectedCount: number | undefined;
  for (let offset = 0; ; offset += 500) {
    const { data, error, count } = await makeQuery()
      .order(id)
      .range(offset, offset + 499);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("تعذر قراءة بيانات لوحة الأعمال");
    if (typeof count === "number") {
      if (expectedCount !== undefined && count !== expectedCount)
        throw new Error("تغيرت بيانات لوحة الأعمال أثناء التحميل؛ أعد التحديث");
      expectedCount = count;
    }
    for (const row of data) {
      const key = row?.[id];
      if (key == null || key === "" || seen.has(key))
        throw new Error("تغيرت بيانات لوحة الأعمال أثناء التحميل؛ أعد التحديث");
      seen.add(key);
    }
    result.push(...data);
    if (data.length < 500) {
      if (expectedCount !== undefined && result.length !== expectedCount)
        throw new Error("لم تكتمل بيانات لوحة الأعمال؛ أعد التحديث");
      return result;
    }
  }
}
export async function loadDashboardData(orgId: string) {
  if (!orgId) throw new Error("اختر المنشأة أولاً");
  const [documents, balances] = await Promise.all([
    allDashboardPages<DashboardDocument>(() =>
      supabase
        .from("documents")
        .select(
          "id,kind,status,doc_number,issue_date,due_date,currency,grand_total,party_snapshot,created_at",
          { count: "exact" },
        )
        .eq("org_id", orgId),
    ),
    allDashboardPages<DashboardBalance>(
      () =>
        supabase
          .from("document_open_balances")
          .select(
            "document_id,kind,status,currency,issue_date,due_date,open_as_target,doc_number",
            { count: "exact" },
          )
          .eq("org_id", orgId)
          .gt("open_as_target", 0),
      "document_id",
    ),
  ]);
  return { documents, balances };
}

export async function loadVoucherDocuments(orgId: string) {
  if (!orgId) throw new Error("اختر المنشأة أولاً");
  return allDashboardPages<DashboardDocument>(() =>
    supabase
      .from("documents")
      .select("id,kind,status,doc_number,issue_date,currency,grand_total", { count: "exact" })
      .eq("org_id", orgId)
      .in("kind", ["receipt_voucher", "payment_voucher"]),
  );
}
