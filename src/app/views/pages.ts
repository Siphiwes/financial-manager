import { html } from "../../lib/html";
import { icon } from "./layout";
import { BASE_CODE, BASE_SYMBOL, delBtn, fmt, fmtc, dayLabel, meter, money, monthSwitch, pageHead, pct, ruleNote, shell, statCard } from "./shell";
import type { Account, CalEvent, Card, Currency, Goal, Loan, Merchant, Rule, Txn } from "../models/ledger";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, daysInMonth, firstWeekday, monthLabel, monthShort } from "../models/ledger";
import type { RateRow, SyncRow } from "../models/rates";

/* --------------------------------------------------------------- helpers */

const acctOptions = (accounts: Account[], selected = 0) =>
  accounts.map((a) => html`<option value="${a.id}" ${selected === a.id ? "selected" : ""}>${a.name} · ${a.currency}</option>`);

const catOptions = (list: string[]) => list.map((c) => html`<option value="${c}">${c}</option>`);

const curOptions = (currencies: Currency[], selected = BASE_CODE) =>
  currencies.map((c) => html`<option value="${c.code}" ${selected === c.code ? "selected" : ""}>${c.code} · ${c.symbol} — ${c.name}</option>`);

/** A balance in its own currency, with the Rand equivalent when it is foreign. */
const balance = (own: number, symbol: string, code: string, fx: number) => html`
  <p class="num mt-4 text-2xl font-semibold">${fmtc(own, symbol)}</p>
  ${code !== BASE_CODE ? html`<p class="num text-xs text-accent-text">≈ ${fmtc(Math.round(own * fx))} at ${fx} ${BASE_SYMBOL}/${symbol}</p>` : ""}`;

const emptyRow = (cols: number, text: string) => html`
  <tr><td class="cell text-muted" colspan="${cols}">${text}</td></tr>`;

const kindBadge = (t: Txn) => {
  if (t.kind === "card_payment") return html`<span class="badge">Card bill</span>`;
  if (t.kind === "loan_payment") return html`<span class="badge">Debt service</span>`;
  if (t.kind === "transfer") return html`<span class="badge">Transfer</span>`;
  if (t.kind === "income") return t.status === "expected"
    ? html`<span class="badge">Expected</span>`
    : html`<span class="badge">Income</span>`;
  return html`<span class="badge">Expense</span>`;
};

const paidFrom = (t: Txn) =>
  t.card_name ? `${t.card_name} (card)` : t.loan_name ? t.loan_name : t.goal_name ? `→ ${t.goal_name}` : t.to_account_name ? `${t.account_name ?? "—"} → ${t.to_account_name}` : t.account_name ?? "—";

const trendChart = (rows: { month: string; income: number; spend: number }[]) => {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.income, r.spend)));
  return html`
    <div class="flex items-end justify-between gap-3 sm:gap-5">
      ${rows.map((r) => html`
        <div class="flex min-w-0 flex-1 flex-col items-center gap-2">
          <div class="flex h-36 w-full items-end justify-center gap-1">
            <div class="w-1/3 rounded-t-[4px] bg-accent" style="height:${pct(r.income, max)}%" title="Earned ${fmt(r.income)}"></div>
            <div class="w-1/3 rounded-t-[4px] bg-accent/35" style="height:${pct(r.spend, max)}%" title="Spent ${fmt(r.spend)}"></div>
          </div>
          <span class="text-[0.7rem] text-muted">${monthShort(r.month)}</span>
        </div>`)}
    </div>
    <div class="mt-4 flex flex-wrap gap-4 text-xs text-muted">
      <span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-full bg-accent"></span>Income received</span>
      <span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-full bg-accent/35"></span>Real spending</span>
    </div>`;
};

/* ------------------------------------------------------------- dashboard */

export type DashData = {
  month: string; income: number; spend: number; expected: number; debt: number; saved: number;
  cardsDebt: number; loansDebt: number; assets: number; goals: number;
  posted: number; excluded: { cards: number; transfers: number; loans: number };
  budgets: { id: number; category: string; amount: number; spent: number }[];
  cats: { category: string; total: number; n: number }[];
  trend: { month: string; income: number; spend: number }[];
  recent: Txn[]; upcoming: CalEvent[]; today: number;
};

/** The month's leading category: what it cost, and how much of your spending it took. */
const topCategoryCard = (d: DashData) => {
  const top = d.cats[0];
  const total = Math.max(1, d.spend);
  const budget = top ? d.budgets.find((b) => b.category === top.category) : undefined;
  return html`
    <div class="card mt-6">
      <div class="flex flex-col gap-7 lg:flex-row lg:items-start lg:justify-between">
        <div class="min-w-0 lg:max-w-md">
          <p class="text-xs uppercase tracking-wider text-muted">Highest spending category · ${monthLabel(d.month)}</p>
          ${top ? html`
            <p class="font-display mt-2 text-3xl tracking-tight md:text-4xl">${top.category}</p>
            <div class="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span class="num text-2xl font-semibold text-accent-text">${fmtc(top.total)}</span>
              <span class="num rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-strong">${pct(top.total, total)}% of expenses</span>
            </div>
            <p class="mt-2 text-sm text-muted">${pct(top.total, total)}% of the ${fmt(d.spend)} you really spent this month, across ${top.n} ${top.n === 1 ? "entry" : "entries"}. Card bills and transfers are excluded.</p>
            <div class="mt-4 max-w-sm">${meter(top.total, total)}</div>
            ${budget ? html`
              <p class="mt-3 text-xs ${budget.spent > budget.amount ? "text-[var(--danger)]" : "text-muted"}">
                ${budget.spent > budget.amount
                  ? `Over its ${fmt(budget.amount)} budget by ${fmt(budget.spent - budget.amount)}.`
                  : `${pct(budget.spent, budget.amount)}% of its ${fmt(budget.amount)} budget used — ${fmt(budget.amount - budget.spent)} left.`}
              </p>`
              : html`<p class="mt-3 text-xs text-muted">No budget set for ${top.category} yet. <a class="btn-link" href="/budgets">Set one</a></p>`}
            <a class="btn btn-outline btn-sm mt-5" href="/expenses?m=${d.month}">See these expenses ${icon("arrow-right", "icon h-4 w-4")}</a>`
          : html`
            <p class="font-display mt-2 text-3xl tracking-tight">Nothing spent yet</p>
            <p class="mt-2 text-sm text-muted">Log an expense and your leading category shows up here with its share of the month.</p>
            <a class="btn btn-outline btn-sm mt-5" href="/expenses">Log an expense ${icon("arrow-right", "icon h-4 w-4")}</a>`}
        </div>
        ${d.cats.length > 1 ? html`
          <div class="w-full lg:max-w-sm">
            <p class="text-xs uppercase tracking-wider text-muted">Next in line</p>
            <ul class="mt-3 space-y-4">
              ${d.cats.slice(1, 5).map((c) => html`
                <li>
                  <div class="flex items-baseline justify-between gap-3 text-sm">
                    <span>${c.category}</span>
                    <span class="num text-muted">${fmt(c.total)} · ${pct(c.total, total)}%</span>
                  </div>
                  <div class="mt-1.5">${meter(c.total, total)}</div>
                </li>`)}
            </ul>
          </div>` : ""}
      </div>
    </div>`;
};

