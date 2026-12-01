import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/db/org";
import { useAuth } from "@/lib/haseem/auth";
import { currentAging, type OpenAgingDocument } from "@/lib/accounting/aging-report";
import { readExportPages } from "@/lib/accounting/export-data";
import { ReportShell, ReportTable, money } from "./ReportShell";

export function AgedReport({
  partyType,
  title,
  subtitle,
  partyLabel,
}: {
  partyType: "customer" | "supplier";
  title: string;
  subtitle: string;
  partyLabel: string;
}) {
  const { currentOrgId, currentOrg, ready } = useOrg();
  const { user } = useAuth();
  const scope = ready && user && currentOrgId ? `${user.id}:${currentOrgId}` : "";
  const [asof, setAsof] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date()),
  );
  const [currency, setCurrency] = useState("");
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    docs: OpenAgingDocument[];
    names: Record<string, string>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setSnapshot(null);
    setLoading(true);
    setError("");
    setCurrency("");
    if (!currentOrgId || !scope) {
      setLoading(false);
      return;
    }
    Promise.all([
      readExportPages(
        () =>
          supabase
            .from("document_open_balances")
            .select("document_id,party_id,kind,currency,issue_date,due_date,open_as_target", {
              count: "exact",
            })
            .eq("org_id", currentOrgId)
            .in("kind", ["invoice", "bill"])
            .in("status", ["posted", "paid", "partially_paid", "issued", "archived"])
            .gt("open_as_target", 0),
        "document_id",
      ),
      readExportPages(() =>
        supabase.from("parties").select("id,name", { count: "exact" }).eq("org_id", currentOrgId),
      ),
    ])
      .then(([docs, parties]) => {
        if (active)
          setSnapshot({
            scope,
            docs,
            names: Object.fromEntries(parties.map((p) => [p.id, p.name])),
          });
      })
      .catch(() => {
        if (active) setError("تعذر تحميل تقرير الذمم. أعد المحاولة؛ لم يتم اعتبار الأرصدة صفراً.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentOrgId, scope, retry]);
  const data = scope && snapshot?.scope === scope ? snapshot : null;
  const currencies = useMemo(
    () =>
      [
        ...new Set([
          currentOrg?.currency || "SAR",
          ...(data?.docs ?? []).map((d) => d.currency).filter((c) => /^[A-Z]{3}$/.test(c || "")),
        ]),
      ].sort(),
    [data, currentOrg?.currency],
  );
  const selectedCurrency = currencies.includes(currency) ? currency : currentOrg?.currency || "SAR";
  const report = useMemo(() => {
    try {
      return {
        rows: currentAging(data?.docs ?? [], data?.names ?? {}, partyType, selectedCurrency, asof),
        error: "",
      };
    } catch (e: any) {
      return { rows: [], error: e.message as string };
    }
  }, [data, partyType, selectedCurrency, asof]);
  const rows = report.rows.filter(
    (r) => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const keys = ["current", "d1_30", "d31_60", "d61_90", "d91_plus", "undated", "total"] as const;
  const totals = keys.map(
    (key) => rows.reduce((sum, r) => sum + Math.round(r[key] * 100), 0) / 100,
  );
  const failure = error || report.error;
  const disabled = loading || !data || !!failure;
  const headers = [
    partyLabel,
    "غير مستحق",
    "1–30 يوم",
    "31–60",
    "61–90",
    "أكثر من 90",
    "بلا تاريخ",
    "الإجمالي",
  ];
  return (
    <ReportShell
      title={title}
      subtitle={subtitle}
      actionsDisabled={disabled}
      filters={
        <>
          <label className="text-xs flex items-center gap-2">
            تاريخ تصنيف التأخر{" "}
            <input
              type="date"
              value={asof}
              onChange={(e) => setAsof(e.target.value)}
              className="border rounded-lg px-2 py-1.5"
            />
          </label>
          <label className="text-xs flex items-center gap-2">
            العملة{" "}
            <select
              value={selectedCurrency}
              onChange={(e) => setCurrency(e.target.value)}
              className="border rounded-lg px-2 py-1.5"
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <input
            aria-label={"بحث باسم " + partyLabel}
            placeholder={"بحث باسم " + partyLabel}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border rounded-lg px-2 py-1.5 text-xs"
          />
          <button
            disabled={loading}
            onClick={() => setRetry((v) => v + 1)}
            className="text-sm underline disabled:opacity-50"
          >
            تحديث التقرير
          </button>
        </>
      }
      exportRows={() => ({
        headers: ["العملة", "تاريخ التصنيف", ...headers],
        rows: [
          ...rows.map((r) => [selectedCurrency, asof, r.name, ...keys.map((k) => r[k])]),
          [selectedCurrency, asof, "إجمالي النتائج", ...totals],
        ],
      })}
    >
      <p className="text-sm">
        {currentOrg?.name} · {selectedCurrency} · تاريخ التصنيف: {asof}
      </p>
      <p className="text-xs text-[#0f2a1d]/65">
        أرصدة الفواتير المفتوحة حالياً بعد تخصيصات السداد؛ تاريخ التصنيف يغيّر شرائح التأخر فقط ولا
        يعيد بناء رصيد تاريخي. الدفعات غير المخصصة والإشعارات لا تُخصم حتى تخصيصها للفواتير. العملات
        معروضة كلٌ على حدة.
      </p>
      {loading ? (
        <p role="status">جارٍ تحميل التقرير…</p>
      ) : failure ? (
        <p role="alert" className="rounded-lg bg-red-50 text-red-800 p-4">
          {failure}
        </p>
      ) : !data ? (
        <p>اختر منشأة لعرض التقرير.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "إجمالي النتائج", amount: totals[6] },
              { label: "متأخر السداد", amount: totals[1] + totals[2] + totals[3] + totals[4] },
              { label: "تجاوز 90 يوماً", amount: totals[4] },
            ].map(({ label, amount }) => (
              <div key={label} className="bg-white border rounded-xl p-4">
                <p className="text-xs">{label}</p>
                <strong className="text-xl">
                  {money(amount)} {selectedCurrency}
                </strong>
              </div>
            ))}
          </div>
          <ReportTable
            headers={headers}
            rows={rows.map((r) => [r.name, ...keys.map((k) => money(r[k]))])}
            totalsRow={["إجمالي النتائج", ...totals.map((n) => money(n))]}
          />
        </>
      )}
    </ReportShell>
  );
}
