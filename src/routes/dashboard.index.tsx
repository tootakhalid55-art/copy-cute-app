import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOrg } from "@/lib/db/org";
import { Shell } from "@/components/haseem/Shell";
import { useAuth } from "@/lib/haseem/auth";
import {
  calendarDate,
  dashboardCurrency,
  summarizeDashboard,
  SALES_KINDS,
  PURCHASE_KINDS,
} from "@/lib/accounting/dashboard-summary";
import { loadDashboardData } from "@/lib/accounting/dashboard-data";
import {
  Plus,
  RefreshCw,
  AlertTriangle,
  ArrowUpRight,
  FileText,
  Receipt,
  Wallet,
  ScanLine,
  BarChart3,
} from "lucide-react";

export const Route = createFileRoute("/dashboard/")({
  head: () => ({ meta: [{ title: "لوحة الأعمال — كنار المحاسبية" }] }),
  component: DashboardPage,
});
const number = (value: number) =>
  new Intl.NumberFormat("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    value,
  );
const card = "rounded-xl bg-white border border-[#eceae2] p-5";
function documentListPath(kind: string) {
  if (SALES_KINDS.includes(kind)) return "/sales/invoices";
  if (PURCHASE_KINDS.includes(kind)) return "/purchases/bills";
  if (kind === "receipt_voucher") return "/cash/receipts";
  if (kind === "payment_voucher") return "/cash/payments";
  if (kind === "credit_note") return "/sales/credit-notes";
  if (kind === "debit_note") return "/purchases/debit-notes";
  if (kind === "sales_quotation") return "/sales/quotations";
  if (kind === "purchase_order") return "/purchases/purchase-orders";
  if (kind === "expense_voucher") return "/expenses";
  return "/accounting";
}