export const dashboardPage = (d: DashData) => shell("/", "Dashboard", "PocketLedger — see what you earn, spend, owe and save each month, with clean accounting rules built in.", html`
  ${pageHead(`Where your money stands, ${monthLabel(d.month)}`,
    "Four questions, one screen: what came in, what went out, what you owe and what you kept — every total in South African Rand. Bill payments and internal transfers are deliberately left out of the spending figure.",
    monthSwitch("/", d.month, monthLabel(d.month)))}

  ${d.posted > 0 ? html`
    <div class="alert mb-6">
      ${icon("repeat", "icon h-4 w-4")}
      <span><strong>${d.posted}</strong> recurring ${d.posted === 1 ? "schedule" : "schedules"} posted automatically for ${monthLabel(d.month)}. Running it again changes nothing — one posting per schedule, per month.</span>
    </div>` : ""}

  <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    ${statCard({ label: "Earned this month", value: fmt(d.income), note: `${fmt(d.expected)} invoiced but not yet received`, glyph: "trending-up" })}
    ${statCard({ label: "Spent this month", value: fmt(d.spend), note: `${fmt(d.excluded.cards + d.excluded.transfers)} of movements excluded by rule`, glyph: "trending-down" })}
    ${statCard({ label: "Debt outstanding", value: fmt(d.debt), note: `${fmt(d.cardsDebt)} on cards · ${fmt(d.loansDebt)} in loans`, glyph: "landmark" })}
    ${statCard({ label: "Saved this month", value: fmt(d.saved), note: d.income > 0 ? `${pct(Math.max(0, d.saved), d.income)}% of what you earned` : "No income recorded yet", glyph: "piggy-bank" })}
  </div>

  ${topCategoryCard(d)}

  <section class="mt-6 overflow-hidden rounded-[var(--radius-card)] bg-accent p-6 text-accent-ink md:p-8">
    <p class="text-xs uppercase tracking-wider opacity-80">Net position</p>
    <p class="num mt-2 text-4xl font-semibold md:text-6xl">${fmt(d.assets + d.goals - d.debt)}</p>
    <div class="mt-5 grid gap-4 sm:grid-cols-3">
      <div><p class="text-xs opacity-80">Cash & investments</p><p class="num text-lg">${fmt(d.assets)}</p></div>
      <div><p class="text-xs opacity-80">Savings pots</p><p class="num text-lg">${fmt(d.goals)}</p></div>
      <div><p class="text-xs opacity-80">Everything you owe</p><p class="num text-lg">${fmt(d.debt)}</p></div>
    </div>
  </section>

  <div class="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
    <div class="card">
      <h2 class="card-title">Six months of earning and spending</h2>
      <p class="mb-5 text-sm text-muted">Only received income and genuine expenses are plotted.</p>
      ${trendChart(d.trend)}
    </div>

    <div class="card">
      <h2 class="card-title">The rules, at work</h2>
      <ul class="mt-2 space-y-3 text-sm">
        <li class="flex items-start justify-between gap-3 border-b border-border pb-3">
          <span>Credit-card bill payments left out of spending</span><span class="num text-muted">${fmt(d.excluded.cards)}</span>
        </li>
        <li class="flex items-start justify-between gap-3 border-b border-border pb-3">
          <span>Internal transfers ignored as income and expense</span><span class="num text-muted">${fmt(d.excluded.transfers)}</span>
        </li>
        <li class="flex items-start justify-between gap-3 border-b border-border pb-3">
          <span>Loan instalments counted as debt repayment</span><span class="num text-muted">${fmt(d.excluded.loans)}</span>
        </li>
        <li class="flex items-start justify-between gap-3">
          <span>Expected income held out of earnings</span><span class="num text-muted">${fmt(d.expected)}</span>
        </li>
      </ul>
      <a class="btn btn-outline btn-sm mt-5" href="/reports">Full audit in Reports ${icon("arrow-right", "icon h-4 w-4")}</a>
    </div>
  </div>

  <div class="mt-6 grid gap-6 lg:grid-cols-2">
    <div class="card">
      <div class="flex items-center justify-between gap-3">
        <h2 class="card-title">Budgets this month</h2>
        <a class="btn btn-ghost btn-sm" href="/budgets">Manage</a>
      </div>
      <ul class="mt-3 space-y-4">
        ${d.budgets.slice(0, 5).map((b) => html`
          <li>
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span>${b.category}</span>
              <span class="num text-muted">${fmt(b.spent)} / ${fmt(b.amount)}</span>
            </div>
            <div class="mt-1.5">${meter(b.spent, b.amount)}</div>
            ${b.spent > b.amount ? html`<p class="mt-1 text-xs text-[var(--danger)]">Over by ${fmt(b.spent - b.amount)}</p>` : ""}
          </li>`)}
        ${d.budgets.length === 0 ? html`<li class="empty">No budgets set yet.</li>` : ""}
      </ul>
    </div>

    <div class="card">
      <div class="flex items-center justify-between gap-3">
        <h2 class="card-title">Due next</h2>
        <a class="btn btn-ghost btn-sm" href="/calendar">Calendar</a>
      </div>
      <ul class="mt-3 divide-y divide-border">
        ${d.upcoming.map((e) => html`
          <li class="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span class="min-w-0">
              <span class="block truncate">${e.title}</span>
              <span class="text-xs text-muted">${e.sub} · day ${e.day}</span>
            </span>
            <span class="num shrink-0">${fmt(e.amount)}</span>
          </li>`)}
        ${d.upcoming.length === 0 ? html`<li class="empty">Nothing else due this month.</li>` : ""}
      </ul>
    </div>
  </div>

  <div class="card mt-6">
    <h2 class="card-title">Latest ledger entries</h2>
    <div class="mt-3 overflow-x-auto">
      <table class="w-full border-collapse">
        <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Entry</th><th class="thead">Type</th><th class="thead">Where</th><th class="thead text-right">Amount</th></tr></thead>
        <tbody class="divide-y divide-border">
          ${d.recent.map((t) => html`
            <tr>
              <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
              <td class="cell">
                <span class="block">${t.merchant || t.label}</span>
                ${t.description && t.description !== (t.merchant || t.label) ? html`<span class="block text-xs text-muted">${t.description}</span>` : ""}
              </td>
              <td class="cell">${kindBadge(t)}</td>
              <td class="cell text-muted">${paidFrom(t)}</td>
              <td class="cell num text-right">${fmtc(t.amount)}</td>
            </tr>`)}
        </tbody>
      </table>
    </div>
  </div>`);

