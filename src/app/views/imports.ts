import { html } from "../../lib/html";
import { icon } from "./layout";
import { BASE_CODE, delBtn, fmtc, pageHead, ruleNote, shell, statCard } from "./shell";
import type { Account } from "../models/ledger";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "../models/ledger";
import type { ImportJob, ImportRow } from "../models/statements";
import { MAX_UPLOAD_LABEL } from "../models/statements";

/* --------------------------------------------------------------- helpers */

const STATUS: Record<string, { label: string; glyph: string; tone: string; action: string }> = {
  detected: { label: "Transactions detected", glyph: "sparkles", tone: "text-accent-strong", action: "Review" },
  partial: { label: "Partly imported", glyph: "clock", tone: "text-[var(--warning)]", action: "Review" },
  completed: { label: "Completed", glyph: "check", tone: "text-[var(--success)]", action: "View" },
  attention: { label: "Needs attention", glyph: "alert-circle", tone: "text-[var(--danger)]", action: "Fix" },
};

const statusOf = (s: string) => STATUS[s] ?? STATUS.detected;

const FILE_GLYPH: Record<string, string> = { pdf: "file-text", csv: "table", xlsx: "file-spreadsheet", xls: "file-spreadsheet" };

const fileSize = (bytes: number) => {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

const longDate = (on: string) => {
  const t = Date.parse(`${on}T00:00:00Z`);
  if (!Number.isFinite(t)) return on || "—";
  return new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

const emptyRow = (cols: number, text: string) => html`
  <tr><td class="cell text-muted" colspan="${cols}">${text}</td></tr>`;

const accountLine = (job: ImportJob) =>
  job.account_name ? `${job.account_name} · ${job.currency ?? BASE_CODE}` : "No account";

/* ------------------------------------------------------- 1. the chooser */

export type ChooserData = {
  accounts: Account[];
  error: string;
  lastId: number | null;
  files: number;
};

const methodCard = (on: boolean, value: string, title: string, sub: string, glyph: string) => html`
  <label class="flex cursor-pointer items-start gap-3 rounded-[12px] border p-3 transition-colors ${on ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-accent"}">
    <input class="sr-only" type="radio" name="source" value="${value}" ${on ? "checked" : ""}>
    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${on ? "bg-accent text-accent-ink" : "bg-surface-2 text-accent-text"}">${icon(glyph, "icon h-4 w-4")}</span>
    <span class="min-w-0">
      <span class="block text-sm font-semibold ${on ? "text-accent-strong" : ""}">${title}</span>
      <span class="block text-xs text-muted">${sub}</span>
    </span>
  </label>`;

const guideline = (glyph: string, title: string, body: string) => html`
  <div class="flex items-start gap-3 rounded-[12px] border border-border bg-surface p-3">
    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent-strong">${icon(glyph, "icon h-4 w-4")}</span>
    <span class="min-w-0">
      <span class="block text-sm font-semibold">${title}</span>
      <span class="block text-xs text-muted">${body}</span>
    </span>
  </div>`;

const formatChip = (label: string, glyph: string) => html`
  <span class="chip"><span class="text-accent-text">${icon(glyph, "icon h-3.5 w-3.5")}</span>${label}</span>`;

export const chooserPage = (d: ChooserData) => shell("/imports", "Import a statement",
  "Import a bank statement as PDF, Excel or CSV — PocketLedger reads the transactions and files them against the right account.", html`
  ${pageHead("How would you like to import?",
    "Choose the method, pick the account the statement belongs to, and upload the file. Every transaction read from it is filed against that account and nothing is posted until you have reviewed it.",
    html`<a class="btn btn-outline" href="/imports">${icon("clock", "icon h-4 w-4")}View imports${d.files ? html` <span class="badge">${d.files}</span>` : ""}</a>`)}

  ${d.error ? html`<p class="alert mb-6">${d.error}</p>` : ""}

  ${d.accounts.length === 0 ? html`
    <div class="empty">
      <p class="font-display text-2xl">Add an account first</p>
      <p class="mt-2 text-sm text-muted">A statement belongs to an account — Chase, FNB, Capitec — so there has to be one to file it against.</p>
      <a class="btn mt-5" href="/accounts">${icon("plus", "icon h-4 w-4")}Add an account</a>
    </div>`
  : html`
  <form method="post" action="/imports" enctype="multipart/form-data" class="grid gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
    <div class="flex flex-col gap-3">
      ${methodCard(true, "Statement", "Transaction statement", "PDF, Excel or CSV from your bank", "file-text")}
      ${methodCard(false, "Template", "PocketLedger template", "Your completed CSV template", "table")}

      <p class="mt-3 flex items-center gap-2 text-sm font-semibold text-accent-text">${icon("sparkles", "icon h-4 w-4")}Import guidelines</p>
      ${guideline("scan-text", "Automatic extraction", "Dates, amounts, payees and categories are read from the file and sorted into income and expenses.")}
      ${guideline("shield-check", "Review before importing", "Nothing touches your ledger until you confirm the list. Accuracy varies by bank layout.")}
      ${guideline("wallet", "Filed to one account", "Everything read from the statement is booked to the account you choose here — Chase stays Chase.")}
      <a class="btn btn-ghost btn-sm mt-1 self-start" href="/imports/template.csv">${icon("download", "icon h-4 w-4")}Download the CSV template</a>
    </div>

    <div class="card">
      <div class="flex items-start gap-3">
        <span class="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent-strong">${icon("file-up", "icon h-5 w-5")}</span>
        <div>
          <h2 class="card-title mb-0">Upload your transaction statement</h2>
          <p class="text-sm text-muted">Upload a PDF, Excel or CSV file to import your transactions.</p>
        </div>
      </div>

      <label class="dropzone mt-5 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-border px-6 py-12 text-center transition-colors hover:border-accent" data-dropzone>
        <input type="file" name="file" required class="sr-only" data-file-input
          accept=".pdf,.csv,.tsv,.txt,.xlsx,.xlsm,application/pdf,text/csv">
        <span class="grid h-14 w-14 place-items-center rounded-full bg-accent-soft text-accent-strong">${icon("upload", "icon h-6 w-6")}</span>
        <span class="mt-2 block font-display text-xl">Drag and drop your file here</span>
        <span class="block text-sm text-muted">or click to browse from your device</span>
        <span class="btn btn-sm mt-2" aria-hidden="true">Browse files</span>
        <span class="mt-5 block w-full border-t border-border pt-4 text-xs uppercase tracking-wider text-muted">Supported formats</span>
        <span class="mt-2 flex flex-wrap items-center justify-center gap-2">
          ${formatChip("PDF", "file-text")}${formatChip("Excel (.xlsx)", "file-spreadsheet")}${formatChip("CSV", "table")}
        </span>
        <span class="mt-2 block text-xs text-muted">Maximum file size: ${MAX_UPLOAD_LABEL}</span>
        <span class="num mt-3 hidden text-sm font-semibold text-accent-text" data-file-name></span>
      </label>

      <div class="mt-6 grid gap-4 sm:grid-cols-2">
        <label class="field">
          <span class="label">Statement account</span>
          <select class="select" name="account_id" required>
            ${d.accounts.map((a) => html`<option value="${a.id}">${a.name} · ${a.institution || "Personal"} · ${a.currency}</option>`)}
          </select>
          <span class="hint">Every transaction in this file is booked here, in this account's currency.</span>
        </label>
        <label class="field">
          <span class="label">Statement period year <span class="text-muted">(optional)</span></span>
          <input class="input" name="year" inputmode="numeric" pattern="[0-9]{4}" placeholder="2026">
          <span class="hint">Only needed when the statement prints dates without a year.</span>
        </label>
      </div>

      <button class="btn btn-lg mt-6 w-full sm:w-auto">${icon("scan-text", "icon h-4 w-4")}Read this statement</button>
      ${ruleNote("The file is read once, on upload, and only the transactions are kept — the document itself is not stored. Nothing is posted to your ledger until you approve the list on the next screen.")}
    </div>
  </form>`}`);

/* --------------------------------------------------------- 2. the list */

export type ListData = {
  jobs: (ImportJob & { total: number; posted: number })[];
  stats: { files: number; completed: number; waiting: number; attention: number; posted: number };
};

export const importsTable = (d: ListData) => html`
  <div id="imports-table" class="card">
    <div class="overflow-x-auto">
      <table class="w-full border-collapse">
        <thead><tr class="border-b border-border">
          <th class="thead"><span class="sr-only">File type</span>${icon("download", "icon h-4 w-4")}</th>
          <th class="thead">Filename</th><th class="thead">Import date</th><th class="thead">Account</th>
          <th class="thead">Source</th><th class="thead text-right">Transactions</th><th class="thead">Status</th>
          <th class="thead">Actions</th><th class="thead"></th>
        </tr></thead>
        <tbody class="divide-y divide-border">
          ${d.jobs.map((j) => {
            const s = statusOf(j.status);
            return html`
            <tr>
              <td class="cell">
                <span class="grid h-9 w-9 place-items-center rounded-[10px] bg-surface-2 text-accent-text" title="${j.format.toUpperCase()}">
                  ${icon(FILE_GLYPH[j.format] ?? "file-text", "icon h-4 w-4")}
                </span>
              </td>
              <td class="cell">
                <span class="block max-w-[16rem] truncate font-semibold" title="${j.filename}">${j.filename}</span>
                <span class="num block text-xs text-muted">${j.format.toUpperCase()} · ${fileSize(j.size)}</span>
              </td>
              <td class="cell num text-muted">${longDate(j.created_on)}</td>
              <td class="cell">${accountLine(j)}</td>
              <td class="cell"><span class="badge">${j.source}</span></td>
              <td class="cell num text-right">${j.posted} / ${j.total}</td>
              <td class="cell">
                <span class="badge ${s.tone}">${icon(s.glyph, "icon h-3.5 w-3.5")}${s.label}</span>
              </td>
              <td class="cell">
                <a class="btn-link inline-flex items-center gap-1" href="/imports/${j.id}">${s.action}${icon("chevron-right", "icon h-3.5 w-3.5")}</a>
              </td>
              <td class="cell text-right">
                ${delBtn(`/imports/${j.id}`, "#imports-table",
                  j.posted > 0
                    ? `Remove this import record? The ${j.posted} transactions already posted stay in your ledger.`
                    : "Remove this import? Nothing from it was posted.")}
              </td>
            </tr>`;
          })}
          ${d.jobs.length === 0 ? emptyRow(9, "No statements imported yet.") : ""}
        </tbody>
      </table>
    </div>
  </div>`;

export const importsPage = (d: ListData) => shell("/imports", "Your imports",
  "Check the status of every statement you imported and take action where needed.", html`
  ${pageHead("Your imports", "Check the status of your imports and take action where needed.",
    html`<div class="flex flex-col gap-2 sm:flex-row">
      <button class="btn btn-outline" hx-get="/imports/table" hx-target="#imports-table" hx-swap="outerHTML">${icon("refresh-cw", "icon h-4 w-4")}Refresh</button>
      <a class="btn" href="/imports/new">${icon("plus", "icon h-4 w-4")}New import</a>
    </div>`)}

  <div class="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    ${statCard({ label: "Statements imported", value: String(d.stats.files), note: "PDF, Excel and CSV files", glyph: "folder-open" })}
    ${statCard({ label: "Transactions posted", value: String(d.stats.posted), note: "Filed to their own accounts", glyph: "banknote" })}
    ${statCard({ label: "Waiting for review", value: String(d.stats.waiting), note: "Read, not yet posted", glyph: "sparkles" })}
    ${statCard({ label: "Needs attention", value: String(d.stats.attention), note: "Nothing could be read", glyph: "alert-circle" })}
  </div>

  ${importsTable(d)}

  ${d.jobs.length === 0 ? html`
    <div class="empty mt-6">
      <p class="font-display text-2xl">Nothing imported yet</p>
      <p class="mt-2 text-sm text-muted">Bring in a bank statement and PocketLedger will read the transactions, sort them into income and expenses and file them against the account you choose.</p>
      <a class="btn mt-5" href="/imports/new">${icon("file-up", "icon h-4 w-4")}Import a statement</a>
    </div>` : ""}`);

/* ------------------------------------------------------- 3. the review */

export type DetailData = {
  job: ImportJob;
  rows: ImportRow[];
  counts: { total: number; ready: number; duplicate: number; skipped: number; posted: number };
  totals: { income: number; expense: number };
};

const stateBadge = (r: ImportRow) => {
  if (r.state === "posted") return html`<span class="badge text-[var(--success)]">${icon("check", "icon h-3.5 w-3.5")}Imported</span>`;
  if (r.state === "duplicate") return html`<span class="badge text-[var(--warning)]">${icon("copy", "icon h-3.5 w-3.5")}Possible duplicate</span>`;
  if (r.state === "skipped") return html`<span class="badge">Excluded</span>`;
  return html`<span class="badge text-accent-strong">${icon("check", "icon h-3.5 w-3.5")}Will import</span>`;
};

const categorySelect = (r: ImportRow) => html`
  <select class="select h-9 py-1 text-xs" name="category" aria-label="Category for ${r.merchant}"
    hx-post="/imports/rows/${r.id}/category" hx-target="#rows-panel" hx-swap="outerHTML" ${r.state === "posted" ? "disabled" : ""}>
    ${(r.kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => html`
      <option value="${c}" ${c === r.category ? "selected" : ""}>${c}</option>`)}
  </select>`;

export const rowsPanel = (d: DetailData) => {
  const symbol = d.job.symbol || "R";
  const open = d.counts.total - d.counts.posted;
  return html`
  <div id="rows-panel">
    <div class="card">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 class="card-title mb-0">Transactions <span class="num text-muted">(${d.counts.ready} / ${d.counts.total})</span></h2>
          <p class="text-sm text-muted">
            ${d.counts.ready} ready to import${d.counts.duplicate ? `, ${d.counts.duplicate} look like duplicates` : ""}${d.counts.skipped ? `, ${d.counts.skipped} excluded` : ""}${d.counts.posted ? `, ${d.counts.posted} already in your ledger` : ""}.
          </p>
        </div>
        <p class="num text-sm text-muted">
          In ${fmtc(d.totals.income, symbol)} · Out ${fmtc(d.totals.expense, symbol)}
        </p>
      </div>

      <div class="mt-4 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border">
            <th class="thead">Include</th><th class="thead">Date</th><th class="thead">Type</th>
            <th class="thead text-right">Amount</th><th class="thead">Merchant</th><th class="thead">Category</th>
            <th class="thead">Details</th><th class="thead"></th>
          </tr></thead>
          <tbody class="divide-y divide-border">
            ${d.rows.map((r) => html`
              <tr class="${r.state === "skipped" ? "opacity-60" : ""}">
                <td class="cell">
                  ${r.state === "posted"
                    ? html`<span class="text-[var(--success)]" title="Posted to the ledger">${icon("check", "icon h-4 w-4")}</span>`
                    : html`<button class="btn btn-ghost btn-sm btn-icon"
                        hx-post="/imports/rows/${r.id}/toggle" hx-target="#rows-panel" hx-swap="outerHTML"
                        aria-label="${r.state === "ready" ? "Exclude this transaction" : "Include this transaction"}">
                        ${icon(r.state === "ready" ? "check-square" : "square", "icon h-4 w-4")}
                      </button>`}
                </td>
                <td class="cell num">${longDate(r.occurred_on)}</td>
                <td class="cell">
                  ${r.state === "posted"
                    ? html`<span>${r.kind === "income" ? "Income" : "Expense"}</span>`
                    : html`<button class="btn btn-ghost btn-sm" hx-post="/imports/rows/${r.id}/kind" hx-target="#rows-panel" hx-swap="outerHTML"
                        aria-label="Switch ${r.merchant} to ${r.kind === "income" ? "an expense" : "income"}">
                        ${icon(r.kind === "income" ? "trending-up" : "trending-down", "icon h-3.5 w-3.5")}${r.kind === "income" ? "Income" : "Expense"}
                      </button>`}
                </td>
                <td class="cell num text-right ${r.kind === "income" ? "text-accent-text" : ""}">
                  ${r.kind === "income" ? "+ " : ""}${fmtc(r.amount, symbol)}
                </td>
                <td class="cell"><span class="badge">${r.merchant || "Unknown"}</span></td>
                <td class="cell">${categorySelect(r)}</td>
                <td class="cell max-w-[22rem] truncate text-xs text-muted" title="${r.label}">${r.label}</td>
                <td class="cell text-right">
                  <div class="flex items-center justify-end gap-2">
                    ${stateBadge(r)}
                    ${r.state === "posted" ? "" : delBtn(`/imports/rows/${r.id}`, "#rows-panel", "Drop this line from the import?")}
                  </div>
                </td>
              </tr>`)}
            ${d.rows.length === 0 ? emptyRow(8, "Nothing could be read from this file.") : ""}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card mt-6">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p class="font-display text-xl">${open === 0 ? "This statement is fully imported" : `Import ${d.counts.ready} transactions into ${d.job.account_name ?? "the account"}`}</p>
          <p class="mt-1 text-sm text-muted">
            ${open === 0
              ? `All ${d.counts.posted} transactions are in your ledger, against ${d.job.account_name ?? "the account"}. Undo puts the account balance back exactly as it was.`
              : `Expenses are booked as spending and income as money received — all in ${d.job.currency ?? BASE_CODE}, against ${d.job.account_name ?? "the chosen account"}. Duplicates and excluded lines are left out.`}
          </p>
        </div>
        <div class="flex flex-col gap-2 sm:flex-row">
          ${d.counts.posted > 0 ? html`
            <button class="btn btn-outline" hx-post="/imports/${d.job.id}/undo" hx-target="#rows-panel" hx-swap="outerHTML"
              hx-confirm="Remove the ${d.counts.posted} imported transactions from your ledger again?">
              ${icon("undo-2", "icon h-4 w-4")}Undo import
            </button>` : ""}
          ${d.counts.ready > 0 ? html`
            <button class="btn" hx-post="/imports/${d.job.id}/post" hx-target="#rows-panel" hx-swap="outerHTML">
              ${icon("check", "icon h-4 w-4")}Import ${d.counts.ready} transactions
            </button>` : ""}
          ${d.counts.posted > 0 ? html`<a class="btn btn-secondary" href="/accounts">${icon("wallet", "icon h-4 w-4")}See the account</a>` : ""}
        </div>
      </div>
      ${ruleNote("Imported entries follow the same rules as hand-typed ones: expenses count as spending, income counts only once it is received, and the account balance moves with each line. Undo reverses every one of them.")}
    </div>
  </div>`;
};

export const importDetailPage = (d: DetailData) => {
  const s = statusOf(d.job.status);
  return shell("/imports", `Import · ${d.job.filename}`,
    "Review the account and transactions read from your statement before they reach your ledger.", html`
    ${pageHead("View account and transactions", "View the account this statement belongs to and every transaction read from it.",
      html`<div class="flex flex-col gap-2 sm:flex-row">
        <a class="btn btn-outline" href="/imports">${icon("chevron-left", "icon h-4 w-4")}All imports</a>
        <a class="btn btn-secondary" href="/imports/new">${icon("plus", "icon h-4 w-4")}New import</a>
      </div>`)}

    <div class="card">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div class="flex items-start gap-3">
          <span class="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">${icon("building-2", "icon h-5 w-5")}</span>
          <div class="min-w-0">
            <p class="text-xs uppercase tracking-wider text-muted">Approved account</p>
            <p class="font-display text-2xl">${d.job.account_name ?? "No account"}</p>
            <p class="mt-1 text-sm text-muted">${d.job.institution || "Personal"} · ${d.job.account_kind ?? "bank"} · Currency: ${d.job.currency ?? BASE_CODE}</p>
            <p class="num mt-1 text-xs text-muted">${d.job.filename} · ${d.job.format.toUpperCase()} · ${fileSize(d.job.size)} · imported ${longDate(d.job.created_on)}</p>
          </div>
        </div>
        <span class="badge ${s.tone}">${icon(s.glyph, "icon h-3.5 w-3.5")}${s.label}</span>
      </div>
      ${d.job.note ? html`<p class="mt-4 rounded-[10px] bg-surface-2 p-3 text-xs text-muted">${d.job.note}</p>` : ""}
    </div>

    ${d.rows.length === 0 ? html`
      <div class="empty mt-6">
        <p class="font-display text-2xl">Nothing could be read from this file</p>
        <p class="mt-2 max-w-xl text-sm text-muted">${d.job.note || "The file held no dated rows with an amount."} Scanned PDFs hold pictures of text rather than text itself — ask your bank for the CSV or Excel version of the same statement, or fill in the PocketLedger template.</p>
        <div class="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <a class="btn" href="/imports/new">${icon("file-up", "icon h-4 w-4")}Try another file</a>
          <a class="btn btn-outline" href="/imports/template.csv">${icon("download", "icon h-4 w-4")}Download the template</a>
        </div>
      </div>`
    : html`<div class="mt-6">${rowsPanel(d)}</div>`}`);
};