function DashboardPage() {
  const { user } = useAuth();
  const { currentOrgId, currentOrg, ready } = useOrg();
  const [period, setPeriod] = useState("month");
  const [currencyChoice, setCurrencyChoice] = useState({ orgId: "", currency: "" });
  const today = calendarDate();
  const from =
    period === "month"
      ? `${today.slice(0, 7)}-01`
      : period === "year"
        ? `${today.slice(0, 4)}-01-01`
        : "";
  const query = useQuery({
    queryKey: ["business-dashboard", user?.id, currentOrgId],
    enabled: ready && !!user && !!currentOrgId,
    queryFn: () => loadDashboardData(currentOrgId!),
    staleTime: 30_000,
    retry: 1,
  });
  const baseCurrency = dashboardCurrency(currentOrg?.currency || "SAR");
  const currency = currencyChoice.orgId === currentOrgId ? currencyChoice.currency : baseCurrency;
  const currencies = useMemo(
    () =>
      [
        ...new Set([
          baseCurrency,
          ...(query.data?.documents ?? []).map((d) => dashboardCurrency(d.currency)),
          ...(query.data?.balances ?? []).map((b) => dashboardCurrency(b.currency)),
        ]),
      ].sort(),
    [query.data, baseCurrency],
  );
  const summary = useMemo(
    () =>
      query.data
        ? summarizeDashboard(query.data.documents, query.data.balances, currency, today, from)
        : null,
    [query.data, currency, today, from],
  );
  const amount = (value: number) => `${number(value)} ${currency}`;
  const usable = ready && !!currentOrgId && !query.isError && !!summary;

  return (
    <Shell>
      <section className="rounded-xl bg-[#eaf5ee] border border-[#cfe6d7] p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">لوحة الأعمال</h1>
            <p className="text-sm text-[#0f2a1d]/70 mt-1">
              أهلاً {user?.name} — {currentOrg?.name || "اختر منشأتك"}
            </p>
          </div>
          <button
            type="button"
            disabled={query.isFetching || !currentOrgId}
            onClick={() => void query.refetch()}
            className="flex items-center gap-2 text-sm rounded-lg border border-[#cfe6d7] bg-white px-3 py-2 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${query.isFetching ? "animate-spin" : ""}`} /> تحديث
            البيانات
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-3 mt-5">
          <label className="text-xs space-y-1">
            <span className="block">فترة نشاط الفواتير</span>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="block rounded-lg border border-[#cfe6d7] bg-white p-2 text-sm"
            >
              <option value="month">الشهر الحالي</option>
              <option value="year">السنة الحالية</option>
              <option value="all">كل الفترات حتى اليوم</option>
            </select>
          </label>
          <label className="text-xs space-y-1">
            <span className="block">العملة</span>
            <select
              value={currency}
              onChange={(e) =>
                setCurrencyChoice({ orgId: currentOrgId || "", currency: e.target.value })
              }
              className="block rounded-lg border border-[#cfe6d7] bg-white p-2 text-sm"
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-[#0f2a1d]/70 pb-2">
            تاريخ المتابعة: {today} · العملات معروضة بصورة منفصلة
          </p>
        </div>
      </section>

      {!ready || (currentOrgId && query.isPending) ? (
        <section className={card} role="status">
          جارٍ تحميل مؤشرات المنشأة…
        </section>
      ) : !currentOrgId ? (
        <section className={card}>اختر منشأة لعرض بيانات أعمالك.</section>
      ) : query.isError ? (
        <section className="rounded-xl border border-red-200 p-6 bg-red-50" role="alert">
          <h2 className="font-semibold">تعذر تحميل لوحة الأعمال</h2>
          <p className="text-sm mt-2">
            لم تُعرض أرصدة ناقصة. تحقق من الاتصال ثم اضغط «تحديث البيانات» لإعادة المحاولة.
          </p>
        </section>
      ) : null}

      {usable && summary && (
        <>
          {summary.invalidRows > 0 && (
            <div
              className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm"
              role="alert"
            >
              توجد {summary.invalidRows} سجلات بتواريخ أو مبالغ غير صالحة، استُبعدت من المؤشرات.
              راجع المستندات قبل الاعتماد على الإجماليات.
            </div>
          )}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <KPI
              label="قيمة فواتير المبيعات"
              value={amount(summary.sales)}
              detail="ضمن الفترة المختارة، شاملة الضريبة"
            />
            <KPI
              label="قيمة فواتير المشتريات"
              value={amount(summary.purchases)}
              detail="ضمن الفترة المختارة، شاملة الضريبة"
            />
            <KPI
              label="رصيد فواتير العملاء المفتوح"
              value={amount(summary.customer.total)}
              detail="كل الفترات · بعد التسويات المسجلة"
            />
            <KPI
              label="رصيد فواتير الموردين المفتوح"
              value={amount(summary.supplier.total)}
              detail="كل الفترات · بعد التسويات المسجلة"
            />
          </section>
          <p className="text-xs text-[#0f2a1d]/60">
            قيم الفواتير تمثل النشاط قبل الإشعارات الدائنة والمدينة، وليست صافي الربح. الأرصدة
            المفتوحة تخص الفواتير ولا تشمل الدفعات غير المخصصة.{" "}
            <Link to="/reports/profit-and-loss" className="underline">
              عرض قائمة الدخل المحاسبية
            </Link>
          </p>
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className={card}>
              <div className="flex justify-between gap-2">
                <h2 className="font-semibold">متابعة التحصيل</h2>
                <Link to="/reports/aged-receivables" className="text-xs underline">
                  أعمار العملاء
                </Link>
              </div>
              <p className="text-2xl font-bold text-[#a3492c] mt-3">
                {amount(summary.customer.overdue)}
              </p>
              <p className="text-sm mt-1">متأخر على {summary.customer.overdueCount} فاتورة</p>
              <p className="text-xs mt-3">
                مستحق اليوم وخلال 7 أيام: {amount(summary.customer.dueSoon)}
              </p>
              {summary.customer.missingDue > 0 && (
                <p className="text-xs text-amber-700 mt-2">
                  {summary.customer.missingDue} فاتورة دون تاريخ استحقاق صحيح
                </p>
              )}
            </div>
            <div className={card}>
              <div className="flex justify-between gap-2">
                <h2 className="font-semibold">التزامات الموردين</h2>
                <Link to="/reports/aged-payables" className="text-xs underline">
                  أعمار الموردين
                </Link>
              </div>
              <p className="text-2xl font-bold text-[#a3492c] mt-3">
                {amount(summary.supplier.overdue)}
              </p>
              <p className="text-sm mt-1">متأخر على {summary.supplier.overdueCount} فاتورة</p>
              <p className="text-xs mt-3">
                مستحق اليوم وخلال 7 أيام: {amount(summary.supplier.dueSoon)}
              </p>
              {summary.supplier.missingDue > 0 && (
                <p className="text-xs text-amber-700 mt-2">
                  {summary.supplier.missingDue} فاتورة دون تاريخ استحقاق صحيح
                </p>
              )}
            </div>
          </section>
          <section className={card}>
            <h2 className="font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> قائمة المتابعة
            </h2>
            <p className="text-xs text-[#0f2a1d]/60 mt-1">
              الأقدم أولاً · عرض أول 8 من {summary.attention.length} فاتورة متأخرة أو قريبة
              الاستحقاق
            </p>
            {summary.attention.length === 0 ? (
              <p className="text-sm py-6 text-[#0f2a1d]/60">
                لا توجد فواتير متأخرة أو مستحقة خلال الأيام السبعة القادمة بهذه العملة.
              </p>
            ) : (
              <ul className="divide-y divide-[#eceae2] mt-3">
                {summary.attention.slice(0, 8).map((row) => (
                  <li key={row.id}>
                    <Link
                      to={row.side === "customer" ? "/sales/invoices/$id" : "/purchases/bills/$id"}
                      params={{ id: row.id }}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-[#fafaf7]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-words">
                          {row.name} · {row.ref}
                        </p>
                        <p className="text-xs text-[#0f2a1d]/60 mt-1">
                          {row.side === "customer" ? "تحصيل من عميل" : "سداد لمورد"} · {row.due} ·{" "}
                          <span className={row.overdue ? "text-red-700" : "text-amber-700"}>
                            {row.overdue ? "متأخرة" : "قريبة الاستحقاق"}
                          </span>
                        </p>
                      </div>
                      <span className="text-sm font-semibold tabular-nums">
                        {amount(row.amount)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <TaskLink to="/sales/invoices" title="مسودات المبيعات" count={summary.draftsSales} />
            <TaskLink
              to="/purchases/bills"
              title="مسودات المشتريات"
              count={summary.draftsPurchases}
            />
            <div className={card}>
              <span className="block text-sm">مستندات بانتظار الموافقة</span>
              <strong className="block text-xl mt-1">{summary.pendingApproval}</strong>
            </div>
          </section>
          {summary.pendingDocuments.length > 0 && (
            <section className={card}>
              <h2 className="font-semibold">بانتظار المراجعة والاعتماد</h2>
              <p className="text-xs text-[#0f2a1d]/60 mt-1">
                أقدم 5 مستندات · افتح قائمة المستندات لمراجعتها وفق صلاحياتك
              </p>
              <ul className="divide-y divide-[#eceae2] mt-3">
                {summary.pendingDocuments.slice(0, 5).map((doc) => (
                  <li key={doc.id}>
                    <Link
                      to={documentListPath(doc.kind)}
                      className="block py-3 text-sm hover:bg-[#fafaf7]"
                    >
                      {doc.doc_number} · {doc.party_snapshot?.name || "—"}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {summary.documentCount === 0 && (
            <section className="rounded-xl bg-[#fdfcf4] border border-dashed border-[#d9d3b8] p-5">
              <h2 className="font-semibold">ابدأ تسجيل أعمالك</h2>
              <p className="text-sm mt-1">
                لا توجد مستندات بهذه العملة. استخدم إجراءات الأعمال أدناه لإنشاء فاتورة أو تسجيل
                مشترياتك.
              </p>
            </section>
          )}
          <section className={card}>
            <h2 className="font-semibold">آخر المستندات ضمن الفترة</h2>
            {summary.recent.length === 0 ? (
              <p className="py-6 text-sm text-[#0f2a1d]/60">
                لا توجد مستندات معتمدة في الفترة المختارة.
              </p>
            ) : (
              <ul className="divide-y divide-[#eceae2] mt-3">
                {summary.recent.map((doc) => {
                  const to = documentListPath(doc.kind);
                  return (
                    <li key={doc.id}>
                      <Link
                        to={to}
                        className="flex flex-wrap justify-between gap-3 py-3 hover:bg-[#fafaf7]"
                      >
                        <div>
                          <p className="text-sm font-medium">
                            {doc.doc_number} · {doc.party_snapshot?.name || "—"}
                          </p>
                          <p className="text-xs text-[#0f2a1d]/60">{doc.issue_date}</p>
                        </div>
                        <span className="text-sm font-semibold">
                          {amount(Number(doc.grand_total))}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
      <section className={card}>
        <h2 className="font-semibold mb-3">إجراءات الأعمال</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
          <Shortcut to="/sales/invoices/new" title="فاتورة مبيعات" icon={<Plus />} />
          <Shortcut to="/sales/quotations/new" title="عرض سعر" icon={<FileText />} />
          <Shortcut to="/purchases/scan" title="مسح المشتريات" icon={<ScanLine />} />
          <Shortcut to="/cash/receipts" title="سند قبض" icon={<Wallet />} />
          <Shortcut to="/cash/payments" title="سند صرف" icon={<Receipt />} />
          <Shortcut to="/reports/profit-and-loss" title="التقارير المالية" icon={<BarChart3 />} />
        </div>
      </section>
    </Shell>
  );
}
function KPI({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl bg-white border border-[#eceae2] p-4">
      <div className="text-sm text-[#0f2a1d]/70">{label}</div>
      <div className="text-xl font-bold mt-2 tabular-nums break-words">{value}</div>
      <div className="text-xs text-[#0f2a1d]/60 mt-2">{detail}</div>
    </div>
  );
}
function TaskLink({
  to,
  title,
  count,
}: {
  to: "/sales/invoices" | "/purchases/bills";
  title: string;
  count: number;
}) {
  return (
    <Link
      to={to}
      className="rounded-xl bg-white border border-[#eceae2] p-4 flex items-center justify-between"
    >
      <span>
        <span className="block text-sm">{title}</span>
        <strong className="block text-xl mt-1">{count}</strong>
      </span>
      <ArrowUpRight className="w-4 h-4" />
    </Link>
  );
}
function Shortcut({
  to,
  title,
  icon,
}: {
  to:
    | "/sales/invoices/new"
    | "/sales/quotations/new"
    | "/purchases/scan"
    | "/cash/receipts"
    | "/cash/payments"
    | "/reports/profit-and-loss";
  title: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      className="flex flex-col items-center justify-center gap-2 rounded-lg border border-[#eceae2] p-4 text-xs hover:bg-[#eaf5ee] [&_svg]:w-5 [&_svg]:h-5"
    >
      {icon}
      {title}
    </Link>
  );
}
