import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ReportShell, DateRange, ReportTable } from "@/components/haseem/ReportShell";
import { useAuth } from "@/lib/haseem/auth";
import { useOrg } from "@/lib/db/org";
import { calendarDate, dashboardCurrency } from "@/lib/accounting/dashboard-summary";
import { loadVoucherDocuments } from "@/lib/accounting/dashboard-data";
import { summarizeVoucherMovement } from "@/lib/accounting/voucher-movement";

export const Route = createFileRoute("/dashboard/cash-flow")({
  head: () => ({ meta: [{ title: "حركة سندات القبض والصرف — كنار المحاسبية" }] }),
  component: CFPage,
});
function CFPage() {
  const { user } = useAuth();
  const { ready, currentOrgId, currentOrg } = useOrg();
  const today = calendarDate();
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [choice, setChoice] = useState({ orgId: "", currency: "" });
  const currency =
    choice.orgId === currentOrgId
      ? choice.currency
      : dashboardCurrency(currentOrg?.currency || "SAR");
  const enabled = ready && !!user && !!currentOrgId;
  const query = useQuery({
    queryKey: ["voucher-movement", user?.id, currentOrgId],
    enabled,
    queryFn: () => loadVoucherDocuments(currentOrgId!),
    staleTime: 0,
    retry: 1,
  });
  const currencies = [
    ...new Set([
      dashboardCurrency(currentOrg?.currency || "SAR"),
      ...(query.data ?? []).map((d) => dashboardCurrency(d.currency)),
    ]),
  ].sort();
  const result = useMemo(() => {
    if (!enabled || !query.data) return { report: null, error: "" };
    try {
      return { report: summarizeVoucherMovement(query.data, from, to, currency), error: "" };
    } catch (e) {
      return { report: null, error: e instanceof Error ? e.message : "تعذر حساب التقرير" };
    }
  }, [enabled, query.data, from, to, currency]);
  const error = query.isError
    ? "تعذر تحميل جميع السندات؛ أعد المحاولة قبل اعتماد التقرير."
    : result.error;
  const report = result.report;
  const blocked = !enabled || query.isFetching || !!error || !report || report.issues.length > 0;
  const amount = (n: number) =>
    `${new Intl.NumberFormat("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ${currency}`;
  return (
    <ReportShell
      title="حركة سندات القبض والصرف"
      subtitle="ملخص السندات المرحّلة حسب تاريخ الإصدار، لكل عملة بصورة مستقلة"
      actionsDisabled={blocked}
      filters={
        <>
          <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <label className="text-xs flex flex-col gap-1">
            العملة
            <select
              className="border rounded-lg px-3 py-2 text-sm"
              value={currency}
              onChange={(e) => setChoice({ orgId: currentOrgId || "", currency: e.target.value })}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <button
            disabled={query.isFetching || !enabled}
            className="border rounded-lg px-3 py-2 text-sm disabled:opacity-50"
            onClick={() => void query.refetch()}
          >
            تحديث
          </button>
        </>
      }
      exportRows={() => ({
        headers: [
          "المنشأة",
          "من",
          "إلى",
          "العملة",
          "رقم السند",
          "التاريخ",
          "نوع السند",
          "المقبوضات",
          "المدفوعات",
        ],
        rows: (report?.rows ?? []).map((d) => [
          currentOrg?.name || "",
          from,
          to,
          currency,
          d.doc_number,
          d.issue_date || "",
          d.kind === "receipt_voucher" ? "قبض" : "صرف",
          d.kind === "receipt_voucher" ? Number(d.grand_total) : 0,
          d.kind === "payment_voucher" ? Number(d.grand_total) : 0,
        ]),
      })}
    >
      <p className="text-sm">
        {currentOrg?.name || "—"} · {from} إلى {to} · {currency}
      </p>
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
        هذا ملخص للسندات المرحّلة والمدفوعة حاليًا، وليس قائمة تدفقات نقدية أو رصيد البنك. لا تُخصم
        فواتير المصروفات هنا لأنها لا تثبت السداد. التحويلات الداخلية والقيود اليدوية واسترداد
        المدفوعات لا يشملها هذا الملخص.{" "}
        <Link to="/accounting/general-ledger" className="underline">
          راجع الأستاذ العام للحركة المحاسبية الكاملة
        </Link>
        .
      </div>
      {!enabled ? (
        <p role="status">اختر منشأة لعرض التقرير.</p>
      ) : query.isFetching ? (
        <p role="status">جارٍ تحميل جميع السندات…</p>
      ) : error ? (
        <p className="text-red-700" role="alert">
          {error}
        </p>
      ) : (
        report && (
          <>
            {report.issues.length > 0 && (
              <div role="alert" className="rounded-lg border border-red-200 p-3 text-red-700">
                <p>التقرير غير مكتمل؛ عالج البيانات التالية قبل التصدير:</p>
                <ul>
                  {report.issues.map((issue, i) => (
                    <li key={i}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}
            <ReportTable
              headers={["البند", "القيمة"]}
              rows={[
                ["سندات القبض المرحّلة", amount(report.receipts)],
                ["سندات الصرف المرحّلة", amount(report.payments)],
              ]}
              totalsRow={["صافي حركة السندات", amount(report.net)]}
            />
            <ReportTable
              headers={["رقم السند", "التاريخ", "النوع", "القيمة"]}
              rows={report.rows.map((d) => [
                d.doc_number,
                d.issue_date,
                d.kind === "receipt_voucher" ? "قبض" : "صرف",
                amount(Number(d.grand_total)),
              ])}
            />
            <p className="text-xs text-[#0f2a1d]/60">
              المسودات والسندات الملغاة وغير المرحّلة مستبعدة. يعتمد الملخص على الحالة الحالية
              للسند، ولا يعيد بناء الحالة التاريخية قبل إلغائه.
            </p>
          </>
        )
      )}
    </ReportShell>
  );
}
