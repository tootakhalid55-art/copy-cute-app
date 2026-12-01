import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const compile = async (source) =>
  import(
    "data:text/javascript;base64," +
      Buffer.from(
        ts.transpileModule(source, {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        }).outputText,
      ).toString("base64")
  );
const { loadDocumentForEditor, documentEditorTarget } = await compile(
  await readFile("src/lib/accounting/document-editor.ts", "utf8"),
);

function fakeClient({
  lines = 1102,
  wrongOrg = false,
  wrongKind = false,
  missing = false,
  failPage = false,
  cap = false,
  partyError = false,
} = {}) {
  const calls = [];
  const client = {
    from(table) {
      const call = { table, filters: [] };
      calls.push(call);
      return {
        select() {
          return this;
        },
        eq(k, v) {
          call.filters.push([k, v]);
          return this;
        },
        in(k, v) {
          call.filters.push([k, v]);
          return this;
        },
        order() {
          return this;
        },
        async single() {
          if (table === "parties")
            return partyError
              ? { error: { message: "denied" } }
              : {
                  data: {
                    id: "party-old",
                    org_id: "org",
                    name: "Original supplier",
                    vat_number: "300000000000003",
                  },
                };
          return missing
            ? { error: { message: "missing" } }
            : {
                data: {
                  id: "old-id",
                  org_id: wrongOrg ? "foreign" : "org",
                  kind: wrongKind ? "purchase_invoice" : "sales_invoice",
                  party_id: "party-old",
                  document_number: "INV-001",
                },
              };
        },
        async range(from, to) {
          if (failPage && from >= 500) return { error: { message: "page failed" } };
          return {
            count: lines,
            data: Array.from({ length: lines }, (_, id) => ({
              id: String(id),
              document_id: "old-id",
              documents: { org_id: "org" },
              description: "line " + id,
              position: id,
            })).slice(from, cap ? from + 100 : to + 1),
          };
        },
      };
    },
  };
  return { client, calls };
}

test("loads any route ID directly with all lines and its referenced party", async () => {
  const { client, calls } = fakeClient();
  const result = await loadDocumentForEditor(client, "org", "old-id", ["sales_invoice"]);
  assert.equal(result.document.document_lines.length, 1102);
  assert.equal(result.document.document_lines[1101].description, "line 1101");
  assert.equal(result.document.document_lines[0].documents, undefined);
  assert.equal(result.party.id, "party-old");
  assert.deepEqual(calls[0].filters, [
    ["org_id", "org"],
    ["id", "old-id"],
    ["kind", ["sales_invoice"]],
  ]);
  assert.ok(
    calls
      .filter((c) => c.table === "document_lines")
      .every(
        (c) =>
          c.filters.some(([key, value]) => key === "documents.org_id" && value === "org") &&
          c.filters.some(([key, value]) => key === "document_id" && value === "old-id"),
      ),
  );
  assert.deepEqual(calls.at(-1).filters, [
    ["org_id", "org"],
    ["id", "party-old"],
  ]);
});

test("rejects missing, wrong organization/kind, partial lines and failed referenced-party reads", async () => {
  for (const options of [
    { missing: true },
    { wrongOrg: true },
    { wrongKind: true },
    { failPage: true },
    { cap: true },
    { partyError: true },
  ]) {
    await assert.rejects(() =>
      loadDocumentForEditor(fakeClient(options).client, "org", "old-id", ["sales_invoice"]),
    );
  }
  await assert.rejects(() =>
    loadDocumentForEditor(fakeClient().client, "", "old-id", ["sales_invoice"]),
  );
});

test("an edit route can never fall back to creating a new document", () => {
  assert.deepEqual(documentEditorTarget(undefined, null), { operation: "create" });
  assert.deepEqual(documentEditorTarget("old-id", { id: "old-id", dbId: "old-id" }), {
    operation: "update",
    id: "old-id",
  });
  for (const value of [
    null,
    undefined,
    { id: "other", dbId: "other" },
    { id: "old-id", dbId: "other" },
  ])
    assert.throws(() => documentEditorTarget("old-id", value));
});

test("actual collection mappers preserve canonical identity, status, amounts and full lines over metadata", async () => {
  const source = await readFile("src/lib/db/collections.ts", "utf8");
  const ast = ts.createSourceFile("collections.ts", source, ts.ScriptTarget.Latest, true);
  const selected = ast.statements.filter(
    (statement) =>
      (ts.isFunctionDeclaration(statement) &&
        ["mapDocRow", "mapDocLine", "mapPartyRow"].includes(statement.name?.text)) ||
      (ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some((d) =>
          ["DOC_STATUS_TO_UI", "NON_POSTABLE_KINDS"].includes(d.name.getText(ast)),
        )),
  );
  const { mapDocRow, mapPartyRow } = await compile(selected.map((s) => s.getText(ast)).join("\n"));
  const document = mapDocRow({
    id: "old-id",
    kind: "sales_invoice",
    status: "posted",
    doc_number: "INV-001",
    grand_total: 115,
    document_lines: [{ description: "correct", price: 100, tax_rate: 15, qty: 1 }],
    meta: {
      id: "other",
      dbId: "other",
      status: "مسودة",
      dbStatus: "draft",
      total: 0,
      lines: [],
      supplyDate: "2026-12-01",
    },
  });
  assert.deepEqual(documentEditorTarget("old-id", document), { operation: "update", id: "old-id" });
  assert.equal(document.dbStatus, "posted");
  assert.equal(document.status, "مرحل");
  assert.equal(document.total, 115);
  assert.equal(document.lines.length, 1);
  assert.equal(document.supplyDate, "2026-12-01");
  const party = mapPartyRow({
    id: "party-old",
    name: "Original supplier",
    vat_number: "300000000000003",
    meta: { id: "other", name: "Wrong", taxNumber: "wrong", district: "District" },
  });
  assert.equal(party.id, "party-old");
  assert.equal(party.taxNumber, "300000000000003");
  assert.equal(party.district, "District");
});
