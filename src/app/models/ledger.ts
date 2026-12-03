import { db, ensureTable, seedOnce } from "../../lib/db";
import "../migrations/001-merchant-transaction-enrichment";

/* ---------------------------------------------------------------- schema */

ensureTable(`CREATE TABLE IF NOT EXISTS currencies (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  rate REAL NOT NULL DEFAULT 1,
  updated_on TEXT NOT NULL DEFAULT ''
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'bank',
  institution TEXT NOT NULL DEFAULT '',
  balance INTEGER NOT NULL DEFAULT 0
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  limit_cents INTEGER NOT NULL DEFAULT 0,
  balance INTEGER NOT NULL DEFAULT 0,
  due_day INTEGER NOT NULL DEFAULT 5,
  apr REAL NOT NULL DEFAULT 0
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  lender TEXT NOT NULL DEFAULT '',
  principal INTEGER NOT NULL DEFAULT 0,
  balance INTEGER NOT NULL DEFAULT 0,
  emi INTEGER NOT NULL DEFAULT 0,
  rate REAL NOT NULL DEFAULT 0,
  due_day INTEGER NOT NULL DEFAULT 10
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  target INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0,
  target_date TEXT NOT NULL DEFAULT ''
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL DEFAULT 0
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS recurring (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'expense',
  amount INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT '',
  day INTEGER NOT NULL DEFAULT 1,
  account_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS merchants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  default_kind TEXT NOT NULL DEFAULT '',
  default_category TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ''
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS txns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  occurred_on TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  account_id INTEGER,
  to_account_id INTEGER,
  card_id INTEGER,
  loan_id INTEGER,
  goal_id INTEGER,
  status TEXT NOT NULL DEFAULT 'cleared',
  recurring_id INTEGER,
  period TEXT,
  merchant_id INTEGER,
  merchant TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT ''
)`);

/* One posting per schedule per month — the database itself refuses a duplicate. */
db.run(`CREATE UNIQUE INDEX IF NOT EXISTS txns_recurring_period ON txns (recurring_id, period)`);

/* ------------------------------------------- multi-currency, added later */

export const BASE_CODE = "ZAR";
export const BASE_SYMBOL = "R";

const hasColumn = (table: string, col: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);
const addColumn = (table: string, col: string, decl: string) => {
  if (!hasColumn(table, col)) db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
};

addColumn("accounts", "currency", `TEXT NOT NULL DEFAULT '${BASE_CODE}'`);
addColumn("cards", "currency", `TEXT NOT NULL DEFAULT '${BASE_CODE}'`);
addColumn("loans", "currency", `TEXT NOT NULL DEFAULT '${BASE_CODE}'`);
addColumn("txns", "currency", `TEXT NOT NULL DEFAULT '${BASE_CODE}'`);
addColumn("txns", "base_amount", `INTEGER NOT NULL DEFAULT 0`);
addColumn("txns", "to_amount", `INTEGER`);
/* Entries written before currencies existed were in the base currency. */
db.run(`UPDATE txns SET base_amount = amount WHERE base_amount = 0`);

const insertCurrency = db.query(
  `INSERT OR IGNORE INTO currencies (code, name, symbol, rate, updated_on) VALUES (?, ?, ?, ?, ?)`,
);
(
  [
    [BASE_CODE, "South African Rand", "R", 1],
    ["USD", "US Dollar", "$", 18.4],
    ["EUR", "Euro", "€", 19.95],
    ["GBP", "British Pound", "£", 23.3],
    ["BWP", "Botswana Pula", "P", 1.34],
    ["AUD", "Australian Dollar", "A$", 12.1],
  ] as [string, string, string, number][]
).forEach(([code, name, symbol, rate]) => insertCurrency.run(code, name, symbol, rate, "2026-12-01"));
db.run(`UPDATE currencies SET rate = 1 WHERE code = '${BASE_CODE}'`);

/* ----------------------------------------------------------------- types */

export type Currency = { code: string; name: string; symbol: string; rate: number; updated_on: string };
export type Account = { id: number; name: string; kind: string; institution: string; balance: number; currency: string; symbol: string; rate: number };
export type Card = { id: number; name: string; issuer: string; limit_cents: number; balance: number; due_day: number; apr: number; currency: string; symbol: string; rate: number };
export type Loan = { id: number; name: string; lender: string; principal: number; balance: number; emi: number; rate: number; due_day: number; currency: string; symbol: string; fx: number };
export type Goal = { id: number; name: string; target: number; saved: number; target_date: string };
export type Budget = { id: number; category: string; amount: number };
export type Rule = { id: number; name: string; kind: string; amount: number; category: string; day: number; account_id: number | null; active: number; currency: string; symbol: string; fx: number; account_name: string | null };
export type Txn = {
  id: number; kind: string; label: string; amount: number; occurred_on: string; category: string;
  merchant_id: number | null; merchant: string; description: string;
  account_id: number | null; to_account_id: number | null; card_id: number | null; loan_id: number | null;
  goal_id: number | null; status: string; recurring_id: number | null; period: string | null;
  currency: string; base_amount: number; to_amount: number | null; symbol: string;
  account_name?: string | null; to_account_name?: string | null; card_name?: string | null;
  loan_name?: string | null; goal_name?: string | null;
};
export type NewTxn = {
  kind: string; label: string; amount: number; occurred_on: string; category?: string;
  merchant_id?: number | null; merchant?: string; description?: string;
  account_id?: number | null; to_account_id?: number | null; card_id?: number | null;
  loan_id?: number | null; goal_id?: number | null; status?: string;
  recurring_id?: number | null; period?: string | null;
  currency?: string; base_amount?: number; to_amount?: number | null;
};

