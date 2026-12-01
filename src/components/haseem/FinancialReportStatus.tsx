import type { useFinancialReport } from "@/lib/accounting/use-financial-report";
export function FinancialReportStatus({
  state,
  from,
  to,
}: {
  state: ReturnType<typeof useFinancialReport>;
  from?: string;
  to: string;
}) {
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap justify-between gap-2 rounded-xl border bg-white p-3">
        <div>
          <strong>{state.organization}</strong> · {from ? `${from} — ${to}` : `حتى ${to}`} · العملة
          الأساسية: {state.currency}
        </div>
        <button
          type="button"
          className="text-[#0f6b3a] underline print:hidden disabled:opacity-50"
          disabled={state.loading || !state.enabled}
          onClick={state.refresh}
        >
          تحديث البيانات
        </button>
      </div>
      {!state.enabled ? (
        <p role="status">اختر منشأة مصرحًا بها لعرض التقرير.</p>
      ) : state.loading ? (
        <p role="status">جارٍ تحميل القيود والحسابات كاملة…</p>
      ) : null}
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
          {state.error}
        </p>
      )}
      {!!state.report?.issues.length && (
        <div role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">
          <strong>التقرير يحتاج مراجعة؛ الطباعة والتصدير متوقفان.</strong>
          <ul className="list-inside list-disc">
            {state.report.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        القيود المرحلة وعكوسها فقط. الأرصدة الافتتاحية موجبة في الجانب الطبيعي للحساب؛ المبالغ
        السالبة تعكس الجانب. يُحتسب رصيد بداية الفترة مع الحركات السابقة.
      </p>
    </div>
  );
}
