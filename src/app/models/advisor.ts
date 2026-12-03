/* PocketLedger — the money coach.
 *
 * Two parts live here: the chat transcript (one table), and the briefing that
 * is handed to the model on every question. The briefing is built from the
 * ledger itself, so the coach answers with the owner's real figures and never
 * has to guess. With OPENAI_API_KEY set the answer comes from the model; with
 * no key the built-in coach answers from the same briefing, so the panel is
 * useful the moment it is opened. */

import { db, ensureTable } from "../../lib/db";
import * as M from "./ledger";
import { importStats, listImports } from "./statements";

ensureTable(`CREATE TABLE IF NOT EXISTS ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
)`);

export type ChatMessage = { id: number; role: string; body: string; created_at: string };

export const listMessages = () =>
  db.query(`SELECT id, role, body, created_at FROM ai_messages ORDER BY id`).all() as ChatMessage[];

export const addMessage = (role: string, body: string) =>
  db.query(`INSERT INTO ai_messages (role, body, created_at) VALUES (?, ?, ?)`)
    .run(role, body, new Date().toISOString());

export const clearMessages = () => db.query(`DELETE FROM ai_messages`).run();

export const hasApiKey = () => (process.env.OPENAI_API_KEY || "").trim().length > 0;

export const PROMPTS = [
  "Where is my money going this month?",
  "Three ways I could cut my expenses",
  "Explain my latest statement import",
  "How do I clear my card debt faster?",
  "Am I saving enough for my goals?",
  "How can I improve my financial standing?",
];

/* ------------------------------------------------------------- formatting */

const rand = (cents: number) =>
  `R${Math.round(cents / 100).toLocaleString("en-ZA").replace(/ /g, " ")}`;
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/* --------------------------------------------------------------- briefing */

type Snap = {
  month: string;
  label: string;
  income: number;
  expected: number;
  spend: number;
  net: number;
  rate: number;
  cats: { category: string; total: number; n: number }[];
  payees: { label: string; total: number; n: number }[];
  budgets: (M.Budget & { spent: number })[];
  accounts: M.Account[];
  cards: M.Card[];
  loans: M.Loan[];
  goals: M.Goal[];
  rules: M.Rule[];
  assets: number;
  debts: number;
  worth: number;
  trail: { month: string; income: number; spend: number; saved: number }[];
  imports: { files: number; completed: number; waiting: number; attention: number; posted: number };
  latestImport: string;
};

export function snapshot(month = M.currentMonth()): Snap {
  const income = M.monthIncome(month);
  const spend = M.monthSpend(month);
  const assets = M.accountsTotal() + M.goalsSaved();
  const debts = M.cardsDebt() + M.loansDebt();
  const files = listImports();
  const latest = files[0];
  return {
    month,
    label: M.monthLabel(month),
    income,
    expected: M.monthExpected(month),
    spend,
    net: income - spend,
    rate: share(income - spend, income),
    cats: M.categoryTotals(month).slice(0, 7),
    payees: M.topPayees(month).slice(0, 6),
    budgets: M.listBudgets(month),
    accounts: M.listAccounts().slice(0, 10),
    cards: M.listCards(),
    loans: M.listLoans(),
    goals: M.listGoals(),
    rules: M.listRecurring(),
    assets,
    debts,
    worth: assets - debts,
    trail: M.series(6, month),
    imports: importStats(),
    latestImport: latest ? `${latest.filename} (${latest.format.toUpperCase()}, ${latest.status}, ${latest.created_on})` : "none yet",
  };
}

