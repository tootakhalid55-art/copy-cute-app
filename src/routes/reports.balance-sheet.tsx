import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ReportShell, ReportTable, money } from "@/components/haseem/ReportShell";
import { FinancialReportStatus } from "@/components/haseem/FinancialReportStatus";
import { localReportDate } from "@/lib/accounting/financial-reports";
import { useFinancialReport } from "@/lib/accounting/use-financial-report";

export const Route = createFileRoute("/reports/balance-sheet")({
  head: () => ({ meta: [{ title: "الميزانية العمومية — كنار المحاسبية" }] }),
  component: BS,
});
function BS() {
  const [to, setTo] = useState(localReportDate());
  const state = useFinancialReport("0001-01-01", to),
    balance = state.report?.balance;
  const rows: [string, number][] = balance
    ? [
        ["الأصول", balance.assets],
        ["الالتزامات", balance.liabilities],
        ["حقوق الملكية", balance.equity],
        ["الأرباح / الخسائر غير المقفلة", balance.unclosedEarnings],
        ["فرق المطابقة", balance.difference],
      ]
    : [];
  return (
    <ReportShell
      title="الميزانية العمومية"
      subtitle="المركز المالي في التاريخ المحدد"
      actionsDisabled={state.blocked}
      filters={
        <label className="flex flex-col gap-1 text-xs">
          حتى تاريخ
          <input
            className="rounded-lg border p-2 text-sm"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      }
      exportRows={() => ({
        headers: ["المنشأة", "حتى", "العملة", "البند", "القيمة"],
        rows: rows.map((r) => [state.organization, to, state.currency, ...r]),
      })}
    >
      <FinancialReportStatus state={state} to={to} />
      {!state.error && balance && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ReportTable
            headers={["الأصول", "الرصيد"]}
            rows={state
              .report!.rows.filter((r) => r.type === "asset" && r.closing)
              .map((r) => [r.account.code + " · " + r.account.name, money(r.closing)])}
            totalsRow={["إجمالي الأصول", money(balance.assets)]}
          />
          <ReportTable
            headers={["الالتزامات وحقوق الملكية", "الرصيد"]}
            rows={[
              ...state
                .report!.rows.filter((r) => ["liability", "equity"].includes(r.type) && r.closing)
                .map((r) => [r.account.code + " · " + r.account.name, money(-r.closing)]),
              ["الأرباح / الخسائر غير المقفلة", money(balance.unclosedEarnings)],
            ]}
            totalsRow={[
              "الإجمالي",
              money(balance.liabilities + balance.equity + balance.unclosedEarnings),
            ]}
          />
        </div>
      )}
      {!state.error && balance && (
        <p className="text-sm">
          فرق المطابقة: {money(balance.difference)}. تتضمن الأرباح غير المقفلة أرصدة حسابات الدخل
          التي لم تُرحّل إلى حقوق الملكية.
        </p>
      )}
    </ReportShell>
  );
}
