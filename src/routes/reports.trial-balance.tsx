import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ReportShell, DateRange, ReportTable, money } from "@/components/haseem/ReportShell";
import { FinancialReportStatus } from "@/components/haseem/FinancialReportStatus";
import { localReportDate } from "@/lib/accounting/financial-reports";
import { useFinancialReport } from "@/lib/accounting/use-financial-report";

export const Route = createFileRoute("/reports/trial-balance")({
  head: () => ({ meta: [{ title: "ميزان المراجعة — كنار المحاسبية" }] }),
  component: TB,
});
function TB() {
  const today = localReportDate();
  const [from, setFrom] = useState(today.slice(0, 4) + "-01-01"),
    [to, setTo] = useState(today);
  const state = useFinancialReport(from, to);
  const rows = (state.report?.rows || []).filter(
    (r) => r.opening || r.debit || r.credit || r.closing,
  );
  const sides = (value: number) => [Math.max(0, value), Math.max(0, -value)];
  const values = rows.map((r) => [...sides(r.opening), r.debit, r.credit, ...sides(r.closing)]);
  const totals = values.reduce((sum, row) => sum.map((n, i) => n + row[i]), [0, 0, 0, 0, 0, 0]);
  const headers = [
    "الرقم",
    "الحساب",
    "افتتاحي مدين",
    "افتتاحي دائن",
    "حركة مدين",
    "حركة دائن",
    "ختامي مدين",
    "ختامي دائن",
  ];
  return (
    <ReportShell
      title="ميزان المراجعة"
      subtitle="أرصدة افتتاحية وحركة الفترة وأرصدة ختامية"
      actionsDisabled={state.blocked}
      filters={<DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />}
      exportRows={() => ({
        headers: ["المنشأة", "من", "إلى", "العملة", ...headers],
        rows: rows.map((r, i) => [
          state.organization,
          from,
          to,
          state.currency,
          r.account.code,
          r.account.name,
          ...values[i],
        ]),
      })}
    >
      <FinancialReportStatus state={state} from={from} to={to} />
      {!state.error && state.report && (
        <ReportTable
          headers={headers}
          rows={rows.map((r, i) => [r.account.code, r.account.name, ...values[i].map(money)])}
          totalsRow={["", "الإجمالي", ...totals.map(money)]}
        />
      )}
    </ReportShell>
  );
}