/** The plain-text briefing the model reads before answering. */
export function briefing(s: Snap) {
  const lines: string[] = [];
  lines.push(`PocketLedger briefing · today ${M.todayStr()} · base currency ZAR (R). All figures are converted to Rand.`);
  lines.push(`${s.label}: income received ${rand(s.income)}, income still expected ${rand(s.expected)}, expenses ${rand(s.spend)}, left over ${rand(s.net)} (savings rate ${s.rate}%).`);
  lines.push(`Last six months (income / expenses / kept): ${s.trail.map((t) => `${M.monthShort(t.month)} ${rand(t.income)} / ${rand(t.spend)} / ${rand(t.saved)}`).join("; ")}.`);
  lines.push(s.cats.length
    ? `Expense categories this month: ${s.cats.map((c) => `${c.category || "Uncategorised"} ${rand(c.total)} (${share(c.total, s.spend)}%, ${c.n} entries)`).join("; ")}.`
    : "No expenses recorded this month yet.");
  if (s.payees.length) lines.push(`Biggest payees: ${s.payees.map((p) => `${p.label} ${rand(p.total)} over ${p.n}`).join("; ")}.`);
  lines.push(s.budgets.length
    ? `Budgets: ${s.budgets.map((b) => `${b.category} ${rand(b.spent)} of ${rand(b.amount)} (${share(b.spent, b.amount)}%)`).join("; ")}.`
    : "No category budgets have been set.");
  lines.push(s.accounts.length
    ? `Accounts: ${s.accounts.map((a) => `${a.name} (${a.kind}, ${a.currency}) ${rand(Math.round(a.balance * (a.rate || 1)))}`).join("; ")}. Cash total ${rand(M.accountsTotal())}.`
    : "No accounts captured.");
  lines.push(s.cards.length
    ? `Credit cards: ${s.cards.map((c) => `${c.name} balance ${rand(Math.round(c.balance * (c.rate || 1)))} of limit ${rand(Math.round(c.limit_cents * (c.rate || 1)))} (${share(c.balance, c.limit_cents)}% used), APR ${c.apr}%, due day ${c.due_day}`).join("; ")}.`
    : "No credit cards.");
  lines.push(s.loans.length
    ? `Loans: ${s.loans.map((l) => `${l.name} from ${l.lender} balance ${rand(Math.round(l.balance * (l.fx || 1)))}, instalment ${rand(Math.round(l.emi * (l.fx || 1)))}, rate ${l.rate}%, due day ${l.due_day}`).join("; ")}.`
    : "No loans.");
  lines.push(s.goals.length
    ? `Savings goals: ${s.goals.map((g) => `${g.name} ${rand(g.saved)} of ${rand(g.target)} (${share(g.saved, g.target)}%) by ${g.target_date}`).join("; ")}.`
    : "No savings goals set.");
  const active = s.rules.filter((r) => r.active);
  lines.push(`Recurring rules: ${active.length} active of ${s.rules.length}; monthly committed outgo ${rand(active.filter((r) => r.kind === "expense").reduce((t, r) => t + Math.round(r.amount * (r.fx || 1)), 0))}.`);
  lines.push(`Net worth: assets ${rand(s.assets)}, debts ${rand(s.debts)}, net ${rand(s.worth)}.`);
  lines.push(`Statement imports: ${s.imports.files} files, ${s.imports.completed} completed, ${s.imports.waiting} awaiting review, ${s.imports.attention} need attention, ${s.imports.posted} lines posted to the ledger. Latest: ${s.latestImport}.`);
  return lines.join("\n");
}

/* --------------------------------------------------- the built-in coach */

const bullet = (s: string) => `- ${s}`;

function spendAdvice(s: Snap) {
  if (!s.cats.length) return ["No expenses are captured for " + s.label + " yet. Import a statement or add a few expenses and I can show you exactly where the money goes."];
  const top = s.cats[0];
  const out = [
    `**${top.category || "Uncategorised"}** is your biggest line this month: ${rand(top.total)}, ${share(top.total, s.spend)}% of ${rand(s.spend)} spent across ${top.n} entries.`,
    "Three cuts worth making:",
  ];
  s.cats.slice(0, 3).forEach((c) => {
    const trim = Math.round(c.total * 0.12);
    out.push(bullet(`${c.category || "Uncategorised"} — trimming 12% frees ${rand(trim)} a month (${rand(trim * 12)} a year).`));
  });
  if (s.payees.length > 1) {
    const p = s.payees[0];
    out.push(bullet(`${p.label} took ${rand(p.total)} over ${p.n} payments. One fewer visit a week is the easiest ${rand(Math.round(p.total / Math.max(p.n, 1)))}.`));
  }
  const over = s.budgets.filter((b) => b.spent > b.amount);
  if (over.length) out.push(`Over budget: ${over.map((b) => `${b.category} by ${rand(b.spent - b.amount)}`).join(", ")}. Pull those back first — the budget is already the decision you made.`);
  return out;
}

function savingAdvice(s: Snap) {
  const out = [
    `You kept **${rand(s.net)}** of ${rand(s.income)} in ${s.label} — a savings rate of ${s.rate}%.`,
  ];
  const target = Math.round(s.income * 0.2);
  if (s.income > 0 && s.net < target) {
    out.push(bullet(`A 20% rate would be ${rand(target)}: you are ${rand(target - s.net)} short.`));
  } else if (s.income > 0) {
    out.push(bullet(`That is already past the 20% mark — push the surplus into a goal before it leaks.`));
  }
  const avg = s.trail.reduce((t, m) => t + m.saved, 0) / Math.max(s.trail.length, 1);
  out.push(bullet(`Over six months you kept an average of ${rand(Math.round(avg))} a month.`));
  if (s.goals.length) {
    const g = s.goals[0];
    out.push(bullet(`Send the next ${rand(Math.max(Math.round(s.net * 0.5), 0))} to ${g.name} — it sits at ${share(g.saved, g.target)}% of ${rand(g.target)}.`));
  } else {
    out.push(bullet("Set one goal (an emergency fund of three months' expenses — about " + rand(s.spend * 3) + ") so the surplus has a destination."));
  }
  out.push(bullet("Automate it: a recurring rule on payday moves the money before you see it."));
  return out;
}