/* ---------------------------------------------------------------- income */

export type IncomeData = { month: string; rows: Txn[]; accounts: Account[]; received: number; expected: number; sources: { category: string; total: number }[]; today: string };

export const incomePanel = (d: IncomeData) => html`
  <div id="income-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Received", value: fmt(d.received), note: "Money actually in an account", glyph: "check-circle" })}
      ${statCard({ label: "Expected", value: fmt(d.expected), note: "Promised — not counted as earnings", glyph: "hourglass" })}
      ${statCard({ label: "Entries", value: String(d.rows.length), note: monthLabel(d.month), glyph: "list" })}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Income in ${monthLabel(d.month)}</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Source</th><th class="thead">Category</th><th class="thead">Into</th><th class="thead">Status</th><th class="thead text-right">Amount</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.rows.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">
                  <span class="block">${t.merchant || t.label}</span>
                  ${t.description && t.description !== (t.merchant || t.label) ? html`<span class="block max-w-[18rem] truncate text-xs text-muted" title="${t.description}">${t.description}</span>` : ""}
                </td>
                <td class="cell text-muted">${t.category}</td>
                <td class="cell text-muted">${t.account_name ?? "—"}</td>
                <td class="cell">${t.status === "expected"
                  ? html`<button class="btn btn-secondary btn-sm" hx-post="/income/${t.id}/receive?m=${d.month}" hx-target="#income-panel" hx-swap="outerHTML">Mark received</button>`
                  : html`<span class="badge">Received</span>`}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
                <td class="cell text-right">${delBtn(`/income/${t.id}?m=${d.month}`, "#income-panel", "Delete this income entry? The account balance is adjusted back.")}</td>
              </tr>`)}
            ${d.rows.length === 0 ? emptyRow(7, "No income recorded for this month yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("Expected income is tracked but never added to your earnings or to any account balance. It becomes real money only when you mark it received.")}
    </div>

    ${d.sources.length > 0 ? html`
      <div class="card mt-6">
        <h2 class="card-title">Where it came from</h2>
        <ul class="mt-3 space-y-4">
          ${d.sources.map((s) => html`
            <li>
              <div class="flex items-baseline justify-between gap-3 text-sm"><span>${s.category}</span><span class="num text-muted">${fmt(s.total)}</span></div>
              <div class="mt-1.5">${meter(s.total, d.received)}</div>
            </li>`)}
        </ul>
      </div>` : ""}
  </div>`;

export const incomePage = (d: IncomeData) => shell("/income", "Income", "Record salary, freelance invoices and interest — with expected money kept separate from received money.", html`
  ${pageHead("Income", "Everything that comes in. Expected invoices sit in their own column until the money lands.", monthSwitch("/income", d.month, monthLabel(d.month)))}
  <div class="card mb-6">
    <h2 class="card-title">Record income</h2>
    <form class="mt-3" hx-post="/income" hx-target="#income-panel" hx-swap="outerHTML" data-reset-on-success>
      <input type="hidden" name="m" value="${d.month}">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label class="field"><span class="label">Source</span><input class="input" name="label" required placeholder="Salary — Northwind Analytics"></label>
        <label class="field"><span class="label">Amount</span><input class="input" name="amount" type="number" step="0.01" min="0.01" required placeholder="42500.00"><span class="hint">In the currency of the account it lands in.</span></label>
        <label class="field"><span class="label">Date</span><input class="input date" name="date" type="date" value="${d.today}" required></label>
        <label class="field"><span class="label">Category</span><select class="select" name="category">${catOptions(INCOME_CATEGORIES)}</select></label>
        <label class="field"><span class="label">Deposited into</span><select class="select" name="account_id">${acctOptions(d.accounts)}</select></label>
        <label class="field"><span class="label">Status</span><select class="select" name="status"><option value="received">Received — money is in</option><option value="expected">Expected — invoiced only</option></select></label>
      </div>
      <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Add income</button>
    </form>
  </div>
  ${incomePanel(d)}`);

/* -------------------------------------------------------------- expenses */

export type ExpenseData = { month: string; rows: Txn[]; excluded: Txn[]; accounts: Account[]; cards: Card[]; spend: number; excludedTotal: number; cats: { category: string; total: number; n: number }[]; today: string };

export const expensesPanel = (d: ExpenseData) => html`
  <div id="expenses-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Real spending", value: fmt(d.spend), note: `${d.rows.length} expenses in ${monthLabel(d.month)}`, glyph: "trending-down" })}
      ${statCard({ label: "Excluded movements", value: fmt(d.excludedTotal), note: "Bill payments, transfers, instalments", glyph: "shield-check" })}
      ${statCard({ label: "Biggest category", value: d.cats[0] ? d.cats[0].category : "—", note: d.cats[0] ? fmt(d.cats[0].total) : "Nothing logged yet", glyph: "pie-chart" })}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Expenses in ${monthLabel(d.month)}</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Payee</th><th class="thead">Category</th><th class="thead">Paid with</th><th class="thead text-right">Amount</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.rows.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">
                  <span class="block">${t.merchant || t.label}</span>
                  ${t.description && t.description !== (t.merchant || t.label) ? html`<span class="block max-w-[18rem] truncate text-xs text-muted" title="${t.description}">${t.description}</span>` : ""}
                </td>
                <td class="cell"><span class="badge">${t.category}</span></td>
                <td class="cell text-muted">${paidFrom(t)}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
                <td class="cell text-right">${delBtn(`/expenses/${t.id}?m=${d.month}`, "#expenses-panel", "Delete this expense? Card or account balance is adjusted back.")}</td>
              </tr>`)}
            ${d.rows.length === 0 ? emptyRow(6, "No expenses recorded for this month yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("A card purchase raises that card's balance instead of leaving your bank account. Paying the card bill later moves money — it never appears here as a second expense.")}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Money moved, but not spent</h2>
      <p class="text-sm text-muted">These entries are kept out of every spending and income figure.</p>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Entry</th><th class="thead">Type</th><th class="thead">Direction</th><th class="thead text-right">Amount</th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.excluded.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">${t.label}</td>
                <td class="cell">${kindBadge(t)}</td>
                <td class="cell text-muted">${paidFrom(t)}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
              </tr>`)}
            ${d.excluded.length === 0 ? emptyRow(5, "No transfers, bill payments or instalments this month.") : ""}
          </tbody>
        </table>
      </div>
    </div>
  </div>`;

export const expensesPage = (d: ExpenseData) => shell("/expenses", "Expenses", "Log what you spend, by card or by account, and see the categories that eat your month.", html`
  ${pageHead("Expenses", "Real outgoings only. Card bills, transfers between your own accounts and loan instalments are listed separately so nothing is counted twice.", monthSwitch("/expenses", d.month, monthLabel(d.month)))}
  <div class="card mb-6">
    <h2 class="card-title">Log an expense</h2>
    <form class="mt-3" hx-post="/expenses" hx-target="#expenses-panel" hx-swap="outerHTML" data-reset-on-success>
      <input type="hidden" name="m" value="${d.month}">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label class="field"><span class="label">Payee</span><input class="input" name="label" required placeholder="Trader Joe's"></label>
        <label class="field"><span class="label">Amount</span><input class="input" name="amount" type="number" step="0.01" min="0.01" required placeholder="842.00"><span class="hint">In the currency of the account or card you paid with.</span></label>
        <label class="field"><span class="label">Date</span><input class="input date" name="date" type="date" value="${d.today}" required></label>
        <label class="field"><span class="label">Category</span><select class="select" name="category">${catOptions(EXPENSE_CATEGORIES)}</select></label>
        <label class="field sm:col-span-2 lg:col-span-1"><span class="label">Paid with</span>
          <select class="select" name="source">
            ${d.accounts.map((a) => html`<option value="a:${a.id}">${a.name} · ${a.currency}</option>`)}
            ${d.cards.map((c) => html`<option value="c:${c.id}">${c.name} (credit card) · ${c.currency}</option>`)}
          </select>
        </label>
      </div>
      <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Add expense</button>
    </form>
  </div>
  ${expensesPanel(d)}`);

/* -------------------------------------------------------------- accounts */

export type AccountData = { accounts: Account[]; transfers: Txn[]; total: number; today: string; currencies: Currency[] };

export const accountsPanel = (d: AccountData) => html`
  <div id="accounts-panel">
    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      ${d.accounts.map((a) => html`
        <div class="card">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-semibold">${a.name}</p>
              <p class="text-xs text-muted">${a.institution || "Personal"} · ${a.kind} · ${a.currency}</p>
            </div>
            ${delBtn(`/accounts/${a.id}`, "#accounts-panel", `Delete ${a.name}? Its entries stay in the ledger.`)}
          </div>
          ${balance(a.balance, a.symbol, a.currency, a.rate)}
          <div class="mt-3">${meter(Math.max(0, Math.round(a.balance * a.rate)), Math.max(1, d.total))}</div>
          <p class="mt-1 text-xs text-muted">${pct(Math.max(0, Math.round(a.balance * a.rate)), Math.max(1, d.total))}% of your cash and investments</p>
        </div>`)}
      ${d.accounts.length === 0 ? html`<p class="empty">No accounts yet — add your first one above.</p>` : ""}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Recent transfers between your accounts</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Movement</th><th class="thead">Direction</th><th class="thead text-right">Amount</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.transfers.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">${t.label}</td>
                <td class="cell text-muted">${paidFrom(t)}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
                <td class="cell text-right">${delBtn(`/transfers/${t.id}`, "#accounts-panel", "Delete this transfer? Both balances are adjusted back.")}</td>
              </tr>`)}
            ${d.transfers.length === 0 ? emptyRow(5, "No transfers yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("A transfer leaves one of your accounts and arrives in another. Your net worth does not change, so it is never income and never an expense.")}
    </div>
  </div>`;

