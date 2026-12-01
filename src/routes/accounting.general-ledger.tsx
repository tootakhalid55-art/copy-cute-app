import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ReportShell, DateRange, ReportTable, money } from "@/components/haseem/ReportShell";
import { FinancialReportStatus } from "@/components/haseem/FinancialReportStatus";
import { financialAccountLedger, localReportDate } from "@/lib/accounting/financial-reports";
import { useFinancialReport } from "@/lib/accounting/use-financial-report";

export const Route = createFileRoute("/accounting/general-ledger")({
  head: () => ({ meta: [{ title: "الأستاذ العام — كنار المحاسبية" }] }),
  component: GLPage,
});
function GLPage() {
  const today = localReportDate();
  const [accountId, setAccountId] = useState("");
  const [from, setFrom] = useState(today.slice(0, 4) + "-01-01"),
    [to, setTo] = useState(today);
  const state = useFinancialReport(from, to);
  const selected = state.report?.rows.find((r) => r.account.id === accountId)?.account;
  const ledger =
    state.report && selected ? financialAccountLedger(state.report, accountId, from) : null;
  const headers = ["التاريخ", "المرجع", "البيان", "مدين", "دائن", "الرصيد"];
  const rows = ledger
    ? [
        [from, "", "رصيد بداية الفترة شاملاً الحركات السابقة", 0, 0, ledger.opening],
        ...ledger.lines.map((line) => [
          line.date,
          line.ref,
          line.memo,
          line.debit,
          line.credit,
          line.running,
        ]),
      ]
    : [];
  return (
    <ReportShell
      title="الأستاذ العام"
      subtitle={selected ? selected.code + " · " + selected.name : "اختر حسابًا لعرض حركاته"}
      actionsDisabled={state.blocked || !selected}
      filters={
        <>
          <label className="flex flex-col gap-1 text-xs">
            الحساب
            <select
              value={selected ? accountId : ""}
              onChange={(e) => setAccountId(e.target.value)}
              className="min-w-[240px] rounded-lg border bg-white p-2 text-sm"
            >
              <option value="">— اختر —</option>
              {state.report?.rows.map((r) => (
                <option key={r.account.id} value={r.account.id}>
                  {r.account.code} · {r.account.name}
                </option>
              ))}
            </select>
          </label>
          <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        </>
      }
      exportRows={() => ({
        headers: ["المنشأة", "الحساب", "من", "إلى", "العملة", ...headers],
        rows: rows.map((r) => [
          state.organization,
          (selected?.code || "") + " · " + (selected?.name || ""),
          from,
          to,
          state.currency,
          ...r,
        ]),
      })}
    >
      <FinancialReportStatus state={state} from={from} to={to} />
      {!state.error && ledger && (
        <>
          <p className="text-xs text-muted-foreground">الرصيد الموجب مدين والسالب دائن.</p>
          <ReportTable
            headers={headers}
            rows={rows.map((r) => r.map((value, i) => (i >= 3 ? money(Number(value)) : value)))}
            totalsRow={[
              "الإجمالي",
              "",
              "",
              money(ledger.debit),
              money(ledger.credit),
              money(ledger.closing),
            ]}
          />
        </>
      )}
    </ReportShell>
  );
}
