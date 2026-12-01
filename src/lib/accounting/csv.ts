/** Quote every cell and neutralize spreadsheet formula interpretation of text. */
export function csvCell(value: unknown): string {
  const raw =
    typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
  const safe = typeof value !== "number" && /^[\s\uFEFF]*[=+@-]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(headers: unknown[], rows: unknown[][]): string {
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