export const accountsPage = (d: AccountData) => shell("/accounts", "Accounts", "Bank, cash and investment accounts with live balances, plus internal transfers that never distort your cash flow.", html`
  ${pageHead("Accounts", `Cash and investments across every account: ${fmt(d.total)}.`)}
  <div class="mb-6 grid gap-6 lg:grid-cols-2">
    <div class="card">
      <h2 class="card-title">Add an account</h2>
      <form class="mt-3" hx-post="/accounts" hx-target="#accounts-panel" hx-swap="outerHTML" data-reset-on-success>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="field"><span class="label">Name</span><input class="input" name="name" required placeholder="Everyday Checking"></label>
          <label class="field"><span class="label">Institution</span><input class="input" name="institution" placeholder="Chase"></label>
          <label class="field"><span class="label">Type</span><select class="select" name="kind"><option value="bank">Bank</option><option value="savings">Savings</option><option value="cash">Cash</option><option value="investment">Investment</option></select></label>
          <label class="field"><span class="label">Currency</span><select class="select" name="currency">${curOptions(d.currencies)}</select></label>
          <label class="field"><span class="label">Current balance</span><input class="input" name="balance" type="number" step="0.01" value="0" required><span class="hint">In the account's own currency.</span></label>
        </div>
        <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Add account</button>
      </form>
    </div>
    <div class="card">
      <h2 class="card-title">Move money between accounts</h2>
      <form class="mt-3" hx-post="/transfers" hx-target="#accounts-panel" hx-swap="outerHTML" data-reset-on-success>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="field"><span class="label">From</span><select class="select" name="from_id">${acctOptions(d.accounts)}</select></label>
          <label class="field"><span class="label">To</span><select class="select" name="to_id">${acctOptions(d.accounts, d.accounts[1]?.id ?? 0)}</select></label>
          <label class="field"><span class="label">Amount</span><input class="input" name="amount" type="number" step="0.01" min="0.01" required placeholder="3500.00"><span class="hint">In the sending account's currency.</span></label>
          <label class="field"><span class="label">Date</span><input class="input date" name="date" type="date" value="${d.today}" required></label>
        </div>
        <button class="btn btn-secondary mt-4">${icon("arrow-left-right", "icon h-4 w-4")}Record transfer</button>
        <p class="hint mt-2">Crossing currencies is converted at the rate on your <a class="btn-link" href="/currencies">Currencies</a> page.</p>
      </form>
    </div>
  </div>
  ${accountsPanel(d)}`);

/* ----------------------------------------------------------------- cards */