function debtAdvice(s: Snap) {
  if (!s.cards.length && !s.loans.length) return ["You carry no card or loan balances in PocketLedger — that is the strongest position on this screen. Keep the cash buffer growing instead."];
  const items = [
    ...s.cards.map((c) => ({ name: c.name, bal: Math.round(c.balance * (c.rate || 1)), rate: c.apr, kind: "card" })),
    ...s.loans.map((l) => ({ name: l.name, bal: Math.round(l.balance * (l.fx || 1)), rate: l.rate, kind: "loan" })),
  ].filter((i) => i.bal > 0).sort((a, b) => b.rate - a.rate);
  const out = [`Total debt is **${rand(s.debts)}**. Attack it by interest rate, highest first:`];
  items.forEach((i, n) => out.push(bullet(`${n + 1}. ${i.name} — ${rand(i.bal)} at ${i.rate}% (${i.kind}).`)));
  if (items.length) {
    const first = items[0];
    const extra = Math.max(Math.round(s.net * 0.4), 0);
    out.push(`Every extra Rand goes to **${first.name}** while the rest get their minimum. An extra ${rand(extra)} a month there saves roughly ${rand(Math.round((extra * 12 * first.rate) / 100))} of interest in the first year.`);
  }
  const util = share(s.cards.reduce((t, c) => t + c.balance, 0), s.cards.reduce((t, c) => t + c.limit_cents, 0));
  if (s.cards.length) out.push(bullet(`Card utilisation is ${util}%. Under 30% is what lenders like to see.`));
  return out;
}

function importAdvice(s: Snap) {
  const i = s.imports;
  const out = [
    `You have **${i.files}** statement ${i.files === 1 ? "file" : "files"} on record: ${i.completed} completed, ${i.waiting} awaiting your review, ${i.attention} needing attention. ${i.posted} lines are already in the ledger.`,
    bullet(`Latest file: ${s.latestImport}.`),
  ];
  if (i.waiting) out.push(bullet("Open Import Statements, check the detected lines, fix any category and press Post — nothing reaches the ledger until you approve it."));
  if (i.attention) out.push(bullet("The files needing attention are usually scanned or password-protected PDFs. Export CSV from the bank, or use the CSV template on the import page."));
  if (s.cats.length) out.push(bullet(`Since those lines landed, ${s.cats[0].category || "your largest category"} is the heaviest at ${rand(s.cats[0].total)} this month.`));
  out.push(bullet("CSV, Excel and PDF up to 20MB are all accepted; duplicates are flagged before posting."));
  return out;
}

function budgetAdvice(s: Snap) {
  if (!s.budgets.length) return [
    "No budgets are set yet. Start from what you actually spend:",
    ...s.cats.slice(0, 4).map((c) => bullet(`${c.category || "Uncategorised"} — set ${rand(Math.round(c.total * 0.9))} (you spent ${rand(c.total)} this month).`)),
    "A budget 10% under last month's actual is tight enough to notice and loose enough to keep.",
  ];
  const out = [`Budget check for ${s.label}:`];
  s.budgets.forEach((b) => {
    const p = share(b.spent, b.amount);
    out.push(bullet(`${b.category} — ${rand(b.spent)} of ${rand(b.amount)} (${p}%)${b.spent > b.amount ? ` · over by ${rand(b.spent - b.amount)}` : ` · ${rand(b.amount - b.spent)} left`}.`));
  });
  const uncovered = s.cats.filter((c) => !s.budgets.some((b) => b.category === c.category));
  if (uncovered.length) out.push(`No budget yet for ${uncovered.slice(0, 3).map((c) => c.category || "Uncategorised").join(", ")} — that is ${rand(uncovered.reduce((t, c) => t + c.total, 0))} spent unguarded.`);
  return out;
}

function goalAdvice(s: Snap) {
  if (!s.goals.length) return ["No goals yet. With " + rand(s.net) + " spare this month, an emergency fund of " + rand(s.spend * 3) + " (three months of expenses) is the first one to open."];
  const out = ["Goal pace:"];
  s.goals.forEach((g) => {
    const left = Math.max(g.target - g.saved, 0);
    const months = Math.max(1, Math.round((new Date(`${g.target_date}T00:00:00Z`).getTime() - Date.now()) / 2629800000));
    out.push(bullet(`${g.name} — ${rand(g.saved)} of ${rand(g.target)} (${share(g.saved, g.target)}%). ${rand(left)} to go by ${g.target_date}: about ${rand(Math.round(left / months))} a month for ${months} months.`));
  });
  out.push(`Your current surplus is ${rand(s.net)} a month, so ${s.net * 1 >= s.goals.reduce((t, g) => t + Math.max(g.target - g.saved, 0) / 12, 0) ? "the pace is affordable" : "either the dates move out or a category has to give"}.`);
  return out;
}