export const EXPENSE_CATEGORIES = ["Housing", "Groceries", "Dining", "Transport", "Utilities", "Health", "Shopping", "Entertainment", "Education", "Travel", "Other"];
export const INCOME_CATEGORIES = ["Salary", "Freelance", "Business", "Interest", "Dividends", "Rental", "Refund", "Other"];

export type Merchant = {
  id: number; name: string; normalized_name: string; default_kind: string;
  default_category: string; created_at: string; transaction_count: number; imported_count: number;
};

const normalizeMerchantName = (name: string) => String(name ?? "").toLowerCase().trim().replace(/\s+/g, " ");

export const merchantByName = (name: string) => {
  const normalized = normalizeMerchantName(name);
  if (!normalized || normalized === "unknown") return null;
  return db.query(`SELECT * FROM merchants WHERE normalized_name = ? COLLATE NOCASE`).get(normalized) as Merchant | null;
};

/** Adds a merchant once, keeping a reviewed category as the default for future imports. */
export function ensureMerchant(name: string, kind = "", category = ""): number | null {
  const clean = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const normalized = normalizeMerchantName(clean);
  if (!clean || !normalized || normalized === "unknown") return null;
  const saveCategory = category && category !== "Other" ? category : "";
  db.query(`INSERT OR IGNORE INTO merchants (name, normalized_name, default_kind, default_category, created_at)
    VALUES (?, ?, ?, ?, ?)`).run(clean, normalized, kind, saveCategory, new Date().toISOString());
  const found = merchantByName(clean);
  if (!found) return null;
  if ((!found.default_kind || !found.default_category) && (kind || saveCategory)) {
    db.query(`UPDATE merchants SET default_kind = CASE WHEN default_kind = '' THEN ? ELSE default_kind END,
      default_category = CASE WHEN default_category = '' AND ? <> '' THEN ? ELSE default_category END WHERE id = ?`)
      .run(kind, saveCategory, saveCategory, found.id);
  }
  return found.id;
}

export const setMerchantDefault = (id: number, kind: string, category: string) =>
  db.query(`UPDATE merchants SET default_kind = ?, default_category = ? WHERE id = ?`)
    .run(kind, category, id);

export const listMerchants = () => db.query(`SELECT m.*,
    (SELECT COUNT(*) FROM txns t WHERE t.merchant_id = m.id) AS transaction_count,
    (SELECT COUNT(*) FROM import_rows r WHERE r.merchant_id = m.id) AS imported_count
  FROM merchants m ORDER BY m.name COLLATE NOCASE`).all() as Merchant[];

/* ------------------------------------------------------------- date util */

export const pad2 = (n: number) => String(n).padStart(2, "0");
export const todayStr = () => new Date().toISOString().slice(0, 10);
export const currentMonth = () => todayStr().slice(0, 7);
export const monthShift = (m: string, delta: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
};
export const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-ZA", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthShort = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-ZA", { month: "short", timeZone: "UTC" });
export const daysInMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
};
export const firstWeekday = (m: string) => new Date(`${m}-01T00:00:00Z`).getUTCDay();
export const validMonth = (v: string | null) => (v && /^\d{4}-\d{2}$/.test(v) ? v : currentMonth());

/* ------------------------------------------------------------ currencies */

export const listCurrencies = () =>
  db.query(`SELECT code, name, symbol, rate, updated_on FROM currencies
    ORDER BY (code = '${BASE_CODE}') DESC, code`).all() as Currency[];

export const currencyOf = (code: string) =>
  db.query(`SELECT code, name, symbol, rate, updated_on FROM currencies WHERE code = ?`).get(code) as Currency | null;

export const rateOf = (code: string) => {
  if (!code || code === BASE_CODE) return 1;
  return currencyOf(code)?.rate ?? 1;
};
export const symbolOf = (code: string) => currencyOf(code)?.symbol ?? BASE_SYMBOL;

/** Value of `amount` (minor units of `code`) expressed in the base currency. */
export const toBase = (amount: number, code: string) => Math.round(amount * rateOf(code));
/** Same value, moved from one currency to another at the stored rates. */
export const convert = (amount: number, from: string, to: string) =>
  from === to ? amount : Math.round((amount * rateOf(from)) / rateOf(to));

export const upsertCurrency = (c: { code: string; name: string; symbol: string; rate: number }) => {
  const code = c.code.toUpperCase().slice(0, 6);
  if (!code) return;
  const rate = code === BASE_CODE ? 1 : Math.max(0.0001, c.rate);
  db.query(`INSERT INTO currencies (code, name, symbol, rate, updated_on) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET name = excluded.name, symbol = excluded.symbol,
      rate = excluded.rate, updated_on = excluded.updated_on`)
    .run(code, c.name || code, c.symbol || code, rate, todayStr());
};

