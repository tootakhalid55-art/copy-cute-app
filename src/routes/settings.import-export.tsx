import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useRef, useEffect } from "react";
import { Shell, PageHeader, PrimaryBtn, OutlineBtn } from "@/components/haseem/Shell";
import { Download, Upload, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { useCollection } from "@/lib/haseem/store";
import { useOrg } from "@/lib/db/org";
import { useAuth } from "@/lib/haseem/auth";
import { supabase } from "@/integrations/supabase/client";
import { EXPORT_COLLECTIONS, loadExportCollection } from "@/lib/accounting/export-data";
import { toCsv } from "@/lib/accounting/csv";

export const Route = createFileRoute("/settings/import-export")({
  head: () => ({ meta: [{ title: "الاستيراد والتصدير — كنار المحاسبية" }] }),
  component: IEPage,
});

const COLLECTION_LABELS = EXPORT_COLLECTIONS;

// ---- tiny CSV parser (quotes + escaped quotes + CRLF) ----
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQ = false;
      } else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

// Header aliases (Arabic/English) -> record field
const HEADER_MAP: Record<string, string> = {
  name: "name",
  الاسم: "name",
  اسم: "name",
  "اسم العميل": "name",
  "اسم المورد": "name",
  "اسم الصنف": "name",
  taxnumber: "taxNumber",
  vat: "taxNumber",
  "الرقم الضريبي": "taxNumber",
  phone: "phone",
  الجوال: "phone",
  الهاتف: "phone",
  email: "email",
  البريد: "email",
  "البريد الإلكتروني": "email",
  address: "address",
  العنوان: "address",
  openingbalance: "openingBalance",
  "الرصيد الافتتاحي": "openingBalance",
  sku: "sku",
  "رمز الصنف": "sku",
  الرمز: "sku",
  unit: "unit",
  الوحدة: "unit",
  price: "price",
  السعر: "price",
  "سعر البيع": "price",
  cost: "cost",
  التكلفة: "cost",
  "سعر الشراء": "cost",
  stock: "stock",
  الكمية: "stock",
  المخزون: "stock",
  taxrate: "taxRate",
  "نسبة الضريبة": "taxRate",
  type: "type",
  النوع: "type",
  notes: "notes",
  ملاحظات: "notes",
};

const CSV_TARGETS = [
  {
    key: "customers",
    label: "العملاء",
    hint: "الأعمدة: الاسم، الرقم الضريبي، الجوال، البريد، العنوان، الرصيد الافتتاحي",
  },
  {
    key: "suppliers",
    label: "الموردون",
    hint: "الأعمدة: الاسم، الرقم الضريبي، الجوال، البريد، العنوان، الرصيد الافتتاحي",
  },
  {
    key: "items",
    label: "الأصناف",
    hint: "الأعمدة: الاسم، الرمز، الوحدة، السعر، التكلفة، الكمية، نسبة الضريبة",
  },
] as const;

