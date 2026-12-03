import { inflateRawSync, inflateSync } from "node:zlib";
import { db, ensureTable } from "../../lib/db";
import { BASE_CODE, accountById, addTxn, deleteTxn, ensureMerchant, merchantByName, setMerchantDefault, todayStr } from "./ledger";

/* ---------------------------------------------------------------- schema */

ensureTable(`CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'csv',
  size INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'Statement',
  account_id INTEGER,
  status TEXT NOT NULL DEFAULT 'detected',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  created_on TEXT NOT NULL DEFAULT ''
)`);

ensureTable(`CREATE TABLE IF NOT EXISTS import_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id INTEGER NOT NULL,
  occurred_on TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  merchant TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'expense',
  category TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'ready',
  txn_id INTEGER,
  merchant_id INTEGER
)`);

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "20MB";

export type ImportJob = {
  id: number; filename: string; format: string; size: number; source: string;
  account_id: number | null; status: string; note: string; created_at: string; created_on: string;
  account_name?: string | null; institution?: string | null; account_kind?: string | null;
  currency?: string | null; symbol?: string | null;
};

export type ImportRow = {
  id: number; import_id: number; occurred_on: string; label: string; merchant: string;
  merchant_id: number | null; amount: number; kind: string; category: string; state: string; txn_id: number | null;
};

export type ParsedRow = {
  occurred_on: string; label: string; merchant: string; amount: number; kind: string; category: string;
};

export type ParseResult = { rows: ParsedRow[]; note: string; format: string };

/* ------------------------------------------------------------ small parse */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const year = y < 100 ? (y > 70 ? 1900 + y : 2000 + y) : y;
  if (year < 1980 || year > 2100) return null;
  return `${year}-${pad(m)}-${pad(d)}`;
};

/** Excel keeps a date as days since 1899-12-30. */
const fromSerial = (n: number) => {
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  return Number.isFinite(ms) ? d.toISOString().slice(0, 10) : null;
};

/** Reads the shapes a bank actually prints: 2026-11-16, 16/11/2026, 16 Nov 2026, Nov 16 2026. */
export function parseDate(raw: string, yearHint = new Date().getUTCFullYear()): string | null {
  const s = String(raw ?? "").trim().replace(/ /g, " ");
  if (!s) return null;

  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));

  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    /* Day first unless the first number can only be a month. */
    return a > 12 && b <= 12 ? iso(Number(m[3]), b, a) : b > 12 ? iso(Number(m[3]), a, b) : iso(Number(m[3]), b, a);
  }

  m = s.match(/^(\d{1,2})\s*[-\s/]\s*([A-Za-z]{3,9})\.?\s*[-\s/]?\s*(\d{2,4})?/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) {
    return iso(m[3] ? Number(m[3]) : yearHint, MONTHS[m[2].slice(0, 3).toLowerCase()], Number(m[1]));
  }

  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:\s*,)?\s*(\d{2,4})?/);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) {
    return iso(m[3] ? Number(m[3]) : yearHint, MONTHS[m[1].slice(0, 3).toLowerCase()], Number(m[2]));
  }

  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) return fromSerial(n);
  }
  return null;
}

/** Money in minor units. Understands 1 234,56 · 1,234.56 · (120.00) · 120.00- · R95,00 Cr. */
export function parseMoney(raw: string): number | null {
  let s = String(raw ?? "").trim().replace(/ /g, " ");
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  if (/\b(cr)\b\.?$/i.test(s)) sign = 1;
  else if (/\b(dr)\b\.?$/i.test(s)) sign = -1;
  s = s.replace(/[A-Za-z$€£¥₦]/g, "").trim();
  if (s.endsWith("-")) {
    sign = -1;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    sign = -1;
    s = s.slice(1);
  }
  if (s.startsWith("+")) s = s.slice(1);
  s = s.replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let cut = -1;
  if (lastComma > lastDot && s.length - lastComma - 1 <= 2) cut = lastComma;
  else if (lastDot > lastComma && s.length - lastDot - 1 <= 2) cut = lastDot;
  const whole = (cut >= 0 ? s.slice(0, cut) : s).replace(/[.,]/g, "");
  const frac = cut >= 0 ? `${s.slice(cut + 1)}00`.slice(0, 2) : "00";
  if (!/^\d*$/.test(whole) || whole === "") return null;
  return sign * (Number(whole) * 100 + Number(frac));
}

/* ------------------------------------------------------- naming & guessing */

const INCOME_WORDS = /\b(deposit|salary|salaris|payroll|wage|credit transfer|transfer in|refund|reversal|interest received|interest credit|dividend|cash in|received|rtc credit|inward|payment received|invoice)\b/i;

