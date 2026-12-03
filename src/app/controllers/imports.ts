import type { RouteContext } from "../../lib/router";
import { hxToast } from "../../lib/html";
import { listAccounts } from "../models/ledger";
import * as S from "../models/statements";
import * as V from "../views/imports";

const send = (body: string) =>
  new Response(String(body), { headers: { "Content-Type": "text/html; charset=utf-8" } });

const sendWithToast = (body: string, text: string) =>
  new Response(String(body), {
    headers: { "Content-Type": "text/html; charset=utf-8", "HX-Trigger": hxToast(text) },
  });

const ERRORS: Record<string, string> = {
  size: `That file is larger than ${S.MAX_UPLOAD_LABEL}. Export a shorter period from your bank and try again.`,
  missing: "No file came through. Choose a PDF, Excel or CSV statement and upload it again.",
  format: "Only PDF, Excel (.xlsx) and CSV files can be read. Save your statement in one of those formats.",
  account: "Choose the account this statement belongs to — every transaction is filed against it.",
  empty: "That file is empty.",
};

/* --------------------------------------------------------------- reading */

const listData = (): V.ListData => ({
  jobs: S.listImports().map((j) => {
    const c = S.rowCounts(j.id);
    return { ...j, total: c.total, posted: c.posted };
  }),
  stats: S.importStats(),
});

const detailData = (job: S.ImportJob): V.DetailData => {
  const rows = S.importRows(job.id);
  return {
    job,
    rows,
    counts: S.rowCounts(job.id),
    totals: {
      income: rows.filter((r) => r.kind === "income" && r.state !== "skipped").reduce((s, r) => s + r.amount, 0),
      expense: rows.filter((r) => r.kind !== "income" && r.state !== "skipped").reduce((s, r) => s + r.amount, 0),
    },
  };
};

export const pageImports = () => send(V.importsPage(listData()));

export const importsTableFragment = () => send(V.importsTable(listData()));

export const pageNewImport = (_req: Request, ctx: RouteContext) => {
  const code = String(ctx.url.searchParams.get("e") ?? "");
  return send(V.chooserPage({
    accounts: listAccounts(),
    error: ERRORS[code] ?? "",
    lastId: null,
    files: S.listImports().length,
  }));
};

export const pageImportDetail = (_req: Request, ctx: RouteContext) => {
  const job = S.importById(Number(ctx.params.id));
  if (!job) return Response.redirect("/imports", 303);
  return send(V.importDetailPage(detailData(job)));
};

export const templateCsv = () =>
  new Response(S.TEMPLATE_CSV, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="pocketledger-import-template.csv"',
    },
  });

/* -------------------------------------------------------------- uploading */

const ALLOWED = ["pdf", "csv", "xlsx", "xlsm", "xls", "tsv", "txt"];

export async function createImport(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.redirect("/imports/new?e=size", 303);
  }

  const file = form.get("file");
  if (!(file instanceof File) || !file.name) return Response.redirect("/imports/new?e=missing", 303);
  if (file.size > S.MAX_UPLOAD_BYTES) return Response.redirect("/imports/new?e=size", 303);
  if (file.size === 0) return Response.redirect("/imports/new?e=empty", 303);

  const format = S.formatOf(file.name);
  if (!ALLOWED.includes(format)) return Response.redirect("/imports/new?e=format", 303);

  const accountId = Number(form.get("account_id"));
  if (!Number.isFinite(accountId) || accountId <= 0) return Response.redirect("/imports/new?e=account", 303);

  const source = String(form.get("source") ?? "Statement") === "Template" ? "Template" : "Statement";
  const yearRaw = Number(String(form.get("year") ?? "").trim());
  const hintYear = yearRaw >= 1990 && yearRaw <= 2100 ? yearRaw : undefined;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const parsed = S.parseStatement(file.name, bytes, hintYear);

  const id = S.createImport({
    filename: file.name.slice(0, 120),
    format: parsed.format,
    size: file.size,
    source,
    account_id: accountId,
    rows: S.enrichRows(parsed.rows),
    note: parsed.note,
  });

  return Response.redirect(`/imports/${id}`, 303);
}

/* ---------------------------------------------------------- row actions */

const panelFor = (importId: number) => {
  const job = S.importById(importId);
  return job ? V.rowsPanel(detailData(job)) : "";
};

const rowImportId = (rowId: number) => {
  const row = S.rowById(rowId);
  return row?.import_id ?? 0;
};

export const toggleRow = (_req: Request, ctx: RouteContext) => {
  const rowId = Number(ctx.params.id);
  const row = S.rowById(rowId);
  if (!row) return send("");
  S.setRowState(rowId, row.state === "ready" ? "skipped" : "ready");
  return send(panelFor(row.import_id));
};

export const flipRow = (_req: Request, ctx: RouteContext) => {
  const rowId = Number(ctx.params.id);
  const importId = rowImportId(rowId);
  S.flipRowKind(rowId);
  return send(panelFor(importId));
};

export async function categoriseRow(req: Request, ctx: RouteContext) {
  const rowId = Number(ctx.params.id);
  const importId = rowImportId(rowId);
  const form = await req.formData();
  S.setRowCategory(rowId, String(form.get("category") ?? "").slice(0, 40));
  return send(panelFor(importId));
}

export const dropRow = (_req: Request, ctx: RouteContext) => {
  const rowId = Number(ctx.params.id);
  const importId = rowImportId(rowId);
  S.deleteRow(rowId);
  return send(panelFor(importId));
};

/* ------------------------------------------------------- import actions */

export const postImportAction = (_req: Request, ctx: RouteContext) => {
  const id = Number(ctx.params.id);
  const result = S.postImport(id);
  return sendWithToast(
    panelFor(id),
    result.posted > 0
      ? `${result.posted} transactions imported into your ledger.`
      : "Nothing was left to import.",
  );
};

export const undoImportAction = (_req: Request, ctx: RouteContext) => {
  const id = Number(ctx.params.id);
  const removed = S.undoImport(id);
  return sendWithToast(panelFor(id), `${removed} transactions taken back out of your ledger.`);
};

export const removeImport = (_req: Request, ctx: RouteContext) => {
  S.deleteImport(Number(ctx.params.id));
  return send(V.importsTable(listData()));
};