export const currencyUsage = (code: string) =>
  (db.query(`SELECT
      (SELECT COUNT(*) FROM accounts WHERE currency = ?) +
      (SELECT COUNT(*) FROM cards WHERE currency = ?) +
      (SELECT COUNT(*) FROM loans WHERE currency = ?) +
      (SELECT COUNT(*) FROM txns WHERE currency = ?) AS v`)
    .get(code, code, code, code) as { v: number }).v;

export const deleteCurrency = (code: string) => {
  if (code === BASE_CODE || currencyUsage(code) > 0) return false;
  db.query(`DELETE FROM currencies WHERE code = ?`).run(code);
  return true;
};

/* ------------------------------------------------------------- balances */

const adjAccount = db.query(`UPDATE accounts SET balance = balance + ? WHERE id = ?`);
const adjCard = db.query(`UPDATE cards SET balance = max(0, balance + ?) WHERE id = ?`);
const adjLoan = db.query(`UPDATE loans SET balance = max(0, balance + ?) WHERE id = ?`);
const adjGoal = db.query(`UPDATE goals SET saved = max(0, saved + ?) WHERE id = ?`);

type Effect = {
  kind: string; amount: number; status?: string; base_amount?: number; to_amount?: number | null;
  account_id?: number | null; to_account_id?: number | null; card_id?: number | null;
  loan_id?: number | null; goal_id?: number | null;
};

function applyEffect(t: Effect, sign: number) {
  const a = sign * t.amount;
  /* The far side of a movement may be held in another currency. */
  const far = sign * (t.to_amount ?? t.amount);
  const base = sign * (t.base_amount ?? t.amount);
  if (t.kind === "income") {
    /* Expected income is a promise, not money: it never touches a balance. */
    if ((t.status ?? "cleared") === "received" && t.account_id) adjAccount.run(a, t.account_id);
  } else if (t.kind === "expense") {
    if (t.card_id) adjCard.run(a, t.card_id);
    else if (t.account_id) adjAccount.run(-a, t.account_id);
  } else if (t.kind === "transfer") {
    if (t.account_id) adjAccount.run(-a, t.account_id);
    if (t.to_account_id) adjAccount.run(far, t.to_account_id);
    if (t.goal_id) adjGoal.run(base, t.goal_id);
  } else if (t.kind === "card_payment") {
    if (t.account_id) adjAccount.run(-a, t.account_id);
    if (t.card_id) adjCard.run(-far, t.card_id);
  } else if (t.kind === "loan_payment") {
    if (t.account_id) adjAccount.run(-a, t.account_id);
    if (t.loan_id) adjLoan.run(-far, t.loan_id);
  }
}

/* --------------------------------------------------------------- accounts */

const ACCOUNT_SELECT = `SELECT a.id, a.name, a.kind, a.institution, a.balance, a.currency,
    COALESCE(c.symbol, '${BASE_SYMBOL}') AS symbol, COALESCE(c.rate, 1) AS rate
  FROM accounts a LEFT JOIN currencies c ON c.code = a.currency`;

export const listAccounts = () => db.query(`${ACCOUNT_SELECT} ORDER BY a.kind, a.name`).all() as Account[];
export const accountById = (id: number) => db.query(`${ACCOUNT_SELECT} WHERE a.id = ?`).get(id) as Account | null;
export const addAccount = (a: { name: string; kind: string; institution: string; balance: number; currency: string }) =>
  db.query(`INSERT INTO accounts (name, kind, institution, balance, currency) VALUES (?, ?, ?, ?, ?)`)
    .run(a.name, a.kind, a.institution, a.balance, a.currency);
export const deleteAccount = (id: number) => db.query(`DELETE FROM accounts WHERE id = ?`).run(id);
/** In the base currency. */
export const accountsTotal = () =>
  Math.round((db.query(`SELECT COALESCE(SUM(a.balance * COALESCE(c.rate, 1)), 0) AS v
    FROM accounts a LEFT JOIN currencies c ON c.code = a.currency`).get() as { v: number }).v);

/* ------------------------------------------------------------------ cards */

const CARD_SELECT = `SELECT k.id, k.name, k.issuer, k.limit_cents, k.balance, k.due_day, k.apr, k.currency,
    COALESCE(c.symbol, '${BASE_SYMBOL}') AS symbol, COALESCE(c.rate, 1) AS rate
  FROM cards k LEFT JOIN currencies c ON c.code = k.currency`;