const EXPENSE_CATEGORY_HINTS: [RegExp, string][] = [
  [/\b(rent|bond|levy|landlord|mortgage|home loan|body corporate)\b/i, "Housing"],
  [/\b(checkers|woolworths food|pick n pay|pnp|spar|usave|shoprite|food lover|makro|grocer|supermarket|boxer)\b/i, "Groceries"],
  [/\b(kfc|mcdonald|nando|steers|debonairs|romans|pizza|restaurant|cafe|coffee|starbucks|uber eats|mr d|wimpy|burger)\b/i, "Dining"],
  [/\b(uber|bolt|taxi|fuel|petrol|garage|shell|engen|caltex|sasol|toll|parking|gautrain|bus|car wash|tyres)\b/i, "Transport"],
  [/\b(eskom|municipal|city of|water|electric|prepaid|vodacom|mtn|telkom|cell c|rain|afrihost|fibre|airtime|internet)\b/i, "Utilities"],
  [/\b(pharmacy|clinic|hospital|dis-chem|dischem|clicks|medical|discovery health|momentum health|doctor|dentist|optom)\b/i, "Health"],
  [/\b(takealot|superbalist|zara|h&m|mr price|amazon|shein|edgars|ackermans|pep|game|builders|incredible)\b/i, "Shopping"],
  [/\b(netflix|spotify|showmax|dstv|youtube|playstation|xbox|steam|cinema|ster-kinekor|nu metro|apple music)\b/i, "Entertainment"],
  [/\b(school|tuition|udemy|coursera|university|college|books|figma|adobe|microsoft|notion|canva|subscription)\b/i, "Education"],
  [/\b(flight|hotel|airbnb|booking\.com|travel|lodge|flysafair|kulula|emirates|airways|tour)\b/i, "Travel"],
  [/\b(fee|charge|service fee|admin fee|bank charge|interest charged|penalty)\b/i, "Other"],
];

const INCOME_CATEGORY_HINTS: [RegExp, string][] = [
  [/\b(salary|payroll|wage|salaris)\b/i, "Salary"],
  [/\b(invoice|freelance|consult|design|contract)\b/i, "Freelance"],
  [/\b(interest)\b/i, "Interest"],
  [/\b(dividend)\b/i, "Dividends"],
  [/\b(rent received|rental|tenant)\b/i, "Rental"],
  [/\b(refund|reversal|rebate)\b/i, "Refund"],
];

export const guessCategory = (text: string, kind: string) => {
  const hints = kind === "income" ? INCOME_CATEGORY_HINTS : EXPENSE_CATEGORY_HINTS;
  for (const [re, cat] of hints) if (re.test(text)) return cat;
  return kind === "income" ? "Other" : "Other";
};

const NOISE = /\b(purch|purchase|pos|card|debit order|do\b|eft|acb|payment to|payment from|int pymt|fee|ref|transaction|trf|tfr|txn|app transfer|online|internet|banking|cash@till|withdrawal|contactless|auth|authorization)\b/gi;