export type CardData = { cards: Card[]; accounts: Account[]; payments: Txn[]; debt: number; limit: number; today: string; currencies: Currency[] };

export const cardsPanel = (d: CardData) => html`
  <div id="cards-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Card debt", value: fmt(d.debt), note: `Across ${d.cards.length} ${d.cards.length === 1 ? "card" : "cards"}`, glyph: "credit-card" })}
      ${statCard({ label: "Total credit", value: fmt(d.limit), note: `${pct(d.debt, Math.max(1, d.limit))}% utilised`, glyph: "gauge" })}
      ${statCard({ label: "Headroom", value: fmt(Math.max(0, d.limit - d.debt)), note: "Available to spend on credit", glyph: "shield-check" })}
    </div>

    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      ${d.cards.map((c) => html`
        <div class="card">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-semibold">${c.name}</p>
              <p class="text-xs text-muted">${c.issuer} · ${c.apr}% APR · bill due on day ${c.due_day} · ${c.currency}</p>
            </div>
            ${delBtn(`/cards/${c.id}`, "#cards-panel", `Delete ${c.name}?`)}
          </div>
          ${balance(c.balance, c.symbol, c.currency, c.rate)}
          <p class="text-xs text-muted">of ${fmt(c.limit_cents, c.symbol)} limit</p>
          <div class="mt-3">${meter(c.balance, c.limit_cents)}</div>
          <p class="mt-1 text-xs ${c.balance / Math.max(1, c.limit_cents) > 0.3 ? "text-[var(--warning)]" : "text-muted"}">${pct(c.balance, c.limit_cents)}% utilised${c.balance / Math.max(1, c.limit_cents) > 0.3 ? " — above the 30% comfort line" : ""}</p>
          <form class="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end" hx-post="/cards/${c.id}/pay" hx-target="#cards-panel" hx-swap="outerHTML" data-reset-on-success>
            <label class="field flex-1"><span class="label">Pay bill</span><input class="input" name="amount" type="number" step="0.01" min="0.01" value="${(c.balance / 100).toFixed(2)}" required><span class="hint">In the paying account's currency.</span></label>
            <label class="field flex-1"><span class="label">From</span><select class="select" name="account_id">${acctOptions(d.accounts)}</select></label>
            <button class="btn">${icon("check", "icon h-4 w-4")}Pay</button>
          </form>
        </div>`)}
      ${d.cards.length === 0 ? html`<p class="empty">No credit cards tracked yet.</p>` : ""}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Bill payments made</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Payment</th><th class="thead">Paid from</th><th class="thead text-right">Amount</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.payments.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">${t.card_name ?? t.label}</td>
                <td class="cell text-muted">${t.account_name ?? "—"}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
                <td class="cell text-right">${delBtn(`/card-payments/${t.id}`, "#cards-panel", "Delete this bill payment? The card balance goes back up.")}</td>
              </tr>`)}
            ${d.payments.length === 0 ? emptyRow(5, "No card bill payments recorded yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("Paying a card bill settles purchases you already logged as expenses. It lowers your card balance and your bank balance — and is never counted as new spending.")}
    </div>
  </div>`;

export const cardsPage = (d: CardData) => shell("/cards", "Credit Cards", "Track card balances, utilisation and bill payments without double-counting a single purchase.", html`
  ${pageHead("Credit cards", "Purchases raise the card balance; a bill payment settles it. Spending is counted once, on the day you buy.")}
  <div class="card mb-6">
    <h2 class="card-title">Add a card</h2>
    <form class="mt-3" hx-post="/cards" hx-target="#cards-panel" hx-swap="outerHTML" data-reset-on-success>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label class="field"><span class="label">Card name</span><input class="input" name="name" required placeholder="Sapphire Preferred"></label>
        <label class="field"><span class="label">Issuer</span><input class="input" name="issuer" placeholder="Chase"></label>
        <label class="field"><span class="label">Currency</span><select class="select" name="currency">${curOptions(d.currencies)}</select></label>
        <label class="field"><span class="label">Credit limit</span><input class="input" name="limit" type="number" step="1" min="0" required placeholder="40000"></label>
        <label class="field"><span class="label">Current balance</span><input class="input" name="balance" type="number" step="0.01" min="0" value="0" required></label>
        <label class="field"><span class="label">Bill due on day</span><input class="input" name="due_day" type="number" min="1" max="28" value="15" required></label>
        <label class="field"><span class="label">APR %</span><input class="input" name="apr" type="number" step="0.01" min="0" value="19.99"></label>
      </div>
      <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Add card</button>
    </form>
  </div>
  ${cardsPanel(d)}`);

/* ----------------------------------------------------------------- loans */

export type LoanData = { loans: Loan[]; accounts: Account[]; payments: Txn[]; debt: number; principal: number; emiTotal: number; today: string; currencies: Currency[] };

export const loansPanel = (d: LoanData) => html`
  <div id="loans-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Loan balance", value: fmt(d.debt), note: `${d.loans.length} active ${d.loans.length === 1 ? "loan" : "loans"}`, glyph: "landmark" })}
      ${statCard({ label: "Repaid so far", value: fmt(Math.max(0, d.principal - d.debt)), note: `${pct(d.principal - d.debt, Math.max(1, d.principal))}% of the original principal`, glyph: "trending-down" })}
      ${statCard({ label: "Monthly instalments", value: fmt(d.emiTotal), note: "Committed every month", glyph: "calendar-days" })}
    </div>

    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      ${d.loans.map((l) => html`
        <div class="card">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-semibold">${l.name}</p>
              <p class="text-xs text-muted">${l.lender} · ${l.rate}% · due on day ${l.due_day} · ${l.currency}</p>
            </div>
            ${delBtn(`/loans/${l.id}`, "#loans-panel", `Delete ${l.name}?`)}
          </div>
          ${balance(l.balance, l.symbol, l.currency, l.fx)}
          <p class="text-xs text-muted">left of ${fmt(l.principal, l.symbol)} borrowed · ${fmt(l.emi, l.symbol)} a month</p>
          <div class="mt-3">${meter(l.principal - l.balance, l.principal)}</div>
          <p class="mt-1 text-xs text-muted">${pct(l.principal - l.balance, Math.max(1, l.principal))}% repaid · about ${Math.max(1, Math.ceil(l.balance / Math.max(1, l.emi)))} instalments to go</p>
          <form class="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end" hx-post="/loans/${l.id}/pay" hx-target="#loans-panel" hx-swap="outerHTML" data-reset-on-success>
            <label class="field flex-1"><span class="label">Pay instalment</span><input class="input" name="amount" type="number" step="0.01" min="0.01" value="${(l.emi / 100).toFixed(2)}" required><span class="hint">In the paying account's currency.</span></label>
            <label class="field flex-1"><span class="label">From</span><select class="select" name="account_id">${acctOptions(d.accounts)}</select></label>
            <button class="btn">${icon("check", "icon h-4 w-4")}Pay</button>
          </form>
        </div>`)}
      ${d.loans.length === 0 ? html`<p class="empty">No loans tracked — enjoy that.</p>` : ""}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Instalments paid</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Loan</th><th class="thead">Paid from</th><th class="thead text-right">Amount</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.payments.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">${t.loan_name ?? t.label}</td>
                <td class="cell text-muted">${t.account_name ?? "—"}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
                <td class="cell text-right">${delBtn(`/loan-payments/${t.id}`, "#loans-panel", "Delete this instalment? The loan balance goes back up.")}</td>
              </tr>`)}
            ${d.payments.length === 0 ? emptyRow(5, "No instalments recorded yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("An instalment lowers what you owe, so PocketLedger books it as debt service rather than as ordinary spending — your spending figure stays comparable month to month.")}
    </div>
  </div>`;

