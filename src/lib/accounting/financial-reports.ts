/** Ledger-based reports. All amounts are the journal's base-currency amounts. */
export type FinancialData = { accounts: any[]; entries: any[]; lines: any[] };
export type FinancialAccountType =
  | "asset"
  | "liability"
  | "equity"
  | "revenue"
  | "cost_of_sales"
  | "expense"
  | "other_income"
  | "other_expense"
  | "unknown";
const accountTypes = new Set([
  "asset",
  "liability",
  "equity",
  "revenue",
  "cost_of_sales",
  "expense",
  "other_income",
  "other_expense",
]);
const creditTypes = new Set(["liability", "equity", "revenue", "other_income"]);
export function financialDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function localReportDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function financialAccountType(account: any): FinancialAccountType {
  return accountTypes.has(account.type) ? account.type : "unknown";
}

export function calculateFinancialReport(data: FinancialData, from: string, to: string) {
  if (!financialDate(from) || !financialDate(to) || from > to)
    throw Error("حدد فترة صحيحة؛ تاريخ البداية لا يتجاوز تاريخ النهاية");
  const issues = new Set<string>();
  const number = (value: unknown, context: string) => {
    const n = value == null ? 0 : Number(value);
    if (!Number.isFinite(n)) {
      issues.add(`قيمة مالية غير صالحة: ${context}`);
      return 0;
    }
    return n;
  };
  const accounts = new Map(
    data.accounts.map((account) => {
      const type = financialAccountType(account);
      const initial =
        number(account.opening_balance, account.code) * (creditTypes.has(type) ? -1 : 1);
      if (type === "unknown") issues.add(`تصنيف حساب غير معروف: ${account.code}`);
      if (account.is_header && initial) issues.add(`رصيد افتتاحي على حساب تجميعي: ${account.code}`);
      return [
        account.id,
        { account, type, initial, opening: initial, debit: 0, credit: 0, closing: initial },
      ];
    }),
  );
  const entries = new Map(
    data.entries
      .filter((entry) => ["posted", "reversed"].includes(entry.status))
      .map((entry) => [entry.id, entry]),
  );
  const movements: {
    id: string;
    accountId: string;
    date: string;
    ref: string;
    memo: string;
    debit: number;
    credit: number;
    lineNo: number;
  }[] = [];
  const entryTotals = new Map<string, { debit: number; credit: number; count: number }>();
  for (const entry of entries.values())
    if (!financialDate(entry.entry_date)) issues.add(`تاريخ قيد غير صالح: ${entry.entry_number}`);
  for (const line of data.lines) {
    const entry = entries.get(line.entry_id);
    if (!entry || !financialDate(entry.entry_date) || entry.entry_date > to) continue;
    const debit = number(line.debit, entry.entry_number),
      credit = number(line.credit, entry.entry_number);
    if (debit < 0 || credit < 0 || (debit > 0 && credit > 0))
      issues.add(`طرفا القيد غير صالحين: ${entry.entry_number}`);
    const total = entryTotals.get(entry.id) || { debit: 0, credit: 0, count: 0 };
    total.debit += debit;
    total.credit += credit;
    total.count++;
    entryTotals.set(entry.id, total);
    const row = accounts.get(line.account_id);
    if (!row) {
      issues.add(`حساب مفقود في القيد: ${entry.entry_number}`);
      continue;
    }
    if (row.account.is_header) issues.add(`حركة على حساب تجميعي: ${row.account.code}`);
    row.closing += debit - credit;
    if (entry.entry_date < from) row.opening += debit - credit;
    else {
      row.debit += debit;
      row.credit += credit;
    }
    movements.push({
      id: line.id,
      accountId: line.account_id,
      date: entry.entry_date,
      ref: entry.entry_number,
      memo: line.description || entry.memo || "",
      debit,
      credit,
      lineNo: line.line_no || 0,
    });
  }
  for (const entry of entries.values()) {
    if (!financialDate(entry.entry_date) || entry.entry_date > to) continue;
    const total = entryTotals.get(entry.id);
    if (
      !total ||
      Math.abs(total.debit - total.credit) > 0.02 ||
      Math.abs(total.debit - number(entry.total_debit, entry.entry_number)) > 0.02 ||
      Math.abs(total.credit - number(entry.total_credit, entry.entry_number)) > 0.02
    ) {
      issues.add(`قيد غير متوازن أو غير مكتمل: ${entry.entry_number}`);
    }
  }
  const rows = [...accounts.values()].sort((a, b) =>
    String(a.account.code).localeCompare(String(b.account.code), "en", { numeric: true }),
  );
  const totals = rows.reduce(
    (sum, row) => ({
      opening: sum.opening + row.opening,
      debit: sum.debit + row.debit,
      credit: sum.credit + row.credit,
      closing: sum.closing + row.closing,
    }),
    { opening: 0, debit: 0, credit: 0, closing: 0 },
  );
  if (Math.abs(rows.reduce((s, r) => s + r.initial, 0)) > 0.02)
    issues.add("الأرصدة الافتتاحية غير متوازنة؛ راجع جانبي المدين والدائن");
  if (Math.abs(totals.closing) > 0.02)
    issues.add("ميزان المراجعة غير متوازن؛ لا تعتمد القوائم قبل معالجة الفرق");
  const sumType = (types: string[], value: (r: (typeof rows)[number]) => number) =>
    rows.filter((row) => types.includes(row.type)).reduce((sum, row) => sum + value(row), 0);
  const revenue = sumType(["revenue"], (r) => r.credit - r.debit);
  const otherIncome = sumType(["other_income"], (r) => r.credit - r.debit);
  const cogs = sumType(["cost_of_sales"], (r) => r.debit - r.credit);
  const expenses = sumType(["expense"], (r) => r.debit - r.credit);
  const otherExpenses = sumType(["other_expense"], (r) => r.debit - r.credit);
  const profit = {
    revenue,
    otherIncome,
    cogs,
    expenses,
    otherExpenses,
    gross: revenue - cogs,
    net: revenue + otherIncome - cogs - expenses - otherExpenses,
  };
  const assets = sumType(["asset"], (r) => r.closing);
  const liabilities = sumType(["liability"], (r) => -r.closing);
  const equity = sumType(["equity"], (r) => -r.closing);
  // Only balances still held in P&L accounts are added. Closing journals already
  // transferred to equity therefore cannot be counted a second time.
  const unclosedEarnings = sumType(
    ["revenue", "other_income", "cost_of_sales", "expense", "other_expense"],
    (r) => -r.closing,
  );
  const balance = {
    assets,
    liabilities,
    equity,
    unclosedEarnings,
    difference: assets - liabilities - equity - unclosedEarnings,
  };
  movements.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.ref.localeCompare(b.ref) ||
      a.lineNo - b.lineNo ||
      a.id.localeCompare(b.id),
  );
  return { rows, totals, profit, balance, movements, issues: [...issues] };
}

