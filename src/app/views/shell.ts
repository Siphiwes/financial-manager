import { html, raw } from "../../lib/html";
import { icon, layout, themeToggle } from "./layout";
import { aiDock } from "./ai";

export const NAV: [string, string, string][] = [
  ["/", "Dashboard", "layout-dashboard"],
  ["/income", "Income", "trending-up"],
  ["/expenses", "Expenses", "trending-down"],
  ["/accounts", "Accounts", "wallet"],
  ["/cards", "Credit Cards", "credit-card"],
  ["/loans", "Loans", "landmark"],
  ["/recurring", "Recurring", "repeat"],
  ["/budgets", "Budgets", "target"],
  ["/goals", "Savings Goals", "piggy-bank"],
  ["/net-worth", "Net Worth", "scale"],
  ["/calendar", "Calendar", "calendar-days"],
  ["/reports", "Reports", "pie-chart"],
  ["/currencies", "Currencies", "coins"],
  ["/merchants", "Merchants", "store"],
  ["/imports", "Import Statements", "file-up"],
];

/** The ledger reports in South African Rand; foreign amounts are shown in their own currency too. */
export const BASE_SYMBOL = "R";
export const BASE_CODE = "ZAR";

const localeFor = (symbol: string) => (symbol === BASE_SYMBOL ? "en-ZA" : "en-US");
const amount = (c: number, symbol: string, digits: number) =>
  `${c < 0 ? "−" : ""}${symbol}${Math.abs(c / 100).toLocaleString(localeFor(symbol), { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** R42 500 — rounded, for headline figures. */
export const fmt = (c: number, symbol: string = BASE_SYMBOL) => amount(c, symbol, 0);
/** R42 500,00 — for a ledger row. */
export const fmtc = (c: number, symbol: string = BASE_SYMBOL) => amount(c, symbol, 2);

/** A row's own currency, with the Rand value underneath when it is not Rand. */
export const money = (own: number, symbol: string | undefined, base: number, code: string | undefined) => html`
  <span class="num block">${fmtc(own, symbol || BASE_SYMBOL)}</span>
  ${code && code !== BASE_CODE ? html`<span class="num block text-[0.7rem] text-muted">≈ ${fmtc(base)}</span>` : ""}`;

/** "USD · $" style tag for a select option or a chip. */
export const codeTag = (code: string) => (code === BASE_CODE ? "ZAR" : code);

export const dayLabel = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export const pct = (a: number, b: number) => (b <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((a / b) * 100))));

export const meter = (value: number, total: number) =>
  html`<div class="meter" role="presentation"><span style="width:${pct(value, total)}%"></span></div>`;

export const statCard = (s: { label: string; value: string; note: string; glyph: string }) => html`
  <div class="card">
    <div class="flex items-start justify-between gap-3">
      <p class="text-xs uppercase tracking-wider text-muted">${s.label}</p>
      <span class="text-accent-text">${icon(s.glyph, "icon h-4 w-4")}</span>
    </div>
    <p class="num mt-3 text-3xl font-semibold">${s.value}</p>
    <p class="mt-1 text-xs text-muted">${s.note}</p>
  </div>`;

export const pageHead = (title: string, sub: string, right = "") => html`
  <div class="mb-7 flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <h1 class="page-title">${title}</h1>
      <p class="mt-2 max-w-2xl text-sm text-muted">${sub}</p>
    </div>
    ${right}
  </div>`;

export const monthSwitch = (path: string, month: string, label: string) => html`
  <div class="flex items-center gap-2">
    <a class="btn btn-ghost btn-sm btn-icon" href="${path}?m=${prevMonth(month)}" aria-label="Previous month">${icon("chevron-left", "icon h-4 w-4")}</a>
    <span class="num min-w-[9.5rem] text-center text-sm font-semibold">${label}</span>
    <a class="btn btn-ghost btn-sm btn-icon" href="${path}?m=${nextMonth(month)}" aria-label="Next month">${icon("chevron-right", "icon h-4 w-4")}</a>
  </div>`;

const shiftLocal = (m: string, d: number) => {
  const [y, mo] = m.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1 + d, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
};
export const prevMonth = (m: string) => shiftLocal(m, -1);
export const nextMonth = (m: string) => shiftLocal(m, 1);

export const delBtn = (url: string, target: string, confirmText: string) => html`
  <button class="btn btn-ghost btn-sm btn-icon" aria-label="Delete entry"
    hx-delete="${url}" hx-target="${target}" hx-swap="outerHTML" hx-confirm="${confirmText}">
    ${icon("trash-2", "icon h-4 w-4")}
  </button>`;

export const ruleNote = (text: string) => html`
  <p class="mt-3 flex items-start gap-2 rounded-[10px] bg-accent-soft p-3 text-xs text-accent-strong">
    <span class="mt-px shrink-0">${icon("shield-check", "icon h-4 w-4")}</span><span>${text}</span>
  </p>`;

const HEAD = html`<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<script>try{if(localStorage.getItem("pocketledger-nav-collapsed")==="1"){document.documentElement.classList.add("nav-collapsed");}}catch(e){}</script>`;

export function shell(active: string, title: string, desc: string, body: string) {
  const head = html`${HEAD}<meta name="description" content="${desc}">`;
  return layout(
    `${title} · PocketLedger`,
    html`<div class="shell">
      <aside id="sidenav" class="hidden overflow-hidden border-r border-border bg-surface px-3 py-6 md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        <div class="nav-head mb-6 flex items-center justify-between gap-2">
          <a href="/" class="flex min-w-0 items-center gap-2.5" title="PocketLedger — dashboard">
            <span class="pop-grad grid h-9 w-9 shrink-0 place-items-center rounded-[10px]">${icon("notebook-pen", "icon h-5 w-5")}</span>
            <span class="nav-label truncate font-display text-xl">PocketLedger</span>
          </a>
          <button type="button" class="btn btn-ghost btn-icon btn-sm shrink-0" data-nav-toggle
            aria-controls="sidenav" aria-expanded="true" aria-label="Collapse the sidebar">
            ${icon("chevrons-left", "icon h-4 w-4 nav-toggle-icon")}
          </button>
        </div>
        <nav class="flex flex-1 flex-col gap-0.5 overflow-y-auto" aria-label="Main">
          ${NAV.map(([href, label, glyph]) => html`
            <a href="${href}" class="navlink ${active === href ? "navlink-on" : ""}" title="${label}" ${active === href ? raw('aria-current="page"') : ""}>
              ${icon(glyph, "icon h-4 w-4 shrink-0")}<span class="nav-label">${label}</span>
            </a>`)}
        </nav>
        <p class="nav-foot mt-6 px-3 text-xs text-muted">Every figure here follows four rules: no bill payments as expenses, no transfers as cash flow, no expected income as earnings, no duplicate recurring posts.</p>
      </aside>

      <div class="min-w-0">
        <header class="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur">
          <div class="flex items-center justify-between gap-3 px-4 py-3 md:px-8">
            <a href="/" class="flex items-center gap-2 md:hidden">
              <span class="pop-grad grid h-8 w-8 place-items-center rounded-[10px]">${icon("notebook-pen", "icon h-4 w-4")}</span>
              <span class="font-display text-lg">PocketLedger</span>
            </a>
            <p class="hidden text-sm text-muted md:block">${title}</p>
            <div class="flex items-center gap-2">
              <button type="button" class="btn btn-secondary btn-sm" data-ai-toggle aria-controls="ai-panel" aria-expanded="false">
                ${icon("sparkles", "icon h-4 w-4")}<span class="hidden sm:inline">Ask AI</span>
              </button>
              <a class="btn btn-outline btn-sm" href="/imports/new">${icon("file-up", "icon h-4 w-4")}<span class="hidden sm:inline">Import statement</span></a>
              <a class="btn btn-sm" href="/expenses">${icon("plus", "icon h-4 w-4")}<span class="hidden sm:inline">Add expense</span></a>
              ${themeToggle("btn btn-ghost btn-icon btn-sm")}
            </div>
          </div>
          <nav class="flex gap-2 overflow-x-auto px-4 pb-3 md:hidden" aria-label="Main">
            ${NAV.map(([href, label]) => html`
              <a href="${href}" class="navchip ${active === href ? "navchip-on" : ""}">${label}</a>`)}
          </nav>
        </header>
        <main class="px-4 py-8 md:px-8 md:py-10">${body}</main>
        <footer class="border-t border-border px-4 py-6 text-xs text-muted md:px-8">
          PocketLedger · a private household ledger. Figures are yours alone; nothing is shared.
        </footer>
      </div>
      ${aiDock()}
    </div>`,
    { head },
  );
}