export const loansPage = (d: LoanData) => shell("/loans", "Loans", "Every loan, what is left to repay, and the instalments that reduce it.", html`
  ${pageHead("Loans", `You owe ${fmt(d.debt)} across your loans, with ${fmt(d.emiTotal)} committed every month.`)}
  <div class="card mb-6">
    <h2 class="card-title">Add a loan</h2>
    <form class="mt-3" hx-post="/loans" hx-target="#loans-panel" hx-swap="outerHTML" data-reset-on-success>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label class="field"><span class="label">Loan name</span><input class="input" name="name" required placeholder="Car loan — Honda Civic"></label>
        <label class="field"><span class="label">Lender</span><input class="input" name="lender" placeholder="Capital One Auto"></label>
        <label class="field"><span class="label">Currency</span><select class="select" name="currency">${curOptions(d.currencies)}</select></label>
        <label class="field"><span class="label">Original principal</span><input class="input" name="principal" type="number" step="1" min="0" required placeholder="280000"></label>
        <label class="field"><span class="label">Balance left</span><input class="input" name="balance" type="number" step="1" min="0" required placeholder="164200"></label>
        <label class="field"><span class="label">Monthly instalment</span><input class="input" name="emi" type="number" step="0.01" min="0" required placeholder="5420.00"></label>
        <div class="grid grid-cols-2 gap-4">
          <label class="field"><span class="label">Rate %</span><input class="input" name="rate" type="number" step="0.01" min="0" value="6.4"></label>
          <label class="field"><span class="label">Due day</span><input class="input" name="due_day" type="number" min="1" max="28" value="10" required></label>
        </div>
      </div>
      <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Add loan</button>
    </form>
  </div>
  ${loansPanel(d)}`);

/* ------------------------------------------------------------- recurring */

export type RecurringData = { rules: Rule[]; accounts: Account[]; posted: Set<number>; month: string; monthlyOut: number; monthlyIn: number };

export const recurringPanel = (d: RecurringData) => html`
  <div id="recurring-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Committed outgoings", value: fmt(d.monthlyOut), note: "Every month, before anything else", glyph: "repeat" })}
      ${statCard({ label: "Recurring income", value: fmt(d.monthlyIn), note: "Salary and other standing income", glyph: "trending-up" })}
      ${statCard({ label: "Posted for this month", value: `${d.posted.size} / ${d.rules.length}`, note: monthLabel(d.month), glyph: "check-circle" })}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Schedules</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Day</th><th class="thead">Schedule</th><th class="thead">Type</th><th class="thead">Account</th><th class="thead text-right">Amount</th><th class="thead">${monthShort(d.month)} status</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.rules.map((r) => html`
              <tr>
                <td class="cell num text-muted">${r.day}</td>
                <td class="cell">${r.name}${r.active ? "" : html` <span class="badge">paused</span>`}</td>
                <td class="cell"><span class="badge">${r.kind === "income" ? "Income" : r.category}</span></td>
                <td class="cell text-muted">${d.accounts.find((a) => a.id === r.account_id)?.name ?? "—"}</td>
                <td class="cell text-right">${money(r.amount, r.symbol, Math.round(r.amount * r.fx), r.currency)}</td>
                <td class="cell">${d.posted.has(r.id)
                  ? html`<span class="badge">Posted once</span>`
                  : html`<button class="btn btn-secondary btn-sm" hx-post="/recurring/${r.id}/post?m=${d.month}" hx-target="#recurring-panel" hx-swap="outerHTML">Post now</button>`}</td>
                <td class="cell text-right">
                  <div class="flex items-center justify-end gap-1">
                    <button class="btn btn-ghost btn-sm" hx-post="/recurring/${r.id}/toggle?m=${d.month}" hx-target="#recurring-panel" hx-swap="outerHTML">${r.active ? "Pause" : "Resume"}</button>
                    ${delBtn(`/recurring/${r.id}?m=${d.month}`, "#recurring-panel", "Delete this schedule? Entries it already posted stay in the ledger.")}
                  </div>
                </td>
              </tr>`)}
            ${d.rules.length === 0 ? emptyRow(7, "No recurring schedules yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("Each schedule can post once per calendar month — the ledger itself refuses a second posting, whether it comes from the automatic run or from the Post now button.")}
    </div>
  </div>`;

export const recurringPage = (d: RecurringData) => shell("/recurring", "Recurring Payments", "Rent, subscriptions and salary posted automatically once a month — never twice.", html`
  ${pageHead("Recurring payments", "Standing orders post themselves when their day arrives. Duplicate protection is enforced by the ledger, not by good intentions.", monthSwitch("/recurring", d.month, monthLabel(d.month)))}
  <div class="card mb-6">
    <h2 class="card-title">Add a schedule</h2>
    <form class="mt-3" hx-post="/recurring" hx-target="#recurring-panel" hx-swap="outerHTML" data-reset-on-success>
      <input type="hidden" name="m" value="${d.month}">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label class="field"><span class="label">Name</span><input class="input" name="name" required placeholder="Rent — Maple Street apartment"></label>
        <label class="field"><span class="label">Amount</span><input class="input" name="amount" type="number" step="0.01" min="0.01" required placeholder="11500.00"><span class="hint">In the chosen account's currency.</span></label>
        <label class="field"><span class="label">Day of month</span><input class="input" name="day" type="number" min="1" max="28" value="1" required></label>
        <label class="field"><span class="label">Kind</span><select class="select" name="kind"><option value="expense">Payment out</option><option value="income">Income in</option></select></label>
        <label class="field"><span class="label">Category</span><select class="select" name="category">${catOptions([...new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])])}</select></label>
        <label class="field"><span class="label">Account</span><select class="select" name="account_id">${acctOptions(d.accounts)}</select></label>
      </div>
      <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Add schedule</button>
    </form>
  </div>
  ${recurringPanel(d)}`);