export const listCards = () => db.query(`${CARD_SELECT} ORDER BY k.due_day`).all() as Card[];
export const cardById = (id: number) => db.query(`${CARD_SELECT} WHERE k.id = ?`).get(id) as Card | null;
export const addCard = (c: { name: string; issuer: string; limit_cents: number; balance: number; due_day: number; apr: number; currency: string }) =>
  db.query(`INSERT INTO cards (name, issuer, limit_cents, balance, due_day, apr, currency) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(c.name, c.issuer, c.limit_cents, c.balance, c.due_day, c.apr, c.currency);
export const deleteCard = (id: number) => db.query(`DELETE FROM cards WHERE id = ?`).run(id);
export const cardsDebt = () =>
  Math.round((db.query(`SELECT COALESCE(SUM(k.balance * COALESCE(c.rate, 1)), 0) AS v
    FROM cards k LEFT JOIN currencies c ON c.code = k.currency`).get() as { v: number }).v);
export const cardsLimit = () =>
  Math.round((db.query(`SELECT COALESCE(SUM(k.limit_cents * COALESCE(c.rate, 1)), 0) AS v
    FROM cards k LEFT JOIN currencies c ON c.code = k.currency`).get() as { v: number }).v);

/* ------------------------------------------------------------------ loans */

const LOAN_SELECT = `SELECT l.id, l.name, l.lender, l.principal, l.balance, l.emi, l.rate, l.due_day, l.currency,
    COALESCE(c.symbol, '${BASE_SYMBOL}') AS symbol, COALESCE(c.rate, 1) AS fx
  FROM loans l LEFT JOIN currencies c ON c.code = l.currency`;

export const listLoans = () => db.query(`${LOAN_SELECT} ORDER BY l.due_day`).all() as Loan[];
export const loanById = (id: number) => db.query(`${LOAN_SELECT} WHERE l.id = ?`).get(id) as Loan | null;
export const addLoan = (l: { name: string; lender: string; principal: number; balance: number; emi: number; rate: number; due_day: number; currency: string }) =>
  db.query(`INSERT INTO loans (name, lender, principal, balance, emi, rate, due_day, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(l.name, l.lender, l.principal, l.balance, l.emi, l.rate, l.due_day, l.currency);
export const deleteLoan = (id: number) => db.query(`DELETE FROM loans WHERE id = ?`).run(id);
export const loansDebt = () =>
  Math.round((db.query(`SELECT COALESCE(SUM(l.balance * COALESCE(c.rate, 1)), 0) AS v
    FROM loans l LEFT JOIN currencies c ON c.code = l.currency`).get() as { v: number }).v);

/* ------------------------------------------------------------------ goals */
/* Goals are kept in the base currency: a pot, not an account. */

export const listGoals = () =>
  db.query(`SELECT id, name, target, saved, target_date FROM goals ORDER BY target_date`).all() as Goal[];
export const addGoal = (g: { name: string; target: number; saved: number; target_date: string }) =>
  db.query(`INSERT INTO goals (name, target, saved, target_date) VALUES (?, ?, ?, ?)`).run(g.name, g.target, g.saved, g.target_date);
export const deleteGoal = (id: number) => db.query(`DELETE FROM goals WHERE id = ?`).run(id);
export const goalsSaved = () => (db.query(`SELECT COALESCE(SUM(saved), 0) AS v FROM goals`).get() as { v: number }).v;

/* ---------------------------------------------------------------- budgets */
/* Budgets are set in the base currency and measured against converted spend. */

export const listBudgets = (month: string) =>
  db.query(`SELECT b.id, b.category, b.amount,
      COALESCE((SELECT SUM(t.base_amount) FROM txns t
        WHERE t.kind = 'expense' AND t.category = b.category AND substr(t.occurred_on, 1, 7) = ?), 0) AS spent
    FROM budgets b ORDER BY b.amount DESC`).all(month) as (Budget & { spent: number })[];
export const saveBudget = (category: string, amount: number) =>
  db.query(`INSERT INTO budgets (category, amount) VALUES (?, ?)
    ON CONFLICT(category) DO UPDATE SET amount = excluded.amount`).run(category, amount);
export const deleteBudget = (id: number) => db.query(`DELETE FROM budgets WHERE id = ?`).run(id);

/* ------------------------------------------------------------------ txns */

const TXN_SELECT = `SELECT t.*, a.name AS account_name, b.name AS to_account_name,
    c.name AS card_name, l.name AS loan_name, g.name AS goal_name,
    COALESCE(cu.symbol, '${BASE_SYMBOL}') AS symbol
  FROM txns t
  LEFT JOIN accounts a ON a.id = t.account_id
  LEFT JOIN accounts b ON b.id = t.to_account_id
  LEFT JOIN cards c ON c.id = t.card_id
  LEFT JOIN loans l ON l.id = t.loan_id
  LEFT JOIN goals g ON g.id = t.goal_id
  LEFT JOIN currencies cu ON cu.code = t.currency`;

export function addTxn(t: NewTxn) {
  const currency = t.currency || BASE_CODE;
  const base = t.base_amount ?? toBase(t.amount, currency);
  const res = db.query(`INSERT OR IGNORE INTO txns
      (kind, label, amount, occurred_on, category, account_id, to_account_id, card_id, loan_id, goal_id,
       status, recurring_id, period, currency, base_amount, to_amount, merchant_id, merchant, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(t.kind, t.label, t.amount, t.occurred_on, t.category ?? "", t.account_id ?? null, t.to_account_id ?? null,
      t.card_id ?? null, t.loan_id ?? null, t.goal_id ?? null, t.status ?? "cleared", t.recurring_id ?? null,
      t.period ?? null, currency, base, t.to_amount ?? null, t.merchant_id ?? null, t.merchant ?? "", t.description ?? t.label);
  if (!res.changes) return false;
  applyEffect({ ...t, base_amount: base } as Effect, 1);
  return true;
}

export function deleteTxn(id: number) {
  const row = db.query(`SELECT * FROM txns WHERE id = ?`).get(id) as Txn | null;
  if (!row) return;
  applyEffect(row as Effect, -1);
  db.query(`DELETE FROM txns WHERE id = ?`).run(id);
}

export function receiveIncome(id: number) {
  const row = db.query(`SELECT * FROM txns WHERE id = ?`).get(id) as Txn | null;
  if (!row || row.kind !== "income" || row.status === "received") return;
  db.query(`UPDATE txns SET status = 'received', occurred_on = ? WHERE id = ?`).run(todayStr(), id);
  applyEffect({ ...row, status: "received" } as Effect, 1);
}

export const listIncome = (month: string) =>
  db.query(`${TXN_SELECT} WHERE t.kind = 'income' AND substr(t.occurred_on, 1, 7) = ?
    ORDER BY t.occurred_on DESC, t.id DESC`).all(month) as Txn[];
export const listExpenses = (month: string) =>
  db.query(`${TXN_SELECT} WHERE t.kind = 'expense' AND substr(t.occurred_on, 1, 7) = ?
    ORDER BY t.occurred_on DESC, t.id DESC`).all(month) as Txn[];
export const listExcluded = (month: string) =>
  db.query(`${TXN_SELECT} WHERE t.kind IN ('transfer', 'card_payment', 'loan_payment')
    AND substr(t.occurred_on, 1, 7) = ? ORDER BY t.occurred_on DESC, t.id DESC`).all(month) as Txn[];
export const recentOfKind = (kind: string, n: number) =>
  db.query(`${TXN_SELECT} WHERE t.kind = ? ORDER BY t.occurred_on DESC, t.id DESC LIMIT ?`).all(kind, n) as Txn[];
export const recentTransfers = (n: number) =>
  db.query(`${TXN_SELECT} WHERE t.kind = 'transfer' AND t.goal_id IS NULL ORDER BY t.occurred_on DESC, t.id DESC LIMIT ?`).all(n) as Txn[];
export const recentContributions = (n: number) =>
  db.query(`${TXN_SELECT} WHERE t.kind = 'transfer' AND t.goal_id IS NOT NULL ORDER BY t.occurred_on DESC, t.id DESC LIMIT ?`).all(n) as Txn[];
export const recentTxns = (n: number) =>
  db.query(`${TXN_SELECT} ORDER BY t.occurred_on DESC, t.id DESC LIMIT ?`).all(n) as Txn[];

const sum = (sql: string, ...args: (string | number)[]) => (db.query(sql).get(...args) as { v: number }).v;

/* Every total below is in the base currency, via base_amount. */
export const monthIncome = (m: string) =>
  sum(`SELECT COALESCE(SUM(base_amount), 0) AS v FROM txns WHERE kind = 'income' AND status = 'received' AND substr(occurred_on, 1, 7) = ?`, m);
export const monthExpected = (m: string) =>
  sum(`SELECT COALESCE(SUM(base_amount), 0) AS v FROM txns WHERE kind = 'income' AND status = 'expected' AND substr(occurred_on, 1, 7) = ?`, m);
export const monthSpend = (m: string) =>
  sum(`SELECT COALESCE(SUM(base_amount), 0) AS v FROM txns WHERE kind = 'expense' AND substr(occurred_on, 1, 7) = ?`, m);
export const monthCardPayments = (m: string) =>
  sum(`SELECT COALESCE(SUM(base_amount), 0) AS v FROM txns WHERE kind = 'card_payment' AND substr(occurred_on, 1, 7) = ?`, m);
export const monthTransfers = (m: string) =>
  sum(`SELECT COALESCE(SUM(base_amount), 0) AS v FROM txns WHERE kind = 'transfer' AND substr(occurred_on, 1, 7) = ?`, m);
export const monthLoanPayments = (m: string) =>
  sum(`SELECT COALESCE(SUM(base_amount), 0) AS v FROM txns WHERE kind = 'loan_payment' AND substr(occurred_on, 1, 7) = ?`, m);
export const countKind = (m: string, kind: string) =>
  sum(`SELECT COUNT(*) AS v FROM txns WHERE kind = ? AND substr(occurred_on, 1, 7) = ?`, kind, m);

export const categoryTotals = (m: string) =>
  db.query(`SELECT category, SUM(base_amount) AS total, COUNT(*) AS n FROM txns
    WHERE kind = 'expense' AND substr(occurred_on, 1, 7) = ?
    GROUP BY category ORDER BY total DESC`).all(m) as { category: string; total: number; n: number }[];

export const topPayees = (m: string) =>
  db.query(`SELECT label, SUM(base_amount) AS total, COUNT(*) AS n FROM txns
    WHERE kind = 'expense' AND substr(occurred_on, 1, 7) = ?
    GROUP BY lower(label) ORDER BY total DESC LIMIT 6`).all(m) as { label: string; total: number; n: number }[];

export const incomeSources = (m: string) =>
  db.query(`SELECT category, SUM(base_amount) AS total FROM txns
    WHERE kind = 'income' AND status = 'received' AND substr(occurred_on, 1, 7) = ?
    GROUP BY category ORDER BY total DESC`).all(m) as { category: string; total: number }[];

export const currencyMix = (m: string) =>
  db.query(`SELECT t.currency AS code, COALESCE(cu.symbol, '${BASE_SYMBOL}') AS symbol,
      SUM(t.amount) AS own, SUM(t.base_amount) AS base, COUNT(*) AS n
    FROM txns t LEFT JOIN currencies cu ON cu.code = t.currency
    WHERE t.kind IN ('income', 'expense') AND substr(t.occurred_on, 1, 7) = ?
    GROUP BY t.currency ORDER BY base DESC`).all(m) as { code: string; symbol: string; own: number; base: number; n: number }[];

export function series(months: number, endMonth: string) {
  const out: { month: string; income: number; spend: number; saved: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = monthShift(endMonth, -i);
    const income = monthIncome(m);
    const spend = monthSpend(m);
    out.push({ month: m, income, spend, saved: income - spend });
  }
  return out;
}

/* -------------------------------------------------------------- recurring */

const RULE_SELECT = `SELECT r.id, r.name, r.kind, r.amount, r.category, r.day, r.account_id, r.active,
    COALESCE(a.currency, '${BASE_CODE}') AS currency, COALESCE(cu.symbol, '${BASE_SYMBOL}') AS symbol,
    COALESCE(cu.rate, 1) AS fx, a.name AS account_name
  FROM recurring r
  LEFT JOIN accounts a ON a.id = r.account_id
  LEFT JOIN currencies cu ON cu.code = COALESCE(a.currency, '${BASE_CODE}')`;

export const listRecurring = () => db.query(`${RULE_SELECT} ORDER BY r.day`).all() as Rule[];
export const addRecurring = (r: { name: string; kind: string; amount: number; category: string; day: number; account_id: number | null }) =>
  db.query(`INSERT INTO recurring (name, kind, amount, category, day, account_id) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(r.name, r.kind, r.amount, r.category, r.day, r.account_id);
export const deleteRecurring = (id: number) => db.query(`DELETE FROM recurring WHERE id = ?`).run(id);
export const toggleRecurring = (id: number) =>
  db.query(`UPDATE recurring SET active = CASE active WHEN 1 THEN 0 ELSE 1 END WHERE id = ?`).run(id);

export const postedIds = (period: string) =>
  new Set((db.query(`SELECT DISTINCT recurring_id AS id FROM txns WHERE period = ? AND recurring_id IS NOT NULL`)
    .all(period) as { id: number }[]).map((r) => r.id));

/** Idempotent: the unique (recurring_id, period) index makes a second call a no-op. */
export function postRecurring(id: number, period: string) {
  const r = db.query(`${RULE_SELECT} WHERE r.id = ?`).get(id) as Rule | null;
  if (!r) return false;
  const day = Math.min(r.day, daysInMonth(period));
  return addTxn({
    kind: r.kind,
    label: r.name,
    amount: r.amount,
    occurred_on: `${period}-${pad2(day)}`,
    category: r.category,
    account_id: r.account_id,
    status: r.kind === "income" ? "received" : "cleared",
    recurring_id: r.id,
    period,
    currency: r.currency,
  });
}

export function runDueRecurring() {
  const period = currentMonth();
  const today = Number(todayStr().slice(8, 10));
  let posted = 0;
  for (const r of listRecurring()) {
    if (!r.active) continue;
    if (r.day > today) continue;
    if (postRecurring(r.id, period)) posted++;
  }
  return posted;
}

/* --------------------------------------------------------------- payments */

/** `amount` is in the paying account's currency; the card side is converted. */
export function payCard(id: number, amount: number, accountId: number | null, on: string) {
  const c = cardById(id);
  if (!c || amount <= 0) return;
  const from = accountId ? accountById(accountId)?.currency ?? BASE_CODE : c.currency;
  addTxn({
    kind: "card_payment",
    label: `Bill payment · ${c.name}`,
    amount,
    occurred_on: on,
    category: "Card bill",
    account_id: accountId,
    card_id: id,
    currency: from,
    to_amount: convert(amount, from, c.currency),
  });
}

export function payLoan(id: number, amount: number, accountId: number | null, on: string) {
  const l = loanById(id);
  if (!l || amount <= 0) return;
  const from = accountId ? accountById(accountId)?.currency ?? BASE_CODE : l.currency;
  addTxn({
    kind: "loan_payment",
    label: `Instalment · ${l.name}`,
    amount,
    occurred_on: on,
    category: "Debt service",
    account_id: accountId,
    loan_id: id,
    currency: from,
    to_amount: convert(amount, from, l.currency),
  });
}

/** Goals are held in the base currency, so the pot grows by the converted value. */
export function contributeGoal(id: number, amount: number, accountId: number | null, on: string) {
  const g = db.query(`SELECT * FROM goals WHERE id = ?`).get(id) as Goal | null;
  if (!g || amount <= 0) return;
  const from = accountId ? accountById(accountId)?.currency ?? BASE_CODE : BASE_CODE;
  addTxn({
    kind: "transfer",
    label: `Saved toward ${g.name}`,
    amount,
    occurred_on: on,
    category: "Savings transfer",
    account_id: accountId,
    goal_id: id,
    currency: from,
  });
}

export function transfer(fromId: number, toId: number, amount: number, on: string) {
  const a = accountById(fromId);
  const b = accountById(toId);
  if (!a || !b || amount <= 0 || fromId === toId) return;
  addTxn({
    kind: "transfer",
    label: `${a.name} → ${b.name}`,
    amount,
    occurred_on: on,
    category: "Internal transfer",
    account_id: fromId,
    to_account_id: toId,
    currency: a.currency,
    to_amount: convert(amount, a.currency, b.currency),
  });
}

/* --------------------------------------------------------------- calendar */

export type CalEvent = { day: number; title: string; sub: string; amount: number; type: string; done: boolean };

export function calendarEvents(month: string): CalEvent[] {
  const out: CalEvent[] = [];
  const dim = daysInMonth(month);
  const done = postedIds(month);
  for (const r of listRecurring()) {
    if (!r.active) continue;
    out.push({
      day: Math.min(r.day, dim),
      title: r.name,
      sub: r.kind === "income" ? "Recurring income" : "Recurring payment",
      amount: Math.round(r.amount * r.fx),
      type: r.kind === "income" ? "income" : "expense",
      done: done.has(r.id),
    });
  }
  for (const c of listCards()) {
    const paid = (db.query(`SELECT COUNT(*) AS v FROM txns WHERE kind = 'card_payment' AND card_id = ? AND substr(occurred_on, 1, 7) = ?`)
      .get(c.id, month) as { v: number }).v > 0;
    out.push({ day: Math.min(c.due_day, dim), title: `${c.name} bill`, sub: "Statement due", amount: Math.round(c.balance * c.rate), type: "card", done: paid });
  }
  for (const l of listLoans()) {
    const paid = (db.query(`SELECT COUNT(*) AS v FROM txns WHERE kind = 'loan_payment' AND loan_id = ? AND substr(occurred_on, 1, 7) = ?`)
      .get(l.id, month) as { v: number }).v > 0;
    out.push({ day: Math.min(l.due_day, dim), title: `${l.name}`, sub: "Instalment due", amount: Math.round(l.emi * l.fx), type: "loan", done: paid });
  }
  for (const t of db.query(`SELECT * FROM txns WHERE kind = 'income' AND status = 'expected' AND substr(occurred_on, 1, 7) = ?`)
    .all(month) as Txn[]) {
    out.push({ day: Number(t.occurred_on.slice(8, 10)), title: t.label, sub: "Expected — not counted yet", amount: t.base_amount, type: "expected", done: false });
  }
  return out.sort((a, b) => a.day - b.day);
}

/* ------------------------------------------------------------------- seed */

seedOnce("accounts", () => {
  const R = (rand: number) => Math.round(rand * 100);

  const acct = db.query(`INSERT INTO accounts (name, kind, institution, balance, currency) VALUES (?, ?, ?, ?, ?)`);
  acct.run("Cheque account", "bank", "FNB", R(28450), BASE_CODE);
  acct.run("GoalSave savings", "savings", "TymeBank", R(96200), BASE_CODE);
  acct.run("Cash wallet", "cash", "", R(1250), BASE_CODE);
  acct.run("EasyEquities ZAR", "investment", "EasyEquities", R(154000), BASE_CODE);
  acct.run("Wise USD balance", "bank", "Wise", 84000, "USD");

  const card = db.query(`INSERT INTO cards (name, issuer, limit_cents, balance, due_day, apr, currency) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  card.run("Aspire credit card", "FNB", R(40000), R(12840), 18, 20.25, BASE_CODE);
  card.run("Discovery Bank Gold", "Discovery Bank", R(25000), R(4625), 7, 18.5, BASE_CODE);

  const loan = db.query(`INSERT INTO loans (name, lender, principal, balance, emi, rate, due_day, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  loan.run("Vehicle finance — VW Polo", "WesBank", R(280000), R(164200), R(5420), 11.75, 12, BASE_CODE);
  loan.run("Student loan", "Standard Bank", R(120000), R(68400), R(2650), 9.5, 21, BASE_CODE);

  const goal = db.query(`INSERT INTO goals (name, target, saved, target_date) VALUES (?, ?, ?, ?)`);
  goal.run("Emergency fund — 6 months", R(90000), R(58400), "2027-09-30");
  goal.run("Japan trip, spring", R(60000), R(21500), "2027-03-20");
  goal.run("New laptop", R(28000), R(9500), "2027-05-01");

  const bud = db.query(`INSERT INTO budgets (category, amount) VALUES (?, ?)`);
  bud.run("Groceries", R(4500));
  bud.run("Dining", R(1800));
  bud.run("Transport", R(2400));
  bud.run("Utilities", R(2200));
  bud.run("Shopping", R(1500));
  bud.run("Entertainment", R(800));

  const rec = db.query(`INSERT INTO recurring (name, kind, amount, category, day, account_id) VALUES (?, ?, ?, ?, ?, ?)`);
  rec.run("Salary — Northwind Analytics", "income", R(42500), "Salary", 1, 1);
  rec.run("Rent — Melville apartment", "expense", R(11500), "Housing", 1, 1);
  rec.run("Spotify Premium", "expense", R(119), "Entertainment", 4, 1);
  rec.run("Vodacom fibre", "expense", R(899), "Utilities", 9, 1);
  rec.run("Virgin Active gym", "expense", R(599), "Health", 15, 1);

  const ins = db.query(`INSERT INTO txns (kind, label, amount, occurred_on, category, account_id, to_account_id,
    card_id, loan_id, goal_id, status, currency, base_amount, to_amount)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  type Opt = { account?: number; to?: number; card?: number; loan?: number; goal?: number; status?: string; currency?: string; to_amount?: number };
  const t = (kind: string, label: string, amount: number, on: string, category: string, o: Opt = {}) => {
    const code = o.currency ?? BASE_CODE;
    ins.run(kind, label, amount, on, category, o.account ?? null, o.to ?? null, o.card ?? null, o.loan ?? null,
      o.goal ?? null, o.status ?? "cleared", code, toBase(amount, code), o.to_amount ?? null);
  };

  const now = currentMonth();

  /* This month, so far */
  t("expense", "Woolworths Food", R(842), `${now}-01`, "Groceries", { account: 1 });
  t("expense", "Engen garage", R(620), `${now}-02`, "Transport", { card: 1 });
  t("expense", "Seattle Coffee Co", R(68), `${now}-02`, "Dining", { account: 3 });
  t("expense", "Takealot — winter boots", R(1299), `${now}-03`, "Shopping", { card: 2 });
  t("expense", "Figma annual plan", 1500, `${now}-02`, "Education", { account: 5, currency: "USD" });
  t("income", "Freelance — Orbit Studio", R(6500), `${now}-02`, "Freelance", { account: 1, status: "received" });
  t("income", "Invoice #214 — Calder Design (USD)", 120000, `${now}-18`, "Freelance", { account: 5, currency: "USD", status: "expected" });
  t("card_payment", "Bill payment · Discovery Bank Gold", R(2000), `${now}-03`, "Card bill", { account: 1, card: 2, to_amount: R(2000) });
  t("transfer", "Cheque account → GoalSave savings", R(3500), `${now}-02`, "Internal transfer", { account: 1, to: 2, to_amount: R(3500) });

  /* Five months of history, for the trends */
  const past = [
    { g: 4310, d: 1870, tr: 2120, u: 2310, s: 1860, e: 920, extra: 4200 },
    { g: 3940, d: 2240, tr: 1880, u: 2174, s: 940, e: 690, extra: 0 },
    { g: 4690, d: 1650, tr: 2290, u: 2641, s: 2430, e: 1340, extra: 7800 },
    { g: 3572, d: 2310, tr: 1624, u: 1988, s: 1275, e: 760, extra: 0 },
    { g: 4148, d: 2709, tr: 1931, u: 2476, s: 1690, e: 1210, extra: 5400 },
  ];
  past.forEach((p, i) => {
    const m = monthShift(now, -(i + 1));
    t("income", "Salary — Northwind Analytics", R(42500), `${m}-01`, "Salary", { account: 1, status: "received" });
    if (p.extra) t("income", "Freelance project", R(p.extra), `${m}-14`, "Freelance", { account: 1, status: "received" });
    t("income", "Savings interest", R(312), `${m}-28`, "Interest", { account: 2, status: "received" });
    t("expense", "Rent — Melville apartment", R(11500), `${m}-01`, "Housing", { account: 1 });
    t("expense", "Groceries — monthly", R(p.g), `${m}-06`, "Groceries", { account: 1 });
    t("expense", "Restaurants & takeaways", R(p.d), `${m}-11`, "Dining", { card: 1 });
    t("expense", "Fuel & Gautrain", R(p.tr), `${m}-09`, "Transport", { account: 1 });
    t("expense", "Electricity, fibre & airtime", R(p.u), `${m}-10`, "Utilities", { account: 1 });
    t("expense", "Shopping", R(p.s), `${m}-17`, "Shopping", { card: 2 });
    t("expense", "Cinema, concerts, streaming", R(p.e), `${m}-22`, "Entertainment", { card: 1 });
    t("loan_payment", "Instalment · Vehicle finance — VW Polo", R(5420), `${m}-12`, "Debt service", { account: 1, loan: 1, to_amount: R(5420) });
    t("loan_payment", "Instalment · Student loan", R(2650), `${m}-21`, "Debt service", { account: 1, loan: 2, to_amount: R(2650) });
    t("card_payment", "Bill payment · Aspire credit card", R(3000), `${m}-18`, "Card bill", { account: 1, card: 1, to_amount: R(3000) });
    t("transfer", "Cheque account → GoalSave savings", R(3500), `${m}-02`, "Internal transfer", { account: 1, to: 2, to_amount: R(3500) });
    t("transfer", "Saved toward Emergency fund — 6 months", R(1500), `${m}-03`, "Savings transfer", { account: 1, goal: 1 });
  });
});
