import type { RouteContext } from "../../lib/router";
import { hxToast } from "../../lib/html";
import * as M from "../models/ledger";
import * as R from "../models/rates";
import * as V from "../views/pages";

const send = (body: string) =>
  new Response(String(body), { headers: { "Content-Type": "text/html; charset=utf-8" } });

const sendWithToast = (body: string, text: string) =>
  new Response(String(body), {
    headers: { "Content-Type": "text/html; charset=utf-8", "HX-Trigger": hxToast(text) },
  });

const month = (ctx: RouteContext) => M.validMonth(ctx.url.searchParams.get("m"));
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const cents = (f: FormData, k: string) => {
  const n = Number(String(f.get(k) ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const int = (f: FormData, k: string, fallback = 0) => {
  const n = Number(f.get(k));
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};
const dec = (f: FormData, k: string) => {
  const n = Number(f.get(k));
  return Number.isFinite(n) ? n : 0;
};
const formMonth = (f: FormData, ctx: RouteContext) => M.validMonth(str(f, "m") || ctx.url.searchParams.get("m"));
const onDate = (f: FormData) => {
  const v = str(f, "date");
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : M.todayStr();
};
const id = (ctx: RouteContext) => Number(ctx.params.id);

/* ------------------------------------------------------------ data shapes */

const incomeData = (m: string): V.IncomeData => ({
  month: m,
  rows: M.listIncome(m),
  accounts: M.listAccounts(),
  received: M.monthIncome(m),
  expected: M.monthExpected(m),
  sources: M.incomeSources(m),
  today: M.todayStr(),
});

const expenseData = (m: string): V.ExpenseData => ({
  month: m,
  rows: M.listExpenses(m),
  excluded: M.listExcluded(m),
  accounts: M.listAccounts(),
  cards: M.listCards(),
  spend: M.monthSpend(m),
  excludedTotal: M.monthCardPayments(m) + M.monthTransfers(m) + M.monthLoanPayments(m),
  cats: M.categoryTotals(m),
  today: M.todayStr(),
});

const accountData = (): V.AccountData => ({
  accounts: M.listAccounts(),
  transfers: M.recentTransfers(12),
  total: M.accountsTotal(),
  today: M.todayStr(),
  currencies: M.listCurrencies(),
});

const cardData = (): V.CardData => ({
  cards: M.listCards(),
  accounts: M.listAccounts(),
  payments: M.recentOfKind("card_payment", 12),
  debt: M.cardsDebt(),
  limit: M.cardsLimit(),
  today: M.todayStr(),
  currencies: M.listCurrencies(),
});

const loanData = (): V.LoanData => {
  const loans = M.listLoans();
  /* Totals are reported in the base currency. */
  return {
    loans,
    accounts: M.listAccounts(),
    payments: M.recentOfKind("loan_payment", 12),
    debt: loans.reduce((s, l) => s + Math.round(l.balance * l.fx), 0),
    principal: loans.reduce((s, l) => s + Math.round(l.principal * l.fx), 0),
    emiTotal: loans.reduce((s, l) => s + Math.round(l.emi * l.fx), 0),
    today: M.todayStr(),
    currencies: M.listCurrencies(),
  };
};

const currencyData = (): V.CurrencyData => ({
  currencies: R.listRateRows().map((c) => ({
    ...c,
    usage: M.currencyUsage(c.code),
    points: R.ratePoints(c.code, 8),
  })),
  accounts: M.listAccounts(),
  assets: M.accountsTotal() + M.goalsSaved(),
  debt: M.cardsDebt() + M.loansDebt(),
  today: M.todayStr(),
  sync: {
    last: R.lastSync(),
    lastOk: R.lastOkSync(),
    recent: R.recentSyncs(6),
    feed: R.feedName(),
    autoCount: R.autoCount(),
    hours: R.hoursSinceSync(),
  },
});

const recurringData = (m: string): V.RecurringData => {
  const rules = M.listRecurring();
  return {
    rules,
    accounts: M.listAccounts(),
    posted: M.postedIds(m),
    month: m,
    monthlyOut: rules.filter((r) => r.active && r.kind !== "income").reduce((s, r) => s + Math.round(r.amount * r.fx), 0),
    monthlyIn: rules.filter((r) => r.active && r.kind === "income").reduce((s, r) => s + Math.round(r.amount * r.fx), 0),
  };
};

const budgetData = (m: string): V.BudgetData => {
  const rows = M.listBudgets(m);
  return {
    month: m,
    rows,
    total: rows.reduce((s, b) => s + b.amount, 0),
    spent: rows.reduce((s, b) => s + b.spent, 0),
  };
};

const goalData = (): V.GoalData => {
  const goals = M.listGoals();
  return {
    goals,
    accounts: M.listAccounts(),
    contributions: M.recentContributions(12),
    saved: goals.reduce((s, g) => s + g.saved, 0),
    target: goals.reduce((s, g) => s + g.target, 0),
    today: M.todayStr(),
  };
};

/* ----------------------------------------------------------------- pages */

export function pageDashboard(_req: Request, ctx: RouteContext) {
  const m = month(ctx);
  /* Once a day, in the background: the dashboard is the usual first stop. */
  R.ensureDailyRates();
  const posted = m === M.currentMonth() ? M.runDueRecurring() : 0;
  const income = M.monthIncome(m);
  const spend = M.monthSpend(m);
  const cards = M.cardsDebt();
  const loans = M.loansDebt();
  const todayDay = m === M.currentMonth() ? Number(M.todayStr().slice(8, 10)) : 0;
  return send(V.dashboardPage({
    month: m,
    income,
    spend,
    expected: M.monthExpected(m),
    debt: cards + loans,
    saved: income - spend,
    cardsDebt: cards,
    loansDebt: loans,
    assets: M.accountsTotal(),
    goals: M.goalsSaved(),
    posted,
    excluded: { cards: M.monthCardPayments(m), transfers: M.monthTransfers(m), loans: M.monthLoanPayments(m) },
    budgets: M.listBudgets(m),
    cats: M.categoryTotals(m),
    trend: M.series(6, m),
    recent: M.recentTxns(8),
    upcoming: M.calendarEvents(m).filter((e) => !e.done && e.day >= todayDay).slice(0, 6),
    today: todayDay,
  }));
}

export const pageIncome = (_req: Request, ctx: RouteContext) => send(V.incomePage(incomeData(month(ctx))));
export const pageExpenses = (_req: Request, ctx: RouteContext) => send(V.expensesPage(expenseData(month(ctx))));
export const pageAccounts = () => send(V.accountsPage(accountData()));
export const pageCards = () => send(V.cardsPage(cardData()));
export const pageLoans = () => send(V.loansPage(loanData()));
export const pageRecurring = (_req: Request, ctx: RouteContext) => send(V.recurringPage(recurringData(month(ctx))));
export const pageBudgets = (_req: Request, ctx: RouteContext) => send(V.budgetsPage(budgetData(month(ctx))));
export const pageGoals = () => send(V.goalsPage(goalData()));

export const pageNetWorth = () => {
  const goals = M.listGoals();
  return send(V.netWorthPage({
    accounts: M.listAccounts(),
    cards: M.listCards(),
    loans: M.listLoans(),
    goals,
    assets: M.accountsTotal(),
    goalsSaved: goals.reduce((s, g) => s + g.saved, 0),
    debt: M.cardsDebt() + M.loansDebt(),
    trend: M.series(6, M.currentMonth()),
  }));
};

export const pageCalendar = (_req: Request, ctx: RouteContext) => {
  const m = month(ctx);
  return send(V.calendarPage({ month: m, events: M.calendarEvents(m), today: M.todayStr() }));
};

export const pageReports = (_req: Request, ctx: RouteContext) => {
  const m = month(ctx);
  const expectedCount = M.listIncome(m).filter((t) => t.status === "expected").length;
  return send(V.reportsPage({
    month: m,
    income: M.monthIncome(m),
    spend: M.monthSpend(m),
    expected: M.monthExpected(m),
    cardPayments: M.monthCardPayments(m),
    transfers: M.monthTransfers(m),
    loanPayments: M.monthLoanPayments(m),
    counts: {
      cards: M.countKind(m, "card_payment"),
      transfers: M.countKind(m, "transfer"),
      loans: M.countKind(m, "loan_payment"),
      expected: expectedCount,
    },
    cats: M.categoryTotals(m),
    payees: M.topPayees(m),
    sources: M.incomeSources(m),
    trend: M.series(6, m),
    budgets: M.listBudgets(m),
    mix: M.currencyMix(m),
  }));
};

export const pageMerchants = () => send(V.merchantsPage({ rows: M.listMerchants() }));

export const pageCurrencies = () => {
  /* The day's first view of this page triggers the fetch, in the background. */
  R.ensureDailyRates();
  return send(V.currenciesPage(currencyData()));
};

/** Fetch straight away and report what moved. */
export async function refreshRatesAction() {
  const r = await R.syncRates("manual");
  return sendWithToast(
    V.currenciesPanel(currencyData()),
    r.ok
      ? `Rates from ${r.source}: ${r.changed} of ${r.checked} moved.`
      : "No exchange feed answered. Your stored rates were kept.",
  );
}

/** Live (follows the daily feed) or pinned (holds the rate you typed). */
export const toggleAutoAction = (_req: Request, ctx: RouteContext) => {
  const code = String(ctx.params.code ?? "").toUpperCase();
  const row = R.listRateRows().find((c) => c.code === code);
  if (row) R.setAuto(code, !row.auto);
  return sendWithToast(
    V.currenciesPanel(currencyData()),
    row && row.auto ? `${code} pinned — the daily fetch will skip it.` : `${code} follows the daily feed again.`,
  );
};

export async function saveCurrencyAction(req: Request) {
  const f = await req.formData();
  const code = str(f, "code").toUpperCase();
  if (code) {
    M.upsertCurrency({
      code,
      name: str(f, "name") || code,
      symbol: str(f, "symbol") || code,
      rate: dec(f, "rate") || 1,
    });
  }
  return send(V.currenciesPanel(currencyData()));
}

export async function saveRateAction(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  const code = String(ctx.params.code ?? "").toUpperCase();
  const existing = M.currencyOf(code);
  if (existing && code !== M.BASE_CODE) {
    M.upsertCurrency({ code, name: existing.name, symbol: existing.symbol, rate: dec(f, "rate") || existing.rate });
    R.markManual(code);
  }
  return send(V.currenciesPanel(currencyData()));
}

export const removeCurrency = (_req: Request, ctx: RouteContext) => {
  M.deleteCurrency(String(ctx.params.code ?? "").toUpperCase());
  return send(V.currenciesPanel(currencyData()));
};

/* ---------------------------------------------------------------- income */

export async function createIncome(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  const m = formMonth(f, ctx);
  const amount = cents(f, "amount");
  const label = str(f, "label");
  if (label && amount > 0) {
    const status = str(f, "status") === "expected" ? "expected" : "received";
    const accountId = int(f, "account_id") || null;
    /* The amount is typed in the currency of the account it lands in. */
    const currency = (accountId ? M.accountById(accountId)?.currency : M.BASE_CODE) || M.BASE_CODE;
    M.addTxn({
      kind: "income",
      label,
      amount,
      occurred_on: onDate(f),
      category: str(f, "category") || "Other",
      account_id: accountId,
      status,
      currency,
    });
  }
  return send(V.incomePanel(incomeData(m)));
}

export const receiveIncomeAction = (_req: Request, ctx: RouteContext) => {
  M.receiveIncome(id(ctx));
  return send(V.incomePanel(incomeData(month(ctx))));
};

export const removeIncome = (_req: Request, ctx: RouteContext) => {
  M.deleteTxn(id(ctx));
  return send(V.incomePanel(incomeData(month(ctx))));
};

/* -------------------------------------------------------------- expenses */

export async function createExpense(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  const m = formMonth(f, ctx);
  const amount = cents(f, "amount");
  const label = str(f, "label");
  const source = str(f, "source");
  if (label && amount > 0) {
    const onCard = source.startsWith("c:");
    const ref = Number(source.slice(2)) || null;
    /* The amount is typed in the currency of the card or account used. */
    const currency = (ref
      ? onCard
        ? M.cardById(ref)?.currency
        : M.accountById(ref)?.currency
      : M.BASE_CODE) || M.BASE_CODE;
    M.addTxn({
      kind: "expense",
      label,
      amount,
      occurred_on: onDate(f),
      category: str(f, "category") || "Other",
      account_id: onCard ? null : ref,
      card_id: onCard ? ref : null,
      currency,
    });
  }
  return send(V.expensesPanel(expenseData(m)));
}

export const removeExpense = (_req: Request, ctx: RouteContext) => {
  M.deleteTxn(id(ctx));
  return send(V.expensesPanel(expenseData(month(ctx))));
};

/* -------------------------------------------------------------- accounts */

export async function createAccount(req: Request) {
  const f = await req.formData();
  const name = str(f, "name");
  if (name) {
    M.addAccount({
      name,
      kind: str(f, "kind") || "bank",
      institution: str(f, "institution"),
      balance: cents(f, "balance"),
      currency: str(f, "currency") || M.BASE_CODE,
    });
  }
  return send(V.accountsPanel(accountData()));
}

export const removeAccount = (_req: Request, ctx: RouteContext) => {
  M.deleteAccount(id(ctx));
  return send(V.accountsPanel(accountData()));
};

export async function createTransfer(req: Request) {
  const f = await req.formData();
  /* Cross-currency transfers are converted on the receiving side. */
  M.transfer(int(f, "from_id"), int(f, "to_id"), cents(f, "amount"), onDate(f));
  return send(V.accountsPanel(accountData()));
}

export const removeTransfer = (_req: Request, ctx: RouteContext) => {
  M.deleteTxn(id(ctx));
  return send(V.accountsPanel(accountData()));
};

/* ----------------------------------------------------------------- cards */

export async function createCard(req: Request) {
  const f = await req.formData();
  const name = str(f, "name");
  if (name) {
    M.addCard({
      name,
      issuer: str(f, "issuer"),
      limit_cents: cents(f, "limit"),
      balance: cents(f, "balance"),
      due_day: Math.min(28, Math.max(1, int(f, "due_day", 15))),
      apr: dec(f, "apr"),
      currency: str(f, "currency") || M.BASE_CODE,
    });
  }
  return send(V.cardsPanel(cardData()));
}

export async function payCardAction(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  M.payCard(id(ctx), cents(f, "amount"), int(f, "account_id") || null, M.todayStr());
  return send(V.cardsPanel(cardData()));
}

export const removeCard = (_req: Request, ctx: RouteContext) => {
  M.deleteCard(id(ctx));
  return send(V.cardsPanel(cardData()));
};

export const removeCardPayment = (_req: Request, ctx: RouteContext) => {
  M.deleteTxn(id(ctx));
  return send(V.cardsPanel(cardData()));
};

/* ----------------------------------------------------------------- loans */

export async function createLoan(req: Request) {
  const f = await req.formData();
  const name = str(f, "name");
  if (name) {
    M.addLoan({
      name,
      lender: str(f, "lender"),
      principal: cents(f, "principal"),
      balance: cents(f, "balance"),
      emi: cents(f, "emi"),
      rate: dec(f, "rate"),
      due_day: Math.min(28, Math.max(1, int(f, "due_day", 10))),
      currency: str(f, "currency") || M.BASE_CODE,
    });
  }
  return send(V.loansPanel(loanData()));
}

export async function payLoanAction(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  M.payLoan(id(ctx), cents(f, "amount"), int(f, "account_id") || null, M.todayStr());
  return send(V.loansPanel(loanData()));
}

export const removeLoan = (_req: Request, ctx: RouteContext) => {
  M.deleteLoan(id(ctx));
  return send(V.loansPanel(loanData()));
};

export const removeLoanPayment = (_req: Request, ctx: RouteContext) => {
  M.deleteTxn(id(ctx));
  return send(V.loansPanel(loanData()));
};

/* ------------------------------------------------------------- recurring */

export async function createRecurring(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  const m = formMonth(f, ctx);
  const name = str(f, "name");
  const amount = cents(f, "amount");
  if (name && amount > 0) {
    M.addRecurring({
      name,
      kind: str(f, "kind") === "income" ? "income" : "expense",
      amount,
      category: str(f, "category") || "Other",
      day: Math.min(28, Math.max(1, int(f, "day", 1))),
      account_id: int(f, "account_id") || null,
    });
  }
  return send(V.recurringPanel(recurringData(m)));
}

export const postRecurringAction = (_req: Request, ctx: RouteContext) => {
  const m = month(ctx);
  M.postRecurring(id(ctx), m);
  return send(V.recurringPanel(recurringData(m)));
};

export const toggleRecurringAction = (_req: Request, ctx: RouteContext) => {
  M.toggleRecurring(id(ctx));
  return send(V.recurringPanel(recurringData(month(ctx))));
};

export const removeRecurring = (_req: Request, ctx: RouteContext) => {
  M.deleteRecurring(id(ctx));
  return send(V.recurringPanel(recurringData(month(ctx))));
};

/* --------------------------------------------------------------- budgets */

export async function saveBudgetAction(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  const m = formMonth(f, ctx);
  const category = str(f, "category");
  if (category) M.saveBudget(category, cents(f, "amount"));
  return send(V.budgetsPanel(budgetData(m)));
}

export const removeBudget = (_req: Request, ctx: RouteContext) => {
  M.deleteBudget(id(ctx));
  return send(V.budgetsPanel(budgetData(month(ctx))));
};

/* ----------------------------------------------------------------- goals */

export async function createGoal(req: Request) {
  const f = await req.formData();
  const name = str(f, "name");
  const target = cents(f, "target");
  if (name && target > 0) {
    M.addGoal({ name, target, saved: 0, target_date: str(f, "target_date") });
  }
  return send(V.goalsPanel(goalData()));
}

export async function contributeGoalAction(req: Request, ctx: RouteContext) {
  const f = await req.formData();
  M.contributeGoal(id(ctx), cents(f, "amount"), int(f, "account_id") || null, M.todayStr());
  return send(V.goalsPanel(goalData()));
}

export const removeGoal = (_req: Request, ctx: RouteContext) => {
  M.deleteGoal(id(ctx));
  return send(V.goalsPanel(goalData()));
};

export const removeContribution = (_req: Request, ctx: RouteContext) => {
  M.deleteTxn(id(ctx));
  return send(V.goalsPanel(goalData()));
};