/* --------------------------------------------------------------- budgets */

export type BudgetData = { month: string; rows: { id: number; category: string; amount: number; spent: number }[]; total: number; spent: number };

export const budgetsPanel = (d: BudgetData) => html`
  <div id="budgets-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Budgeted", value: fmt(d.total), note: `${d.rows.length} categories`, glyph: "target" })}
      ${statCard({ label: "Spent against budget", value: fmt(d.spent), note: `${pct(d.spent, Math.max(1, d.total))}% of the plan used`, glyph: "trending-down" })}
      ${statCard({ label: "Left to spend", value: fmt(Math.max(0, d.total - d.spent)), note: monthLabel(d.month), glyph: "wallet" })}
    </div>

    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      ${d.rows.map((b) => html`
        <div class="card">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-semibold">${b.category}</p>
              <p class="num text-xs text-muted">${fmtc(b.spent)} of ${fmtc(b.amount)}</p>
            </div>
            ${delBtn(`/budgets/${b.id}?m=${d.month}`, "#budgets-panel", `Remove the ${b.category} budget?`)}
          </div>
          <div class="mt-4">${meter(b.spent, b.amount)}</div>
          <p class="mt-2 text-xs ${b.spent > b.amount ? "text-[var(--danger)]" : "text-muted"}">
            ${b.spent > b.amount ? `Over budget by ${fmt(b.spent - b.amount)}` : `${fmt(b.amount - b.spent)} still available · ${pct(b.spent, b.amount)}% used`}
          </p>
        </div>`)}
      ${d.rows.length === 0 ? html`<p class="empty">No budgets yet — set one above.</p>` : ""}
    </div>
  </div>`;

export const budgetsPage = (d: BudgetData) => shell("/budgets", "Budgets", "Set a monthly ceiling per category and watch real spending against it.", html`
  ${pageHead("Budgets", "A ceiling per category, measured against real expenses only — card bills and transfers never eat your budget.", monthSwitch("/budgets", d.month, monthLabel(d.month)))}
  <div class="card mb-6">
    <h2 class="card-title">Set a monthly budget</h2>
    <form class="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end" hx-post="/budgets" hx-target="#budgets-panel" hx-swap="outerHTML" data-reset-on-success>
      <input type="hidden" name="m" value="${d.month}">
      <label class="field flex-1"><span class="label">Category</span><select class="select" name="category">${catOptions(EXPENSE_CATEGORIES)}</select></label>
      <label class="field flex-1"><span class="label">Monthly ceiling (${BASE_SYMBOL})</span><input class="input" name="amount" type="number" step="1" min="0" required placeholder="4500"></label>
      <button class="btn">${icon("target", "icon h-4 w-4")}Save budget</button>
    </form>
    <p class="hint mt-2">Saving an existing category updates its ceiling. Budgets are set in Rand; spending in other currencies is converted before it is measured.</p>
  </div>
  ${budgetsPanel(d)}`);

/* ----------------------------------------------------------------- goals */

export type GoalData = { goals: Goal[]; accounts: Account[]; contributions: Txn[]; saved: number; target: number; today: string };

export const goalsPanel = (d: GoalData) => html`
  <div id="goals-panel">
    <div class="grid gap-4 sm:grid-cols-3">
      ${statCard({ label: "Put aside", value: fmt(d.saved), note: `Across ${d.goals.length} goals`, glyph: "piggy-bank" })}
      ${statCard({ label: "Total target", value: fmt(d.target), note: `${pct(d.saved, Math.max(1, d.target))}% funded`, glyph: "target" })}
      ${statCard({ label: "Still to find", value: fmt(Math.max(0, d.target - d.saved)), note: "Across every goal", glyph: "hourglass" })}
    </div>

    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      ${d.goals.map((g) => html`
        <div class="card">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-semibold">${g.name}</p>
              <p class="text-xs text-muted">Target date ${g.target_date || "—"}</p>
            </div>
            ${delBtn(`/goals/${g.id}`, "#goals-panel", `Delete the goal ${g.name}?`)}
          </div>
          <p class="num mt-4 text-2xl font-semibold">${fmtc(g.saved)}</p>
          <p class="text-xs text-muted">of ${fmt(g.target)} · ${pct(g.saved, g.target)}% there</p>
          <div class="mt-3">${meter(g.saved, g.target)}</div>
          <form class="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end" hx-post="/goals/${g.id}/add" hx-target="#goals-panel" hx-swap="outerHTML" data-reset-on-success>
            <label class="field flex-1"><span class="label">Put aside</span><input class="input" name="amount" type="number" step="0.01" min="0.01" required placeholder="1500.00"><span class="hint">In the funding account's currency.</span></label>
            <label class="field flex-1"><span class="label">From</span><select class="select" name="account_id">${acctOptions(d.accounts)}</select></label>
            <button class="btn">${icon("plus", "icon h-4 w-4")}Save</button>
          </form>
        </div>`)}
      ${d.goals.length === 0 ? html`<p class="empty">No savings goals yet.</p>` : ""}
    </div>

    <div class="card mt-6">
      <h2 class="card-title">Recent contributions</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Date</th><th class="thead">Goal</th><th class="thead">From</th><th class="thead text-right">Amount</th><th class="thead"></th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.contributions.map((t) => html`
              <tr>
                <td class="cell num text-muted">${dayLabel(t.occurred_on)}</td>
                <td class="cell">${t.goal_name ?? t.label}</td>
                <td class="cell text-muted">${t.account_name ?? "—"}</td>
                <td class="cell text-right">${money(t.amount, t.symbol, t.base_amount, t.currency)}</td>
                <td class="cell text-right">${delBtn(`/contributions/${t.id}`, "#goals-panel", "Undo this contribution? The money returns to the account.")}</td>
              </tr>`)}
            ${d.contributions.length === 0 ? emptyRow(5, "Nothing put aside yet.") : ""}
          </tbody>
        </table>
      </div>
      ${ruleNote("Putting money aside is a transfer into your own pot: your account drops, the goal grows, and your spending figure does not move.")}
    </div>
  </div>`;

