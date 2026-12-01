/** A route carrying an ID is always an edit; missing data must never become create. */
export function documentEditorTarget(docId: string | undefined, document: any) {
  if (!docId) return { operation: "create" as const };
  if (!document || document.id !== docId || document.dbId !== docId) {
    throw Error("لم يكتمل تحميل المستند المطلوب؛ أعد المحاولة قبل الحفظ أو الطباعة");
  }
  return { operation: "update" as const, id: docId };
}

/** Read by route ID, not from a limited list. The client must be the user's client. */
export async function loadDocumentForEditor(
  client: any,
  orgId: string,
  docId: string,
  kinds: string[],
) {
  if (!orgId || !docId || !kinds.length) throw Error("حدد المنشأة والمستند");
  const { data: document, error } = await client
    .from("documents")
    .select("*")
    .eq("org_id", orgId)
    .eq("id", docId)
    .in("kind", kinds)
    .single();
  if (error || !document) throw Error("المستند غير موجود أو لا تملك صلاحية الوصول إليه");
  if (document.org_id !== orgId || document.id !== docId || !kinds.includes(document.kind)) {
    throw Error("بيانات المستند لا تطابق المنشأة أو نوع الصفحة");
  }
  const lines: any[] = [],
    seen = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const {
      data,
      error: lineError,
      count,
    } = await client
      .from("document_lines")
      .select("*, documents!inner(org_id)", { count: "exact" })
      .eq("document_id", docId)
      .eq("documents.org_id", orgId)
      .order("id", { ascending: true })
      .range(offset, offset + 499);
    if (lineError || !Array.isArray(data))
      throw Error("تعذر تحميل بنود المستند كاملة؛ أعد المحاولة");
    for (const row of data) {
      if (
        !row.id ||
        seen.has(row.id) ||
        row.document_id !== docId ||
        row.documents?.org_id !== orgId
      ) {
        throw Error("تغيرت بنود المستند أثناء التحميل؛ أعد المحاولة");
      }
      seen.add(row.id);
      const { documents: _parent, ...line } = row;
      lines.push(line);
    }
    if (data.length < 500) {
      if (typeof count === "number" && count !== lines.length)
        throw Error("لم يكتمل تحميل بنود المستند");
      break;
    }
  }
  let party: any = null;
  if (document.party_id) {
    const result = await client
      .from("parties")
      .select("*")
      .eq("org_id", orgId)
      .eq("id", document.party_id)
      .single();
    if (
      result.error ||
      !result.data ||
      result.data.id !== document.party_id ||
      result.data.org_id !== orgId
    ) {
      throw Error("تعذر تحميل بيانات الطرف المرتبط بالمستند");
    }
    party = result.data;
  }
  return { document: { ...document, document_lines: lines }, party };
}
