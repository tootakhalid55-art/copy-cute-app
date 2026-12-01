import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ReportShell, DateRange, ReportTable, money } from "@/components/haseem/ReportShell";
import { FinancialReportStatus } from "@/components/haseem/FinancialReportStatus";
import { localReportDate } from "@/lib/accounting/financial-reports";
import { useFinancialReport } from "@/lib/accounting/use-financial-report";

export const Route = createFileRoute("/reports/profit-and-loss")({
  head: () => ({ meta: [{ title: "قائمة الدخل — كنار المحاسبية" }] }),
  component: PL,
});
function PL() {
  const today = localReportDate();
  const [from, setFrom] = useState(today.slice(0, 4) + "-01-01"),
    [to, setTo] = useState(today);
  const state = useFinancialReport(from, to),
    profit = state.report?.profit;
  const rows: [string, number][] = profit
    ? [
        ["صافي الإيرادات (بعد المردودات والتسويات)", profit.revenue],
        ["تكلفة المبيعات", -profit.cogs],
        ["مجمل الربح", profit.gross],
        ["المصروفات التشغيلية", -profit.expenses],
        ["إيرادات أخرى", profit.otherIncome],
        ["مصروفات أخرى", -profit.otherExpenses],
        ["صافي الربح / الخسارة", profit.net],
      ]
    : [];
  return (
    <ReportShell
      title="قائمة الدخل"
      subtitle="الأرباح والخسائر وفق القيود المرحلة"
      actionsDisabled={state.blocked}
      filters={<DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />}
      exportRows={() => ({
        headers: ["المنشأة", "من", "إلى", "العملة", "البند", "القيمة"],
        rows: rows.map((r) => [state.organization, from, to, state.currency, ...r]),
      })}
    >
      <FinancialReportStatus state={state} from={from} to={to} />
      {!state.error && profit && (
        <ReportTable
          headers={["البند", "القيمة"]}
          rows={rows.slice(0, -1).map(([label, value]) => [label, money(value)])}
          totalsRow={["صافي الربح / الخسارة", money(profit.net)]}
        />
      )}
      {!state.error && state.report && (
        <ReportTable
          headers={["الحساب", "صافي حركة الفترة (مدين موجب / دائن سالب)"]}
          rows={state.report.rows
            .filter(
              (r) =>
                ["revenue", "other_income", "cost_of_sales", "expense", "other_expense"].includes(
                  r.type,
                ) &&
                (r.debit || r.credit),
            )
            .map((r) => [r.account.code + " · " + r.account.name, money(r.debit - r.credit)])}
        />
      )}
    </ReportShell>
  );
}