export const goalsPage = (d: GoalData) => shell("/goals", "Savings Goals", "Emergency fund, trips, big purchases — fund them from any account without distorting your spending.", html`
  ${pageHead("Savings goals", `You have ${fmt(d.saved)} put aside toward ${fmt(d.target)} of plans.`)}
  <div class="card mb-6">
    <h2 class="card-title">Start a goal</h2>
    <form class="mt-3" hx-post="/goals" hx-target="#goals-panel" hx-swap="outerHTML" data-reset-on-success>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label class="field lg:col-span-2"><span class="label">Goal</span><input class="input" name="name" required placeholder="Emergency fund — 6 months"></label>
        <label class="field"><span class="label">Target (${BASE_SYMBOL})</span><input class="input" name="target" type="number" step="1" min="1" required placeholder="90000"></label>
        <label class="field"><span class="label">Target date</span><input class="input date" name="target_date" type="date" value="${d.today}"></label>
      </div>
      <button class="btn mt-4">${icon("plus", "icon h-4 w-4")}Create goal</button>
    </form>
  </div>
  ${goalsPanel(d)}`);

/* ------------------------------------------------------------- net worth */

export type NetWorthData = { accounts: Account[]; cards: Card[]; loans: Loan[]; goals: Goal[]; assets: number; goalsSaved: number; debt: number; trend: { month: string; income: number; spend: number; saved: number }[] };

export const netWorthPage = (d: NetWorthData) => {
  const totalAssets = d.assets + d.goalsSaved;
  const net = totalAssets - d.debt;
  return shell("/net-worth", "Net Worth", "Assets minus everything you owe, with the composition of both sides laid out.", html`
    ${pageHead("Net worth", "What you own, minus what you owe, in South African Rand. Foreign accounts, cards and loans are converted at the rates on your Currencies page; savings pots are counted once, and transfers between your own accounts never change this number.")}

    <section class="overflow-hidden rounded-[var(--radius-card)] bg-accent p-6 text-accent-ink md:p-10">
      <p class="text-xs uppercase tracking-wider opacity-80">Net worth today</p>
      <p class="num mt-2 text-5xl font-semibold md:text-7xl">${fmt(net)}</p>
      <p class="mt-4 max-w-xl text-sm opacity-90">${fmt(totalAssets)} in assets against ${fmt(d.debt)} of debt — a debt-to-asset ratio of ${pct(d.debt, Math.max(1, totalAssets))}%.</p>
    </section>

    <div class="mt-6 grid gap-6 lg:grid-cols-2">
      <div class="card">
        <h2 class="card-title">Assets · ${fmt(totalAssets)}</h2>
        <ul class="mt-3 space-y-4">
          ${d.accounts.map((a) => html`
            <li>
              <div class="flex items-baseline justify-between gap-3 text-sm">
                <span>${a.name}<span class="text-muted"> · ${a.kind}${a.currency === BASE_CODE ? "" : ` · ${fmtc(a.balance, a.symbol)}`}</span></span>
                <span class="num">${fmtc(Math.round(a.balance * a.rate))}</span>
              </div>
              <div class="mt-1.5">${meter(Math.max(0, Math.round(a.balance * a.rate)), Math.max(1, totalAssets))}</div>
            </li>`)}
          ${d.goals.map((g) => html`
            <li>
              <div class="flex items-baseline justify-between gap-3 text-sm"><span>${g.name}<span class="text-muted"> · savings pot</span></span><span class="num">${fmtc(g.saved)}</span></div>
              <div class="mt-1.5">${meter(g.saved, Math.max(1, totalAssets))}</div>
            </li>`)}
        </ul>
      </div>

      <div class="card">
        <h2 class="card-title">Liabilities · ${fmt(d.debt)}</h2>
        <ul class="mt-3 space-y-4">
          ${d.cards.map((c) => html`
            <li>
              <div class="flex items-baseline justify-between gap-3 text-sm">
                <span>${c.name}<span class="text-muted"> · card${c.currency === BASE_CODE ? "" : ` · ${fmtc(c.balance, c.symbol)}`}</span></span>
                <span class="num">${fmtc(Math.round(c.balance * c.rate))}</span>
              </div>
              <div class="mt-1.5">${meter(Math.round(c.balance * c.rate), Math.max(1, d.debt))}</div>
            </li>`)}
          ${d.loans.map((l) => html`
            <li>
              <div class="flex items-baseline justify-between gap-3 text-sm">
                <span>${l.name}<span class="text-muted"> · loan${l.currency === BASE_CODE ? "" : ` · ${fmtc(l.balance, l.symbol)}`}</span></span>
                <span class="num">${fmtc(Math.round(l.balance * l.fx))}</span>
              </div>
              <div class="mt-1.5">${meter(Math.round(l.balance * l.fx), Math.max(1, d.debt))}</div>
            </li>`)}
          ${d.cards.length + d.loans.length === 0 ? html`<li class="empty">Debt free.</li>` : ""}
        </ul>
      </div>
    </div>

    <div class="card mt-6">
      <h2 class="card-title">What you kept, month by month</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full border-collapse">
          <thead><tr class="border-b border-border"><th class="thead">Month</th><th class="thead text-right">Earned</th><th class="thead text-right">Spent</th><th class="thead text-right">Saved</th><th class="thead text-right">Rate</th></tr></thead>
          <tbody class="divide-y divide-border">
            ${d.trend.map((r) => html`
              <tr>
                <td class="cell">${monthLabel(r.month)}</td>
                <td class="cell num text-right">${fmtc(r.income)}</td>
                <td class="cell num text-right">${fmtc(r.spend)}</td>
                <td class="cell num text-right ${r.saved < 0 ? "text-[var(--danger)]" : "text-accent-text"}">${fmtc(r.saved)}</td>
                <td class="cell num text-right text-muted">${r.income > 0 ? `${pct(Math.max(0, r.saved), r.income)}%` : "—"}</td>
              </tr>`)}
          </tbody>
        </table>
      </div>
    </div>`);
};

/* -------------------------------------------------------------- calendar */

export type CalendarData = { month: string; events: CalEvent[]; today: string };

export const calendarPage = (d: CalendarData) => {
  const dim = daysInMonth(d.month);
  const lead = firstWeekday(d.month);
  const cells: number[] = [];
  for (let i = 0; i < lead; i++) cells.push(0);
  for (let day = 1; day <= dim; day++) cells.push(day);
  const isThisMonth = d.today.slice(0, 7) === d.month;
  const todayDay = Number(d.today.slice(8, 10));
  const byDay = (day: number) => d.events.filter((e) => e.day === day);
  c
…cut at 60000 characters (through about line 894 of 1341). Pass start_line to read further.