const MERCHANT_RULES: [RegExp, string, string][] = [
  [/\b(checkers|checkers hyper|checkers sixty60)\b/i, "Checkers", "Groceries"],
  [/\b(woolworths food|woolworths|woolies)\b/i, "Woolworths", "Groceries"],
  [/\b(pick n pay|picknpay|pnp)\b/i, "Pick n Pay", "Groceries"],
  [/\b(shoprite)\b/i, "Shoprite", "Groceries"],
  [/\b(spar)\b/i, "SPAR", "Groceries"],
  [/\b(boxer)\b/i, "Boxer", "Groceries"],
  [/\b(food lovers|foodlovers)\b/i, "Food Lover's Market", "Groceries"],
  [/\b(makro)\b/i, "Makro", "Groceries"],
  [/\b(kfc)\b/i, "KFC", "Dining"],
  [/\b(mcdonalds|mcdonald's)\b/i, "McDonald's", "Dining"],
  [/\b(nandos|nando's)\b/i, "Nando's", "Dining"],
  [/\b(steers)\b/i, "Steers", "Dining"],
  [/\b(debonairs)\b/i, "Debonairs Pizza", "Dining"],
  [/\b(uber eats)\b/i, "Uber Eats", "Dining"],
  [/\b(mr d)\b/i, "Mr D", "Dining"],
  [/\b(uber)\b/i, "Uber", "Transport"],
  [/\b(bolt)\b/i, "Bolt", "Transport"],
  [/\b(engen)\b/i, "Engen", "Transport"],
  [/\b(shell)\b/i, "Shell", "Transport"],
  [/\b(sasol)\b/i, "Sasol", "Transport"],
  [/\b(caltex|astron energy)\b/i, "Astron Energy", "Transport"],
  [/\b(gautrain)\b/i, "Gautrain", "Transport"],
  [/\b(vodacom)\b/i, "Vodacom", "Utilities"],
  [/\b(mtn)\b/i, "MTN", "Utilities"],
  [/\b(telkom)\b/i, "Telkom", "Utilities"],
  [/\b(cell c)\b/i, "Cell C", "Utilities"],
  [/\b(rain)\b/i, "Rain", "Utilities"],
  [/\b(afrihost)\b/i, "Afrihost", "Utilities"],
  [/\b(eskom)\b/i, "Eskom", "Utilities"],
  [/\b(city power)\b/i, "City Power", "Utilities"],
  [/\b(dis-chem|dischem)\b/i, "Dis-Chem", "Health"],
  [/\b(clicks)\b/i, "Clicks", "Health"],
  [/\b(takealot)\b/i, "Takealot", "Shopping"],
  [/\b(superbalist)\b/i, "Superbalist", "Shopping"],
  [/\b(netflix)\b/i, "Netflix", "Entertainment"],
  [/\b(spotify)\b/i, "Spotify", "Entertainment"],
  [/\b(showmax)\b/i, "Showmax", "Entertainment"],
  [/\b(dstv)\b/i, "DStv", "Entertainment"],
  [/\b(ster-kinekor|ster kinekor)\b/i, "Ster-Kinekor", "Entertainment"],
  [/\b(flysafair|fly safair)\b/i, "FlySafair", "Travel"],
  [/\b(airbnb)\b/i, "Airbnb", "Travel"],
  [/\b(booking\.com)\b/i, "Booking.com", "Travel"],
];

const merchantRule = (text: string) => MERCHANT_RULES.find(([re]) => re.test(text));

/** Resolve common South African and international payees before using a cleaned text fallback. */
export const guessMerchant = (text: string) => {
  const known = merchantRule(text);
  if (known) return known[1];
  const cleaned = String(text ?? "")
    .replace(/[*#]+/g, " ")
    .replace(/\b\d[\d\s/-]{3,}\b/g, " ")
    .replace(NOISE, " ")
    .replace(/\b\d{4,}\b/g, " ")
    .replace(/[|_*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter((w) => w.length > 1 && /[A-Za-z]/.test(w)).slice(0, 3);
  if (words.length === 0) return "Unknown";
  return words
    .map((w) => w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(" ")
    .slice(0, 60);
};

const buildRow = (dateText: string, description: string, signed: number, yearHint?: number): ParsedRow | null => {
  const on = parseDate(dateText, yearHint);
  if (!on || !signed) return null;
  const label = description.replace(/\s+/g, " ").trim().slice(0, 240) || "Statement entry";
  const kind = signed > 0 ? "income" : "expense";
  const merchant = guessMerchant(label);
  const rule = merchantRule(label);
  const known = merchantByName(merchant);
  const category = known?.default_category ||
    (rule && kind === "expense" ? rule[2] : guessCategory(label, kind));
  return {
    occurred_on: on,
    label,
    merchant,
    amount: Math.abs(signed),
    kind,
    category,
  };
};

/** Match existing merchants, create new ones, and use reviewed merchant defaults. */
export function enrichRows(rows: ParsedRow[]): ParsedRow[] {
  return rows.map((row) => {
    const merchant = row.merchant && row.merchant !== "Unknown" ? row.merchant : guessMerchant(row.label);
    const knownRule = merchantRule(row.label);
    const merchantId = merchant === "Unknown" ? null : ensureMerchant(merchant, row.kind, row.category);
    const known = merchantId ? merchantByName(merchant) : null;
    const category = known?.default_category ||
      (knownRule && row.kind === "expense" ? knownRule[2] : row.category || guessCategory(row.label, row.kind));
    return { ...row, merchant, category };
  });
};

/* ------------------------------------------------------------ CSV / matrix */

export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const head = clean.slice(0, 4000);
  const counts: [string, number][] = [
    [",", (head.match(/,/g) || []).length],
    [";", (head.match(/;/g) || []).length],
    ["\t", (head.match(/\t/g) || []).length],
    ["|", (head.match(/\|/g) || []).length],
  ];
  const delim = counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ",";

  const rows: string[][] = [];
  let cell = "";
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const findCol = (header: string[], res: RegExp[]) => {
  for (const re of res) {
    const i = header.findIndex((h) => re.test(h));
    if (i >= 0) return i;
  }
  return -1;
};

/** A table of cells — from a CSV or a spreadsheet — turned into transactions. */
export function rowsFromMatrix(matrix: string[][], hintYear?: number): { rows: ParsedRow[]; note: string } {
  if (matrix.length === 0) return { rows: [], note: "The file held no readable rows." };

  let headerAt = -1;
  for (let i = 0; i < Math.min(matrix.length, 20); i++) {
    const cells = matrix[i].map((c) => c.toLowerCase().trim());
    const hasDate = cells.some((c) => /date|datum/.test(c));
    const hasMoney = cells.some((c) => /amount|debit|credit|value|money in|money out|withdraw|deposit/.test(c));
    if (hasDate && hasMoney) {
      headerAt = i;
      break;
    }
  }

  const rows: ParsedRow[] = [];
  const yearHint = hintYear ?? new Date().getUTCFullYear();

  if (headerAt >= 0) {
    const header = matrix[headerAt].map((c) => c.toLowerCase().trim());
    const dateAt = findCol(header, [/transaction date|posting date|^date$/, /date|datum/]);
    const descAt = findCol(header, [/description|details|narrative|narration|memo|payee|particulars|reference|transaction/]);
    const amountAt = findCol(header, [/^amount$/, /amount|value/]);
    const debitAt = findCol(header, [/debit|money out|withdrawal|paid out|outflow/]);
    const creditAt = findCol(header, [/credit|money in|deposit|paid in|inflow/]);
    const typeAt = findCol(header, [/^type$/, /kind|dr\/cr|direction/]);

    /* When the amount column carries its own minus signs, trust them. */
    let signedColumn = false;
    if (amountAt >= 0) {
      for (let i = headerAt + 1; i < matrix.length; i++) {
        const v = parseMoney(matrix[i][amountAt] ?? "");
        if (v !== null && v < 0) {
          signedColumn = true;
          break;
        }
      }
    }

    for (let i = headerAt + 1; i < matrix.length; i++) {
      const cells = matrix[i];
      const dateText = (cells[dateAt] ?? "").trim();
      if (!parseDate(dateText, yearHint)) continue;
      const desc = (descAt >= 0 ? cells[descAt] : "") || cells.filter((c, j) => j !== dateAt && !parseMoney(c)).join(" ");

      let signed: number | null = null;
      if (amountAt >= 0 && amountAt !== debitAt) signed = parseMoney(cells[amountAt] ?? "");
      if (signed === null && debitAt >= 0) {
        const d = parseMoney(cells[debitAt] ?? "");
        if (d) signed = -Math.abs(d);
      }
      if (signed === null && creditAt >= 0) {
        const c = parseMoney(cells[creditAt] ?? "");
        if (c) signed = Math.abs(c);
      }
      if (signed === null || signed === 0) continue;

      const typeText = `${typeAt >= 0 ? cells[typeAt] ?? "" : ""}`;
      if (/credit|income|deposit|^cr$/i.test(typeText.trim())) signed = Math.abs(signed);
      else if (/debit|expense|withdraw|^dr$/i.test(typeText.trim())) signed = -Math.abs(signed);
      else if (amountAt >= 0 && signed > 0 && !signedColumn && creditAt < 0 && debitAt < 0 && !INCOME_WORDS.test(desc)) {
        /* An all-positive amount column on a statement is money out unless it says otherwise. */
        signed = /\bcr\b/i.test(cells[amountAt] ?? "") ? signed : -signed;
      }

      const row = buildRow(dateText, desc, signed, yearHint);
      if (row) rows.push(row);
    }
    return {
      rows,
      note: rows.length
        ? `Read ${rows.length} transactions from the “${matrix[headerAt].filter(Boolean).slice(0, 4).join(", ")}” columns.`
        : "Columns were found but no dated rows could be read below them.",
    };
  }

  /* No header: take the first date-like cell and the first money-like cell per line. */
  for (const cells of matrix) {
    const dateAt = cells.findIndex((c) => parseDate(c, yearHint));
    if (dateAt < 0) continue;
    const monies = cells.map((c, j) => ({ j, v: parseMoney(c) })).filter((x) => x.j !== dateAt && x.v !== null && x.v !== 0);
    if (monies.length === 0) continue;
    const pick = monies.length >= 2 ? monies[monies.length - 2] : monies[0];
    const desc = cells.filter((c, j) => j !== dateAt && j !== pick.j && !parseMoney(c)).join(" ");
    let signed = pick.v as number;
    if (signed > 0 && !INCOME_WORDS.test(desc)) signed = -signed;
    const row = buildRow(cells[dateAt], desc, signed, yearHint);
    if (row) rows.push(row);
  }
  return {
    rows,
    note: rows.length ? `Read ${rows.length} transactions without a header row.` : "No dated rows with an amount were found.",
  };
}

/* ------------------------------------------------------------------- xlsx */

const u16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

/** A spreadsheet is a zip: read its central directory and inflate what we need. */
function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (u32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return out;
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
    if (u32(bytes, p) !== 0x02014b50) break;
    const method = u16(bytes, p + 10);
    const compSize = u32(bytes, p + 20);
    const nameLen = u16(bytes, p + 28);
    const extraLen = u16(bytes, p + 30);
    const commentLen = u16(bytes, p + 32);
    const localAt = u32(bytes, p + 42);
    const name = Buffer.from(bytes.subarray(p + 46, p + 46 + nameLen)).toString("utf8");
    if (u32(bytes, localAt) === 0x04034b50) {
      const dataAt = localAt + 30 + u16(bytes, localAt + 26) + u16(bytes, localAt + 28);
      const raw = bytes.subarray(dataAt, dataAt + compSize);
      try {
        out.set(name, method === 0 ? raw : new Uint8Array(inflateRawSync(Buffer.from(raw))));
      } catch {
        /* a member we cannot read is simply skipped */
      }
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const unxml = (s: string) =>
  s.replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const colIndex = (ref: string) => {
  const letters = (ref.match(/^[A-Z]+/) || ["A"])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export function xlsxMatrix(bytes: Uint8Array): string[][] {
  const zip = readZip(bytes);
  if (zip.size === 0) return [];
  const sheetName = [...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) return [];
  const sheet = Buffer.from(zip.get(sheetName) as Uint8Array).toString("utf8");

  const shared: string[] = [];
  const sharedRaw = zip.get("xl/sharedStrings.xml");
  if (sharedRaw) {
    const xml = Buffer.from(sharedRaw).toString("utf8");
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) {
      shared.push(unxml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
    }
  }

  const matrix: string[][] = [];
  for (const rowXml of sheet.match(/<row[\s\S]*?(?:\/>|<\/row>)/g) || []) {
    const cells: string[] = [];
    for (const cellXml of rowXml.match(/<c[\s\S]*?(?:\/>|<\/c>)/g) || []) {
      const ref = (cellXml.match(/r="([A-Z]+\d+)"/) || [])[1];
      const type = (cellXml.match(/t="([^"]+)"/) || [])[1] || "n";
      let value = "";
      if (type === "inlineStr") {
        value = unxml((cellXml.match(/<t[^>]*>([\s\S]*?)<\/t>/) || ["", ""])[1].replace(/<[^>]+>/g, ""));
      } else {
        const v = (cellXml.match(/<v>([\s\S]*?)<\/v>/) || ["", ""])[1];
        value = type === "s" ? shared[Number(v)] ?? "" : unxml(v);
      }
      const at = ref ? colIndex(ref) : cells.length;
      while (cells.length < at) cells.push("");
      cells[at] = value;
    }
    if (cells.length) matrix.push(cells);
  }
  return matrix;
}

/* -------------------------------------------------------------------- pdf */

const unescapePdf = (s: string) =>
  s.replace(/\\([nrtbf()\\]|\d{1,3})/g, (_, g) => {
    if (g === "n") return "\n";
    if (g === "r") return "\r";
    if (g === "t") return "\t";
    if (g === "b" || g === "f") return " ";
    if (g === "(" || g === ")" || g === "\\") return g;
    return String.fromCharCode(parseInt(g, 8));
  });

/** Text operators out of one content stream, kept on the lines the page shows. */
function linesFromContent(content: string, out: string[]) {
  const token = /\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]{2,}>|-?\d+\.?\d*|\[|\]|[A-Za-z*'"]+/g;
  const stack: number[] = [];
  let line = "";
  let y = 0;
  const flush = () => {
    const text = line.replace(/\s+/g, " ").trim();
    if (text) out.push(text);
    line = "";
  };
  let m: RegExpExecArray | null;
  while ((m = token.exec(content))) {
    const t = m[0];
    if (t[0] === "(") {
      line += unescapePdf(t.slice(1, -1));
      continue;
    }
    if (t[0] === "<" && t[t.length - 1] === ">") {
      const hex = t.slice(1, -1).replace(/\s/g, "");
      let s = "";
      for (let i = 0; i + 1 < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      line += s;
      continue;
    }
    if (/^-?\d/.test(t)) {
      const n = Number(t);
      stack.push(n);
      if (stack.length > 8) stack.shift();
      continue;
    }
    if (t === "[" || t === "]") continue;

    if (t === "Td" || t === "TD") {
      const ty = stack[stack.length - 1] ?? 0;
      if (Math.abs(ty) > 0.9) flush();
      else line += " ";
      y += ty;
    } else if (t === "Tm" || t === "cm") {
      const ny = stack[stack.length - 1] ?? y;
      if (Math.abs(ny - y) > 0.9) flush();
      y = ny;
    } else if (t === "T*" || t === "'" || t === '"' || t === "ET") {
      flush();
    }
    stack.length = 0;
  }
  flush();
}

export function pdfLines(bytes: Uint8Array): string[] {
  const latin = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  let at = 0;
  let budget = 24 * 1024 * 1024;
  while (budget > 0) {
    const s = latin.indexOf("stream", at);
    if (s < 0) break;
    let start = s + 6;
    if (latin[start] === "\r") start++;
    if (latin[start] === "\n") start++;
    const end = latin.indexOf("endstream", start);
    if (end < 0) break;
    at = end + 9;
    const raw = bytes.subarray(start, end);
    if (raw.length === 0 || raw.length > 6 * 1024 * 1024) continue;
    let text = "";
    try {
      text = Buffer.from(inflateSync(Buffer.from(raw))).toString("latin1");
    } catch {
      text = Buffer.from(raw).toString("latin1");
    }
    budget -= text.length;
    if (!/\bT[Jj]\b/.test(text)) continue;
    linesFromContent(text, out);
  }
  return out;
}

const AMOUNT_IN_LINE = /-?\(?\s?[R$€£]?\s?\d{1,3}(?:[ ,.]\d{3})*[.,]\d{2}\)?\s?(?:-|cr|dr)?/gi;
const DATE_IN_LINE = /^\s*(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}\s*[-\s]\s*[A-Za-z]{3,9}\.?(?:\s*[-\s]?\s*\d{2,4})?|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s*\d{0,4})/;

/** Each printed statement line that carries a date and an amount. */
export function rowsFromLines(lines: string[], hintYear?: number): { rows: ParsedRow[]; note: string } {
  const yearHint = hintYear ?? (() => {
    for (const l of lines) {
      const m = l.match(/\b(20\d{2})\b/);
      if (m) return Number(m[1]);
    }
    return new Date().getUTCFullYear();
  })();

  const rows: ParsedRow[] = [];
  for (const line of lines) {
    const d = line.match(DATE_IN_LINE);
    if (!d) continue;
    const rest = line.slice(d[0].length);
    const monies = [...rest.matchAll(AMOUNT_IN_LINE)].map((x) => x[0]);
    if (monies.length === 0) continue;
    /* The last figure on a bank line is the running balance. */
    const pickText = monies.length >= 2 ? monies[monies.length - 2] : monies[0];
    const value = parseMoney(pickText);
    if (value === null || value === 0) continue;
    const desc = rest.replace(AMOUNT_IN_LINE, " ").replace(/\s+/g, " ").trim();
    let signed = value;
    if (value > 0) signed = /\bcr\b/i.test(pickText) || INCOME_WORDS.test(desc) ? value : -value;
    const row = buildRow(d[0], desc || line, signed, yearHint);
    if (row) rows.push(row);
  }
  return {
    rows,
    note: rows.length
      ? `Read ${rows.length} transactions from ${lines.length} lines of printed statement.`
      : "No dated lines with an amount were found in this PDF.",
  };
}

/* --------------------------------------------------------------- dispatch */

export const formatOf = (filename: string) => {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf") return "pdf";
  if (ext === "xlsx" || ext === "xlsm") return "xlsx";
  if (ext === "xls") return "xls";
  if (ext === "csv" || ext === "txt" || ext === "tsv") return "csv";
  return ext;
};

export function parseStatement(filename: string, bytes: Uint8Array, hintYear?: number): ParseResult {
  const format = formatOf(filename);
  try {
    if (format === "pdf") {
      const lines = pdfLines(bytes);
      if (lines.length === 0) {
        return { rows: [], format, note: "This PDF holds no extractable text — it looks like a scan or an image. Export the statement as CSV or Excel from your bank and import that." };
      }
      const r = rowsFromLines(lines, hintYear);
      return { rows: r.rows, format, note: r.note };
    }
    if (format === "xlsx") {
      const matrix = xlsxMatrix(bytes);
      if (matrix.length === 0) return { rows: [], format, note: "The workbook could not be opened. Save it again as .xlsx or export it as CSV." };
      const r = rowsFromMatrix(matrix, hintYear);
      return { rows: r.rows, format, note: r.note };
    }
    if (format === "xls") {
      return { rows: [], format, note: "The old .xls format cannot be read. Open it in Excel and save as .xlsx or CSV." };
    }
    const text = Buffer.from(bytes).toString("utf8");
    const r = rowsFromMatrix(parseDelimited(text), hintYear);
    return { rows: r.rows, format: "csv", note: r.note };
  } catch {
    return { rows: [], format, note: "The file could not be read. It may be password protected or damaged." };
  }
}

/* ------------------------------------------------------------- the ledger */

const JOB_SELECT = `SELECT i.*, a.name AS account_name, a.institution, a.kind AS account_kind,
    a.currency, COALESCE(c.symbol, 'R') AS symbol
  FROM imports i
  LEFT JOIN accounts a ON a.id = i.account_id
  LEFT JOIN currencies c ON c.code = a.currency`;

export const listImports = () =>
  db.query(`${JOB_SELECT} ORDER BY i.id DESC`).all() as ImportJob[];

export const importById = (id: number) =>
  db.query(`${JOB_SELECT} WHERE i.id = ?`).get(id) as ImportJob | null;

export const importRows = (id: number) =>
  db.query(`SELECT * FROM import_rows WHERE import_id = ? ORDER BY occurred_on, id`).all(id) as ImportRow[];

export const rowCounts = (id: number) =>
  db.query(`SELECT
      COUNT(*) AS total,
      COALESCE(SUM(state = 'ready'), 0) AS ready,
      COALESCE(SUM(state = 'duplicate'), 0) AS duplicate,
      COALESCE(SUM(state = 'skipped'), 0) AS skipped,
      COALESCE(SUM(state = 'posted'), 0) AS posted
    FROM import_rows WHERE import_id = ?`).get(id) as
    { total: number; ready: number; duplicate: number; skipped: number; posted: number };

const duplicateExists = (accountId: number | null, on: string, amount: number, kind: string) =>
  !!db.query(`SELECT 1 AS v FROM txns WHERE account_id IS ? AND occurred_on = ? AND amount = ? AND kind = ? LIMIT 1`)
    .get(accountId, on, amount, kind);

export function createImport(job: {
  filename: string; format: string; size: number; source: string; account_id: number | null;
  rows: ParsedRow[]; note: string;
}) {
  const status = job.rows.length === 0 ? "attention" : "detected";
  const res = db.query(`INSERT INTO imports (filename, format, size, source, account_id, status, note, created_at, created_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(job.filename, job.format, job.size, job.source, job.account_id, status, job.note,
      new Date().toISOString(), todayStr());
  const id = Number(res.lastInsertRowid);
  const insert = db.query(`INSERT INTO import_rows (import_id, occurred_on, label, merchant, amount, kind, category, state, merchant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const r of job.rows) {
    const state = duplicateExists(job.account_id, r.occurred_on, r.amount, r.kind) ? "duplicate" : "ready";
    const merchantId = r.merchant && r.merchant !== "Unknown" ? ensureMerchant(r.merchant, r.kind, r.category) : null;
    insert.run(id, r.occurred_on, r.label, r.merchant, r.amount, r.kind, r.category, state, merchantId);
  }
  return id;
}

export const rowById = (rowId: number) =>
  db.query(`SELECT * FROM import_rows WHERE id = ?`).get(rowId) as ImportRow | null;

/** A line dropped before posting; a posted line is reversed first. */
export const deleteRow = (rowId: number) => {
  const row = rowById(rowId);
  if (!row) return;
  if (row.state === "posted" && row.txn_id) deleteTxn(Number(row.txn_id));
  db.query(`DELETE FROM import_rows WHERE id = ?`).run(rowId);
  refreshStatus(row.import_id);
};

export const setRowState = (rowId: number, state: string) =>
  db.query(`UPDATE import_rows SET state = ? WHERE id = ? AND state <> 'posted'`).run(state, rowId);

export const flipRowKind = (rowId: number) => {
  const row = rowById(rowId);
  if (!row || row.state === "posted") return;
  const kind = row.kind === "income" ? "expense" : "income";
  const category = guessCategory(row.label, kind);
  db.query(`UPDATE import_rows SET kind = ?, category = ? WHERE id = ? AND state <> 'posted'`).run(kind, category, rowId);
  if (row.merchant_id) setMerchantDefault(row.merchant_id, kind, category);
};

export const setRowCategory = (rowId: number, category: string) => {
  const row = rowById(rowId);
  if (!row || row.state === "posted") return;
  db.query(`UPDATE import_rows SET category = ? WHERE id = ? AND state <> 'posted'`).run(category, rowId);
  if (row.merchant_id) setMerchantDefault(row.merchant_id, row.kind, category);
};

const refreshStatus = (id: number) => {
  const c = rowCounts(id);
  const status = c.total === 0 ? "attention" : c.posted === 0 ? "detected" : c.ready > 0 || c.duplicate > 0 ? "partial" : "completed";
  db.query(`UPDATE imports SET status = ? WHERE id = ?`).run(status, id);
  return status;
};

/** Every posted row lands in the statement's own account, in that account's currency. */
export function postImport(id: number) {
  const job = importById(id);
  if (!job) return { posted: 0, status: "attention" };
  const account = job.account_id ? accountById(job.account_id) : null;
  const currency = account?.currency || BASE_CODE;
  const rows = importRows(id).filter((r) => r.state === "ready");
  let posted = 0;
  for (const r of rows) {
    const merchantId = r.merchant && r.merchant !== "Unknown" ? ensureMerchant(r.merchant, r.kind, r.category) : null;
    const ok = addTxn({
      kind: r.kind === "income" ? "income" : "expense",
      label: r.merchant && r.merchant !== "Unknown" ? r.merchant : r.label,
      merchant: r.merchant,
      merchant_id: merchantId,
      description: r.label,
      amount: r.amount,
      occurred_on: r.occurred_on,
      category: r.category,
      account_id: job.account_id,
      status: r.kind === "income" ? "received" : "cleared",
      currency,
    });
    if (!ok) continue;
    const txnId = Number((db.query(`SELECT last_insert_rowid() AS v`).get() as { v: number }).v);
    db.query(`UPDATE import_rows SET state = 'posted', txn_id = ?, merchant_id = ? WHERE id = ?`).run(txnId, merchantId, r.id);
    posted++;
  }
  return { posted, status: refreshStatus(id) };
}

/** Takes the posted entries back out of the ledger, balances included. */
export function undoImport(id: number) {
  const rows = importRows(id).filter((r) => r.state === "posted" && r.txn_id);
  for (const r of rows) {
    deleteTxn(Number(r.txn_id));
    db.query(`UPDATE import_rows SET state = 'ready', txn_id = NULL WHERE id = ?`).run(r.id);
  }
  refreshStatus(id);
  return rows.length;
}

/** Deletes the import record. Entries already posted stay in the ledger. */
export const deleteImport = (id: number) => {
  db.query(`DELETE FROM import_rows WHERE import_id = ?`).run(id);
  db.query(`DELETE FROM imports WHERE id = ?`).run(id);
};

export const importStats = () => {
  const row = db.query(`SELECT COUNT(*) AS files,
      COALESCE(SUM(status = 'completed'), 0) AS completed,
      COALESCE(SUM(status IN ('detected', 'partial')), 0) AS waiting,
      COALESCE(SUM(status = 'attention'), 0) AS attention
    FROM imports`).get() as { files: number; completed: number; waiting: number; attention: number };
  const posted = (db.query(`SELECT COUNT(*) AS v FROM import_rows WHERE state = 'posted'`).get() as { v: number }).v;
  return { ...row, posted };
};

/* A worked example on the first open: read, not yet posted, so the whole
 * review-and-approve flow is visible without uploading anything. */
if ((db.query(`SELECT COUNT(*) AS v FROM imports`).get() as { v: number }).v === 0) {
  const first = db.query(`SELECT id FROM accounts ORDER BY id LIMIT 1`).get() as { id: number } | null;
  if (first) {
    const month = todayStr().slice(0, 7);
    const demo: [string, string, number, string][] = [
      ["03", "CHECKERS STONEHILL 457896*0431", -84215, "expense"],
      ["05", "SALARY NOVEMBER — ACB CREDIT", 3850000, "income"],
      ["07", "ENGEN GARAGE N1 FUEL", -74000, "expense"],
      ["11", "VODACOM CONTRACT DEBIT ORDER", -59900, "expense"],
      ["16", "PURCH NETFLIX .COM 400738", -19900, "expense"],
      ["19", "DIS-CHEM PHARMACY KEW", -41260, "expense"],
    ];
    createImport({
      filename: "Sample-Statement-Nov-2026.csv",
      format: "csv",
      size: 2 * 1024,
      source: "Template",
      account_id: first.id,
      note: "Demo statement shipped with PocketLedger. Review it, import it, or delete it — your own uploads behave exactly the same way.",
      rows: demo.map(([day, label, signed, kind]) => ({
        occurred_on: `${month}-${day}`,
        label,
        merchant: guessMerchant(label),
        amount: Math.abs(signed),
        kind,
        category: guessCategory(label, kind),
      })),
    });
  }
}

export const TEMPLATE_CSV = [
  "Date,Description,Amount,Type,Category",
  "2026-11-03,Checkers Stonehill,-842.15,Debit,Groceries",
  "2026-11-05,Salary November,38500.00,Credit,Salary",
  "2026-11-07,Engen Garage N1,-740.00,Debit,Transport",
  "2026-11-12,Vodacom contract,-599.00,Debit,Utilities",
  "",
].join("\n");
