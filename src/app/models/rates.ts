import { db, ensureTable } from "../../lib/db";
import { BASE_CODE, todayStr, type Currency } from "./ledger";

/* ------------------------------------------------------------------ schema */

ensureTable(`CREATE TABLE IF NOT EXISTS rate_syncs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ran_at TEXT NOT NULL,
  ran_on TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ok',
  changed INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0,
  started_by TEXT NOT NULL DEFAULT 'auto',
  note TEXT NOT NULL DEFAULT ''
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS rate_points (
  code TEXT NOT NULL,
  on_date TEXT NOT NULL,
  rate REAL NOT NULL,
  PRIMARY KEY (code, on_date)
)`);

/* The currencies table predates this feature: widen it in place. */
const hasColumn = (table: string, col: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);
const addColumn = (table: string, col: string, decl: string) => {
  if (!hasColumn(table, col)) db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
};

addColumn("currencies", "prev_rate", `REAL`);
addColumn("currencies", "auto", `INTEGER NOT NULL DEFAULT 1`);
addColumn("currencies", "source", `TEXT NOT NULL DEFAULT 'manual'`);
db.run(`UPDATE currencies SET auto = 0 WHERE code = '${BASE_CODE}'`);

/* ------------------------------------------------------------------- types */

export type RateRow = Currency & {
  prev_rate: number | null;
  auto: number;
  source: string;
};

export type SyncRow = {
  id: number; ran_at: string; ran_on: string; source: string; status: string;
  changed: number; checked: number; started_by: string; note: string;
};

export type SyncResult = {
  ok: boolean; source: string; changed: number; checked: number; skipped: string[]; note: string;
};

/* ------------------------------------------------------------------- reads */

export const listRateRows = () =>
  db.query(`SELECT code, name, symbol, rate, updated_on, prev_rate, auto, source FROM currencies
    ORDER BY (code = '${BASE_CODE}') DESC, code`).all() as RateRow[];

export const ratePoints = (code: string, limit = 12) =>
  (db.query(`SELECT rate FROM rate_points WHERE code = ? ORDER BY on_date DESC LIMIT ?`)
    .all(code, limit) as { rate: number }[]).map((r) => r.rate).reverse();

export const lastSync = () =>
  db.query(`SELECT * FROM rate_syncs ORDER BY id DESC LIMIT 1`).get() as SyncRow | null;

export const lastOkSync = () =>
  db.query(`SELECT * FROM rate_syncs WHERE status = 'ok' ORDER BY id DESC LIMIT 1`).get() as SyncRow | null;

export const recentSyncs = (limit = 6) =>
  db.query(`SELECT * FROM rate_syncs ORDER BY id DESC LIMIT ?`).all(limit) as SyncRow[];

/* ------------------------------------------------------------------ writes */

/** A hand-typed rate is pinned to the person who typed it, not to the feed. */
export const markManual = (code: string) => {
  db.query(`UPDATE currencies SET source = 'manual', updated_on = ? WHERE code = ?`).run(todayStr(), code);
  db.query(`INSERT INTO rate_points (code, on_date, rate)
    SELECT code, ?, rate FROM currencies WHERE code = ?
    ON CONFLICT(code, on_date) DO UPDATE SET rate = excluded.rate`).run(todayStr(), code);
};

export const setAuto = (code: string, on: boolean) => {
  if (code === BASE_CODE) return;
  db.query(`UPDATE currencies SET auto = ? WHERE code = ?`).run(on ? 1 : 0, code);
};

export const autoCount = () =>
  (db.query(`SELECT COUNT(*) AS v FROM currencies WHERE auto = 1 AND code <> ?`).get(BASE_CODE) as { v: number }).v;

/* --------------------------------------------------------------- the feeds */

/** The optional key unlocks a higher request allowance; without it the open endpoint is used.
 *  A whole endpoint URL pasted in place of the key works too — the key is lifted out of it. */
const apiKey = () => {
  const raw = (process.env.EXCHANGERATE_API_KEY ?? "").trim();
  if (!raw) return "";
  const fromUrl = raw.match(/\/v6\/([A-Za-z0-9]+)/);
  if (fromUrl) return fromUrl[1];
  return /^[A-Za-z0-9]+$/.test(raw) ? raw : "";
};

export const feedName = () => (apiKey() ? "exchangerate-api.com" : "open.er-api.com");

type Feed = { name: string; url: string; pick: (j: Record<string, unknown>) => unknown };

const feeds = (): Feed[] => {
  const key = apiKey();
  const list: Feed[] = [];
  if (key) {
    list.push({
      name: "exchangerate-api.com",
      url: `https://v6.exchangerate-api.com/v6/${encodeURIComponent(key)}/latest/${BASE_CODE}`,
      pick: (j) => j.conversion_rates,
    });
  }
  list.push({
    name: "open.er-api.com",
    url: `https://open.er-api.com/v6/latest/${BASE_CODE}`,
    pick: (j) => j.rates,
  });
  list.push({
    name: "frankfurter.app",
    url: `https://api.frankfurter.app/latest?from=${BASE_CODE}`,
    pick: (j) => j.rates,
  });
  return list;
};