function standingAdvice(s: Snap) {
  const out = [
    `Net worth stands at **${rand(s.worth)}** — ${rand(s.assets)} of assets against ${rand(s.debts)} of debt.`,
    "The order I would work in:",
    bullet(`1. Buffer: hold ${rand(s.spend * 3)} in cash (three months of expenses). You have ${rand(M.accountsTotal())}.`),
  ];
  if (s.debts > 0) out.push(bullet(`2. Debt: clear the highest rate first — ${rand(s.debts)} outstanding is interest leaving every month.`));
  out.push(bullet(`${s.debts > 0 ? "3" : "2"}. Rate: lift savings from ${s.rate}% towards 20% of ${rand(s.income)}, which is ${rand(Math.round(s.income * 0.2))}.`));
  if (s.cats.length) out.push(bullet(`${s.debts > 0 ? "4" : "3"}. Trim: ${s.cats[0].category || "your top category"} at ${rand(s.cats[0].total)} is the single biggest lever.`));
  out.push(bullet(`${s.debts > 0 ? "5" : "4"}. Automate: recurring rules and goal contributions keep the plan running without willpower.`));
  return out;
}

function overview(s: Snap) {
  return [
    `Here is ${s.label} at a glance:`,
    bullet(`Income ${rand(s.income)} · expenses ${rand(s.spend)} · kept ${rand(s.net)} (${s.rate}%).`),
    bullet(s.cats.length ? `Biggest category: ${s.cats[0].category || "Uncategorised"} at ${rand(s.cats[0].total)}.` : "No expenses captured this month yet."),
    bullet(`Net worth ${rand(s.worth)} · debt ${rand(s.debts)} · cash ${rand(M.accountsTotal())}.`),
    "Ask me about cutting expenses, clearing debt faster, your budgets, your goals, a statement import, or how to improve your overall standing.",
  ];
}

/** The keyless coach: real figures, plain rules, no invention. */
export function localAdvice(question: string, s = snapshot()) {
  const q = question.toLowerCase();
  const has = (...words: string[]) => words.some((w) => q.includes(w));
  let body: string[];
  if (has("statement", "import", "pdf", "csv", "excel", "upload")) body = importAdvice(s);
  else if (has("budget")) body = budgetAdvice(s);
  else if (has("debt", "card", "loan", "interest", "apr", "credit")) body = debtAdvice(s);
  else if (has("goal", "emergency fund", "target")) body = goalAdvice(s);
  else if (has("cut", "reduce", "spend", "spending", "expense", "where is my money", "going")) body = spendAdvice(s);
  else if (has("save", "saving", "surplus", "rate")) body = savingAdvice(s);
  else if (has("improve", "standing", "net worth", "wealth", "better", "plan", "advice")) body = standingAdvice(s);
  else body = overview(s);
  return body.join("\n");
}

/* ----------------------------------------------------------- the model */

const SYSTEM = `You are the money coach inside PocketLedger, a private household ledger for a South African user.
Answer only from the briefing below plus ordinary personal-finance knowledge. Never invent a figure that is not in the briefing; if something is missing, say which screen would capture it.
Currency is South African Rand, written R12 500. Be concrete: name the category, the account, the amount, the month.
Keep answers under 180 words. Open with one sentence that answers the question, then 2-5 short bullets starting with "- ". Use **bold** only for a figure or a name that matters. No headings, no tables, no emoji.
Tone: calm, practical, encouraging, never preachy. You give guidance, not regulated financial advice; mention a professional only if asked about tax, investments or legal matters.`;

export async function answer(question: string, history: ChatMessage[]): Promise<string> {
  const snap = snapshot();
  const key = (process.env.OPENAI_API_KEY || "").trim();
  if (!key) return localAdvice(question, snap);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: (process.env.OPENAI_MODEL || "gpt-4o-mini").trim(),
        temperature: 0.4,
        max_tokens: 600,
        messages: [
          { role: "system", content: `${SYSTEM}\n\n--- BRIEFING ---\n${briefing(snap)}` },
          ...history.slice(-8).map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.body })),
          { role: "user", content: question },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return localAdvice(question, snap);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = (data.choices?.[0]?.message?.content || "").trim();
    return text || localAdvice(question, snap);
  } catch {
    return localAdvice(question, snap);
  }
}