export function financialAccountLedger(
  report: ReturnType<typeof calculateFinancialReport>,
  accountId: string,
  from: string,
) {
  const row = report.rows.find((r) => r.account.id === accountId);
  const opening = row?.opening || 0;
  let running = opening;
  const lines = report.movements
    .filter((line) => line.accountId === accountId && line.date >= from)
    .map((line) => {
      running += line.debit - line.credit;
      return { ...line, running };
    });
  return {
    opening,
    lines,
    debit: row?.debit || 0,
    credit: row?.credit || 0,
    closing: row?.closing || 0,
  };
}

/** Separate relation queries avoid nested PostgREST result limits. */
export async function allFinancialPages(makeQuery: () => any) {
  const rows: any[] = [];
  const ids = new Set();
  for (let start = 0; ; start += 500) {
    const { data, error, count } = await makeQuery()
      .order("id", { ascending: true })
      .range(start, start + 499);
    if (error) throw error;
    if (!Array.isArray(data)) throw Error("تعذر قراءة بيانات التقرير كاملة");
    for (const row of data) {
      if (row.id == null || ids.has(row.id))
        throw Error("تغيرت بيانات التقرير أثناء التحميل؛ أعد التحديث");
      ids.add(row.id);
    }
    rows.push(...data);
    if (data.length < 500) {
      if (typeof count === "number" && count !== rows.length)
        throw Error("لم تكتمل قراءة سجلات التقرير؛ أعد التحديث");
      return rows;
    }
  }
}
export async function loadFinancialReportData(client: any, orgId: string): Promise<FinancialData> {
  if (!orgId) throw Error("اختر المنشأة");
  const [accounts, entries, lines] = await Promise.all([
    allFinancialPages(() =>
      client
        .from("chart_of_accounts")
        .select("id,org_id,code,name,type,is_header,opening_balance", { count: "exact" })
        .eq("org_id", orgId),
    ),
    allFinancialPages(() =>
      client
        .from("journal_entries")
        .select("id,org_id,entry_number,entry_date,memo,status,total_debit,total_credit", { count: "exact" })
        .eq("org_id", orgId)
        .in("status", ["posted", "reversed"]),
    ),
    allFinancialPages(() =>
      client
        .from("journal_lines")
        .select("id,org_id,entry_id,account_id,line_no,description,debit,credit", { count: "exact" })
        .eq("org_id", orgId),
    ),
  ]);
  // Defense in depth: never render a response containing a different tenant.
  if ([...accounts, ...entries, ...lines].some((row) => row.org_id !== orgId))
    throw Error("تعذر التحقق من منشأة بيانات التقرير");
  return { accounts, entries, lines };
}