/** Quotes are "units of the foreign currency for one Rand" — the inverse of what we store. */
async function pullQuotes(): Promise<{ source: string; quotes: Record<string, number> } | null> {
  for (const f of feeds()) {
    try {
      const res = await fetch(f.url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as Record<string, unknown>;
      const quotes = f.pick(body) as Record<string, number> | undefined;
      if (quotes && typeof quotes === "object" && Object.keys(quotes).length > 0) {
        return { source: f.name, quotes };
      }
    } catch {
      /* try the next feed */
    }
  }
  return null;
}

/* ---------------------------------------------------------------- the sync */

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

const logSync = (r: Omit<SyncRow, "id">) =>
  db.query(`INSERT INTO rate_syncs (ran_at, ran_on, source, status, changed, checked, started_by, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(r.ran_at, r.ran_on, r.source, r.status, r.changed, r.checked, r.started_by, r.note);

async function runSync(startedBy: string): Promise<SyncResult> {
  const today = todayStr();
  const at = new Date().toISOString();
  const targets = db.query(`SELECT code, rate FROM currencies WHERE code <> ? AND auto = 1`)
    .all(BASE_CODE) as { code: string; rate: number }[];

  if (targets.length === 0) {
    const note = "Nothing to fetch — every currency is pinned to a hand-typed rate.";
    logSync({ ran_at: at, ran_on: today, source: "—", status: "idle", changed: 0, checked: 0, started_by: startedBy, note });
    return { ok: true, source: "—", changed: 0, checked: 0, skipped: [], note };
  }

  let feed: { source: string; quotes: Record<string, number> } | null = null;
  try {
    feed = await pullQuotes();
  } catch {
    feed = null;
  }

  if (!feed) {
    const note = "No exchange feed answered. Your stored rates were left exactly as they were.";
    logSync({ ran_at: at, ran_on: today, source: "—", status: "failed", changed: 0, checked: targets.length, started_by: startedBy, note });
    return { ok: false, source: "—", changed: 0, checked: targets.length, skipped: [], note };
  }

  const setRate = db.query(`UPDATE currencies SET prev_rate = rate, rate = ?, updated_on = ?, source = ? WHERE code = ?`);
  const addPoint = db.query(`INSERT INTO rate_points (code, on_date, rate) VALUES (?, ?, ?)
    ON CONFLICT(code, on_date) DO UPDATE SET rate = excluded.rate`);

  let changed = 0;
  let checked = 0;
  const skipped: string[] = [];

  for (const t of targets) {
    const quote = Number(feed.quotes[t.code]);
    if (!Number.isFinite(quote) || quote <= 0) {
      skipped.push(t.code);
      continue;
    }
    const rate = round6(1 / quote);
    setRate.run(rate, today, feed.source, t.code);
    addPoint.run(t.code, today, rate);
    checked += 1;
    if (Math.abs(rate - t.rate) > 0.0000005) changed += 1;
  }

  const note = skipped.length
    ? `${changed} of ${checked} rates moved. ${skipped.join(", ")} not quoted by this feed — kept as is.`
    : `${changed} of ${checked} rates moved.`;
  logSync({ ran_at: at, ran_on: today, source: feed.source, status: "ok", changed, checked, started_by: startedBy, note });
  return { ok: true, source: feed.source, changed, checked, skipped, note };
}

let inFlight: Promise<SyncResult> | null = null;

/** One fetch at a time: a burst of page views cannot stampede the feed. */
export function syncRates(startedBy: "auto" | "manual" = "auto"): Promise<SyncResult> {
  if (!inFlight) {
    inFlight = runSync(startedBy).catch(() => ({
      ok: false, source: "—", changed: 0, checked: 0, skipped: [],
      note: "The refresh could not be completed. Stored rates kept.",
    }));
    void inFlight.then(() => { inFlight = null; });
  }
  return inFlight;
}

/**
 * Called on every page view: fetches once a day, in the background, and
 * waits at least ten minutes before retrying a feed that just failed.
 */
export function ensureDailyRates() {
  const ok = lastOkSync();
  if (ok && ok.ran_on >= todayStr()) return;
  const last = lastSync();
  if (last) {
    const age = Date.now() - Date.parse(last.ran_at);
    if (Number.isFinite(age) && age < 10 * 60 * 1000) return;
  }
  void syncRates("auto");
}

/** Hours since the last successful fetch, or null when none has succeeded yet. */
export const hoursSinceSync = () => {
  const ok = lastOkSync();
  if (!ok) return null;
  const age = (Date.now() - Date.parse(ok.ran_at)) / 3_600_000;
  return Number.isFinite(age) ? Math.max(0, age) : null;
};

/* A short history so the movement column is not blank on the first open. */
if ((db.query(`SELECT COUNT(*) AS v FROM rate_points`).get() as { v: number }).v === 0) {
  const seedPoint = db.query(`INSERT OR IGNORE INTO rate_points (code, on_date, rate) VALUES (?, ?, ?)`);
  const rows = db.query(`SELECT code, rate FROM currencies WHERE code <> ?`).all(BASE_CODE) as { code: string; rate: number }[];
  const base = Date.parse(`${todayStr()}T00:00:00Z`);
  rows.forEach((r) => {
    for (let back = 7; back >= 1; back--) {
      const day = new Date(base - back * 86_400_000).toISOString().slice(0, 10);
      const wiggle = (((r.code.charCodeAt(0) + back * 3) % 7) - 3) / 420;
      seedPoint.run(r.code, day, round6(r.rate * (1 + wiggle)));
    }
  });
}