function CsvImportSection() {
  const { currentOrgId, ready } = useOrg();
  const { user } = useAuth();
  const scope = ready && user && currentOrgId ? `${user.id}:${currentOrgId}` : "";
  const activeScope = useRef(scope);
  activeScope.current = scope;
  useEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = "";
    };
  }, [scope]);
  const running = useRef(false);
  const [target, setTarget] = useState<(typeof CSV_TARGETS)[number]["key"]>("customers");
  const [busy, setBusy] = useState(false);
  const { addAsync: addCustomer } = useCollection<any>("customers");
  const { addAsync: addSupplier } = useCollection<any>("suppliers");
  const { addAsync: addItem } = useCollection<any>("items");
  const adders: Record<string, (r: any) => Promise<any>> = useMemo(
    () => ({ customers: addCustomer, suppliers: addSupplier, items: addItem }),
    [addCustomer, addSupplier, addItem],
  );

  const importCsv = async (file: File) => {
    if (!scope || running.current) return;
    running.current = true;
    setBusy(true);
    let ok = 0,
      failed = 0;
    const ensureScope = () => {
      if (activeScope.current !== scope)
        throw new Error(
          `توقف الاستيراد بعد حفظ ${ok} سجل بسبب تغيير الحساب أو المنشأة أو مغادرة الصفحة`,
        );
    };
    // Freeze the chosen importer for this file; never redirect later rows to a newly selected target.
    const add = adders[target];
    try {
      const text = await file.text();
      ensureScope();
      const rows = parseCsv(text);
      if (rows.length < 2) throw new Error("الملف فارغ أو بلا صفوف بيانات");
      const headers = rows[0].map(
        (h) => HEADER_MAP[h.trim().toLowerCase()] ?? HEADER_MAP[h.trim()] ?? h.trim(),
      );
      if (!headers.includes("name")) throw new Error("عمود الاسم مطلوب (name / الاسم)");
      for (const raw of rows.slice(1)) {
        ensureScope();
        const rec: Record<string, any> = {};
        headers.forEach((h, i) => {
          if (raw[i] !== undefined && raw[i] !== "") rec[h] = raw[i].trim();
        });
        if (!rec.name) {
          failed++;
          continue;
        }
        try {
          await add(rec);
          ok++;
        } catch {
          failed++;
        }
      }
      ensureScope();
      toast[failed ? "warning" : "success"](
        `استيراد CSV: نجح ${ok}${failed ? ` وفشل ${failed}` : ""}`,
      );
    } catch (e: any) {
      toast.error(e?.message ?? "فشل الاستيراد");
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const hint = CSV_TARGETS.find((t) => t.key === target)?.hint;
  return (
    <div className="rounded-xl bg-white border border-[#eceae2] p-5 space-y-3">
      <div className="flex items-center gap-2">
        <FileSpreadsheet className="w-4 h-4 text-[#0f6b3a]" />
        <h3 className="font-semibold text-sm">استيراد من ملف CSV / Excel</h3>
      </div>
      <p className="text-xs text-[#0f2a1d]/60">
        احفظ الجدول من Excel بصيغة CSV (UTF-8) ثم ارفعه هنا. الصف الأول عناوين الأعمدة بالعربية أو
        الإنجليزية. {hint}
      </p>
      <div className="flex items-center gap-3 flex-wrap">
        <select
          disabled={busy || !scope}
          value={target}
          onChange={(e) => setTarget(e.target.value as any)}
          className="border border-[#eceae2] rounded-lg px-3 py-2 text-sm"
        >
          {CSV_TARGETS.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <label
          className={`inline-flex items-center gap-2 bg-[#0f2a1d] text-white rounded-lg px-4 py-2 text-sm cursor-pointer ${busy ? "opacity-60 pointer-events-none" : "hover:bg-[#163a29]"}`}
        >
          <Upload className="w-4 h-4" /> {busy ? "جارٍ الاستيراد…" : "اختر ملف CSV"}
          <input
            disabled={busy || !scope}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importCsv(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </div>
  );
}

function IEPage() {
  const { currentOrgId, currentOrg } = useOrg();
  const { user } = useAuth();
  const scope = `${user?.id ?? ""}:${currentOrgId ?? ""}`;
  const activeScope = useRef(scope);
  activeScope.current = scope;
  useEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = "";
    };
  }, [scope]);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [counts, setCounts] = useState<{ scope: string; values: Record<string, number> }>({
    scope,
    values: {},
  });
  const [msg, setMsg] = useState("");

  const downloadBlob = (content: string, name: string, type = "application/json") => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runExport = async (key?: string, format: "json" | "csv" = "json") => {
    if (!currentOrgId || !user || running.current) return;
    running.current = true;
    setBusy(true);
    setMsg("");
    const startedAt = new Date().toISOString();
    const ensureScope = () => {
      if (activeScope.current !== scope)
        throw new Error("تم تغيير الحساب أو المنشأة؛ أعد التصدير للمنشأة الحالية");
    };
    try {
      const selected = COLLECTION_LABELS.filter((c) => !key || c.key === key);
      const bundle: Record<string, any[]> = {};
      for (const config of selected) {
        ensureScope();
        setProgress(`جارٍ تحميل ${config.label}…`);
        bundle[config.key] = await loadExportCollection(supabase, currentOrgId, config.key);
      }
      ensureScope();
      const recordCounts = Object.fromEntries(
        Object.entries(bundle).map(([k, records]) => [k, records.length]),
      );
      const metadata = {
        format: "canar-accounting-data",
        version: 2,
        orgId: currentOrgId,
        organization: currentOrg?.name,
        startedAt,
        completedAt: new Date().toISOString(),
        counts: recordCounts,
        scope:
          "Listed accounting collections with full document/journal lines. Excludes attachment binaries, authentication and other modules. Reads are not a transactional database snapshot.",
      };
      const suffix = `${currentOrgId}-${startedAt.slice(0, 10)}`;
      if (format === "csv" && key) {
        const records = bundle[key];
        if (!records.length) {
          toast.info("لا توجد بيانات للتصدير");
          return;
        }
        const headers = Array.from(new Set(records.flatMap((record) => Object.keys(record))));
        downloadBlob(
          toCsv(
            headers,
            records.map((record) => headers.map((h) => record[h])),
          ),
          `${key}-${suffix}.csv`,
          "text/csv;charset=utf-8",
        );
      } else {
        downloadBlob(
          JSON.stringify({ metadata, collections: bundle }, null, 2),
          `${key ?? "canar-data"}-${suffix}.json`,
        );
      }
      setCounts((previous) => ({
        scope,
        values: { ...(previous.scope === scope ? previous.values : {}), ...recordCounts },
      }));
      setMsg(
        `تم تصدير ${Object.values(recordCounts).reduce((sum, count) => sum + count, 0)} سجل مع بنود المستندات والقيود`,
      );
    } catch (error: any) {
      toast.error(error?.message || "تعذر التصدير؛ لم يتم إنشاء ملف ناقص");
    } finally {
      running.current = false;
      setBusy(false);
      setProgress("");
    }
  };

  return (
    <Shell>
      <PageHeader
        title="الاستيراد والتصدير"
        subtitle="تصدير بيانات المنشأة الحالية واستيراد جماعي"
        action={
          <PrimaryBtn disabled={busy || !currentOrgId || !user} onClick={() => runExport()}>
            <Download className="w-4 h-4" /> {busy ? "جارٍ التصدير…" : "تصدير المجموعات كلها"}
          </PrimaryBtn>
        }
      />
      {msg && <div className="text-xs text-[#0f6b3a] bg-[#eaf5ee] rounded px-3 py-2">{msg}</div>}
      {progress && (
        <p role="status" className="text-sm">
          {progress}
        </p>
      )}
      <p className="text-sm text-[#0f2a1d]/70 bg-white border rounded-xl p-4">
        تُقرأ جميع سجلات المجموعات أدناه مباشرة عند التصدير، بما فيها البنود. الملف مخصص للمراجعة
        ونقل البيانات؛ لا يشمل ملفات المرفقات أو إعدادات المستخدمين وبقية الوحدات، ولا يغني عن نسخة
        احتياطية كاملة لقاعدة البيانات. تجنّب تعديل البيانات أثناء التصدير للحصول على نتائج متسقة.
      </p>

      <CsvImportSection />

      <div className="rounded-xl bg-white border border-[#eceae2] overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[#f7f6f0] text-xs">
            <tr className="text-right">
              <th className="p-3">المجموعة</th>
              <th className="p-3">السجلات</th>
              <th className="p-3">تصدير</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eceae2]">
            {COLLECTION_LABELS.map((c) => (
              <tr key={c.key} className="text-right">
                <td className="p-3">{c.label}</td>
                <td className="p-3 tabular-nums text-xs text-[#0f2a1d]/60">
                  {counts.scope === scope && counts.values[c.key] !== undefined
                    ? counts.values[c.key]
                    : "يُحسب عند التصدير"}
                </td>
                <td className="p-3 flex gap-2">
                  <OutlineBtn
                    disabled={busy || !currentOrgId || !user}
                    onClick={() => runExport(c.key)}
                  >
                    <Download className="w-3.5 h-3.5" /> JSON
                  </OutlineBtn>
                  <OutlineBtn
                    disabled={busy || !currentOrgId || !user}
                    onClick={() => runExport(c.key, "csv")}
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </OutlineBtn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
