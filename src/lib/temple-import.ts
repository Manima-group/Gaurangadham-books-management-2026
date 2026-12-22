import "server-only";
import ExcelJS from "exceljs";

/**
 * Excel import of past Temple Store sends (user rule 2026-12-21: past sends can be typed AND imported).
 * One row = one book in one send. Rows with the same Date + Dham + Place become one send, which the
 * Dham's Sector Sevak then accepts as usual (and it matches their earlier entries).
 */
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 2000;

export const COLUMNS = [
  { key: "date", header: "Date", required: true, help: "The day the books left the Temple Store, e.g. 15-12-2026. Not in the future." },
  { key: "dham", header: "Dham", required: true, help: "The Dham's name exactly as in the app (see the Dhams sheet)." },
  { key: "code", header: "Book Code", required: false, help: "The book's code from the Books sheet, e.g. BG-EN. Or leave empty and fill Book Name + Language." },
  { key: "title", header: "Book Name", required: false, help: "Only when there is no Book Code: the book's name as in the app." },
  { key: "language", header: "Language", required: false, help: "Only when there is no Book Code: English, Telugu or Hindi." },
  { key: "qty", header: "Copies", required: true, help: "How many copies were given. Whole number." },
  { key: "place", header: "Place / occasion", required: false, help: "Optional, e.g. Gita Jayanti marathon. Rows with the same date, Dham and place make one send." },
  { key: "note", header: "Note", required: false, help: "Optional." },
] as const;
export type ColKey = (typeof COLUMNS)[number]["key"];
/** One row of the file. `sheet` is set for the Temple Store's own sheet format; `price` (₹) when the line names one, e.g. "@40/-". */
export type RawRow = { row: number; sheet?: string; price?: string; total?: string } & Partial<Record<ColKey, string>>;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const ALIASES: Record<string, ColKey> = {
  date: "date", senddate: "date", day: "date",
  dham: "dham", dhamname: "dham", to: "dham", todham: "dham",
  bookcode: "code", code: "code", sku: "code",
  bookname: "title", book: "title", title: "title", name: "title",
  language: "language", lang: "language",
  copies: "qty", qty: "qty", quantity: "qty", count: "qty",
  place: "place", placeoccasion: "place", occasion: "place",
  note: "note", notes: "note", remarks: "note",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Cell value → text. Dates become yyyy-mm-dd. */
function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return iso(v);
  if (typeof v === "object") {
    if ("result" in v && v.result != null) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    if ("text" in v) return String(v.text).trim();
    return "";
  }
  return String(v).trim();
}

/** "15-12-2026", "15/12/2026", "2026-12-15", Excel day numbers → yyyy-mm-dd, or null. */
export function parseDate(s: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number;
  let x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) [d, m, y] = [Number(x[1]), Number(x[2]), Number(x[3].length === 2 ? "20" + x[3] : x[3])];
  else if (/^\d{5}$/.test(t)) return iso(new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000));
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? iso(dt) : null;
}

export async function readSendFile(name: string, buf: Buffer): Promise<RawRow[]> {
  if (!/\.xlsx$/i.test(name)) throw new Error("Please upload an Excel file (.xlsx). Old .xls files: open in Excel and “Save As” .xlsx.");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new Error("This file could not be opened. Please save it as an Excel workbook (.xlsx) and try again.");
  }
  if (!wb.worksheets.length) throw new Error("The file has no sheets.");
  // The Temple Store's own sheet (title row with date + Dham, then DESCRIPTION / TOTAL BOOKS): every such sheet is one send.
  const store = wb.worksheets.map((w) => ({ w, rows: gridOf(w) })).filter((x) => storeHeader(x.rows) >= 0);
  if (store.length) {
    const out = store.flatMap((x) => readStoreSheet(x.w.name, x.rows));
    if (!out.length) throw new Error("The sheet has a DESCRIPTION and TOTAL BOOKS heading but no book rows below it.");
    if (out.length > MAX_ROWS) throw new Error(`Too many rows (${out.length}). Please import at most ${MAX_ROWS} rows at a time.`);
    return out;
  }
  const ws = wb.worksheets.find((w) => w.name.toLowerCase() === "sends") ?? wb.worksheets[0];
  const rows = gridOf(ws);
  const headerAt = rows.findIndex((r) => r.filter((c) => ALIASES[norm(c.replace(/\*/g, ""))]).length >= 2);
  if (headerAt < 0) throw new Error("No column headings found. Row 1 must have headings like Date, Dham, Book Code, Copies — download the sample file.");
  const map = new Map<number, ColKey>();
  rows[headerAt].forEach((c, i) => { const k = ALIASES[norm(c.replace(/\*/g, ""))]; if (k && ![...map.values()].includes(k)) map.set(i, k); });
  const have = new Set(map.values());
  const missing = COLUMNS.filter((c) => c.required && !have.has(c.key)).map((c) => c.header);
  if (missing.length) throw new Error(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the sample file to see the headings.`);
  if (!have.has("code") && !have.has("title")) throw new Error("Add a Book Code column (or Book Name + Language). Download the sample file to see the headings.");
  const out: RawRow[] = [];
  for (let i = headerAt + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r.some((c) => c && c.trim())) continue;
    const row: RawRow = { row: i + 1 };
    map.forEach((k, idx) => { row[k] = (r[idx] ?? "").trim(); });
    out.push(row);
  }
  if (!out.length) throw new Error("The file has headings but no rows.");
  if (out.length > MAX_ROWS) throw new Error(`Too many rows (${out.length}). Please import at most ${MAX_ROWS} rows at a time.`);
  return out;
}

function gridOf(ws: ExcelJS.Worksheet): string[][] {
  const grid: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (r, n) => {
    const vals: string[] = [];
    for (let c = 1; c <= Math.max(ws.columnCount, COLUMNS.length); c++) vals.push(cellText(r.getCell(c).value));
    grid[n - 1] = vals;
  });
  return Array.from(grid, (r) => r ?? []);
}

/* ---------- The Temple Store's own sheet ----------
 * GEETA MARTHON 17.12.26 / MOULALI FINAL DR.REKHA MTJI          ← title: date + Dham + occasion
 * SL.NO. | DESCRIPTION | CARTOONS | TOTAL BOOKS | REMARKS       ← headings
 * 1      | BG ( E)     | 2        | 40          |
 * …      | TOTAL       |          | 651         |               ← stops here (checked against the rows)
 */
const isDesc = (c: string) => /^(description|book|books|bookname|particulars|item|items|title)$/.test(norm(c));
const isQty = (c: string) => /^(totalbooks|total|books|copies|qty|quantity|nos|totalqty|totalcopies)$/.test(norm(c));
function storeHeader(rows: string[][]) {
  return rows.findIndex((r) => r.some((c) => norm(c) === "description") && r.some((c) => isQty(c) && norm(c) !== "books") && !r.some((c) => norm(c) === "dham"));
}
/** First date in a title like "GEETA MARTHON 17.12.26 / MOULALI" → { date text, rest of the title }. */
export function titleDate(t: string): { date: string; rest: string } {
  const m = t.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
  if (!m) return { date: "", rest: t.trim() };
  return { date: m[0], rest: (t.slice(0, m.index) + " " + t.slice(m.index! + m[0].length)).replace(/\s*\/\s*/g, " / ").replace(/\s+/g, " ").replace(/^[\s/·-]+|[\s/·-]+$/g, "").trim() };
}
function readStoreSheet(sheet: string, rows: string[][]): RawRow[] {
  const h = storeHeader(rows);
  const head = rows[h];
  const dc = head.findIndex(isDesc), qc = head.findIndex((c) => isQty(c) && norm(c) !== "books"), rc = head.findIndex((c) => /^(remarks?|note|notes)$/.test(norm(c)));
  const title = rows.slice(0, h).map((r) => [...new Set(r.filter(Boolean))].join(" ")).filter(Boolean).join(" / ") || sheet; // merged cells repeat their text: once only
  const { date, rest } = titleDate(title);
  const fromSheet = titleDate(sheet);
  const out: RawRow[] = [];
  let stated: number | null = null;
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i];
    const desc = (r[dc] ?? "").trim();
    const qty = (r[qc] ?? "").trim();
    if (/^(grand\s*)?total\b/i.test(desc)) { stated = Number(qty.replace(/,/g, "")) || null; break; }
    if (!desc && !qty) continue;
    if (!desc && qty) continue; // a stray number without a book
    if (qty === "" || Number(qty.replace(/,/g, "")) === 0) continue; // book listed with no copies
    // A price written in the name ("SMALL BOOKS @40/-") is NOT used: the app's list price is (user 2026-12-22, settled later).
    out.push({ row: i + 1, sheet, date: date || fromSheet.date, dham: rest, title: desc, qty, place: rest, note: rc >= 0 ? (r[rc] ?? "").trim() : "" });
  }
  if (stated != null && out.length) out[0].total = String(stated); // shown next to the added-up copies in the preview
  return out;
}

/* ---------- Matching free-typed names to the app ---------- */
const LANG: Record<string, string> = { e: "english", eng: "english", english: "english", en: "english", "€": "english",
  t: "telugu", tel: "telugu", telugu: "telugu", te: "telugu", h: "hindi", hin: "hindi", hindi: "hindi", hi: "hindi" };
const STOP = new Set(["as", "it", "is", "of", "the", "book", "books", "and", "set", "srila", "prabhupada", "a", "srimad", "shrimad", "sri", "wall"]);
/** One word, spelled the way the app spells it ("bhgavat" → "bhagavad", "geeta" → "gita", "ramayan" → "ramayana"). */
function canon(w: string) {
  let x = w.toLowerCase().replace(/[^a-z]/g, "");
  if (!x) return "";
  if (/^(baasic|basics?)$/.test(x)) x = "basic";
  else if (/^(geeta|geetha|githa|githa|gita)$/.test(x)) x = "gita";
  else if (/^bh?a?g[a-z]{0,3}v[a-z]{0,2}[dt]$/.test(x) || x === "bhagwad" || x === "bhagwat") x = "bhagavad";
  else if (/^bh?a?g[a-z]{0,3}v[a-z]{0,3}t(h)?(a)?m$/.test(x)) x = "bhagavatam";
  else if (/^(sb|srimad|shrimad)$/.test(x)) x = x === "sb" ? "bhagavatam" : "srimad";
  else if (/^(krsna|krishn|krishna|krushna)$/.test(x)) x = "krishna";
  else if (/^calend[ae]rs?$/.test(x)) x = "calendar";
  else if (/^cant(o|os)$/.test(x)) x = "canto";
  return x.length > 4 ? x.replace(/(a|am|ah)$/, (m) => (m === "am" && x.endsWith("tam") ? m : "")) : x;
}
function words(s: string) {
  const t = s.replace(/\s*@\s*₹?\s*\d+(\.\d+)?\s*\/?-?/g, " ").split(/[\s()/,.:\-]+/);
  const out: string[] = [];
  for (const w of t) {
    const c = canon(w);
    if (!c) continue;
    if (c === "bg") { out.push("bhagavad", "gita"); continue; }
    if (!STOP.has(c)) out.push(c);
  }
  return out;
}
/** "RAMAYAN (T)" → { title "RAMAYAN", language "telugu" }. Language from brackets or the last word. */
export function splitLanguage(desc: string): { title: string; language: string | null } {
  const d = desc.replace(/\s*@\s*₹?\s*\d+(\.\d+)?\s*\/?-?/g, " ").trim();
  const br = [...d.matchAll(/\(([^)]*)\)/g)];
  for (const m of br.reverse()) {
    const k = m[1].trim().toLowerCase().replace(/[^a-z€]/g, "");
    if (LANG[k]) return { title: (d.slice(0, m.index) + d.slice(m.index! + m[0].length)).trim(), language: LANG[k] };
  }
  const last = d.split(/[\s-]+/).pop()?.toLowerCase().replace(/[^a-z€]/g, "") ?? "";
  if (LANG[last] && (last.length > 1 || last === "€") && d.split(/\s+/).length > 1) return { title: d.slice(0, d.toLowerCase().lastIndexOf(last)).replace(/[-\s]+$/, ""), language: LANG[last] };
  return { title: d, language: null };
}
/** The app book a free-typed name means, or null when no single book clearly fits. */
export function guessBook<B extends { title: string; language: string }>(desc: string, books: B[]): B | null {
  const { title, language } = splitLanguage(desc);
  const w = new Set(words(title));
  if (!w.size) return null;
  const fits = (b: B) => !language || norm(b.language).includes(language) || /\/|n\/?a|all/i.test(b.language) && !/^(english|telugu|hindi)$/i.test(b.language);
  let best: B[] = [], top = 0;
  for (const b of books) {
    if (!fits(b)) continue;
    const t = new Set(words(b.title.split(" / ")[0]));
    if (!t.size) continue;
    const both = [...w].filter((x) => t.has(x)).length;
    const score = both / new Set([...w, ...t]).size;
    if (score > top + 1e-9) { top = score; best = [b]; } else if (Math.abs(score - top) < 1e-9) best.push(b);
  }
  return top >= 0.6 && best.length === 1 ? best[0] : null;
}
/** The Dham named inside a title like "GEETA MARTHON / MOULALI FINAL DR.REKHA MTJI", or null. */
export function guessDham<D extends { name: string }>(text: string, dhams: D[]): D | null {
  const t = new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const flat = norm(text);
  let best: D[] = [], top = 0;
  for (const d of dhams) {
    if (norm(d.name) && flat === norm(d.name)) return d;
    const parts = d.name.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x && x !== "dham" && x.length > 2);
    if (!parts.length) continue;
    const hit = parts.filter((p) => t.has(p)).length;
    const score = hit / parts.length;
    if (hit && score > top) { top = score; best = [d]; } else if (hit && score === top) best.push(d);
  }
  return top >= 0.5 && best.length === 1 ? best[0] : null;
}

export type BookRef = { id: number; sku: string; title: string; language: string; pricePaise: number };
export type CheckedRow = { row: number; sheet?: string; total?: number; from: string; date: string; dham: string; dhamId: number | null; book: string; bookId: number | null; pricePaise: number; qty: number; place: string; note: string; errors: string[] };
export type SendGroup = { key: string; date: string; dhamId: number; dham: string; place: string; note: string; lines: { bookId: number; qty: number; pricePaise: number }[]; copies: number; value: number; rows: number[] };

/** Check every row against the app's Dhams and books. Same book twice in one send = added together. */
export function checkSendRows(raw: RawRow[], dhams: { id: number; name: string }[], books: BookRef[], today: string) {
  const D = new Map(dhams.map((d) => [norm(d.name), d]));
  const byCode = new Map(books.filter((b) => b.sku).map((b) => [b.sku.toLowerCase(), b]));
  const byName = new Map(books.map((b) => [`${norm(b.title)}|${norm(b.language)}`, b]));
  const rows: CheckedRow[] = raw.map((r) => {
    const errors: string[] = [];
    const date = parseDate(r.date ?? "");
    if (!date) errors.push("Date not understood (use 15-12-2026)");
    else if (date > today) errors.push("Date is in the future");
    const d = D.get(norm(r.dham ?? "")) ?? (r.sheet ? guessDham(r.dham ?? "", dhams) ?? undefined : undefined);
    if (!r.dham) errors.push("Dham missing");
    else if (!d) errors.push(r.sheet ? "Choose the Dham (not found in the title)" : `No Dham named “${r.dham}”`);
    let b: BookRef | undefined;
    if (r.code) { b = byCode.get(r.code.toLowerCase()); if (!b) errors.push(`No book with code “${r.code}”`); }
    else if (r.title) {
      b = byName.get(`${norm(r.title)}|${norm(r.language ?? "")}`) ?? guessBook(r.language ? `${r.title} (${r.language})` : r.title, books) ?? undefined;
      if (!b) errors.push(r.sheet ? `Choose the book for “${r.title}”` : `No book “${r.title}${r.language ? ` (${r.language})` : ""}” — use the Book Code`);
    }
    else errors.push("Book Code missing");
    const qty = Number((r.qty ?? "").replace(/,/g, ""));
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) errors.push("Copies must be a whole number above 0");
    const own = r.price ? Math.round(Number(r.price) * 100) : NaN;
    if (r.price && !(own > 0 && own <= 10_000_000)) errors.push("Price not understood");
    return { row: r.row, sheet: r.sheet, total: r.total ? Number(r.total) || undefined : undefined, from: r.title || r.code || "", date: date ?? (r.date ?? ""), dham: d?.name ?? (r.dham ?? ""), dhamId: d?.id ?? null, book: b ? `${b.title} (${b.language})` : (r.code || r.title || ""), bookId: b?.id ?? null,
      pricePaise: own > 0 ? own : b?.pricePaise ?? 0, qty: Number.isFinite(qty) ? qty : 0, place: (r.place ?? "").slice(0, 120), note: (r.note ?? "").slice(0, 300), errors };
  });
  const groups = new Map<string, SendGroup>();
  for (const r of rows) {
    if (r.errors.length) continue;
    const key = `${r.date}|${r.dhamId}|${r.place.toLowerCase()}`;
    const g = groups.get(key) ?? { key, date: r.date, dhamId: r.dhamId!, dham: r.dham, place: r.place, note: "", lines: [], copies: 0, value: 0, rows: [] };
    const l = g.lines.find((x) => x.bookId === r.bookId && x.pricePaise === r.pricePaise);
    if (l) l.qty += r.qty; else g.lines.push({ bookId: r.bookId!, qty: r.qty, pricePaise: r.pricePaise });
    if (r.note && !g.note.includes(r.note)) g.note = (g.note ? `${g.note}; ` : "") + r.note;
    g.copies += r.qty; g.value += r.qty * r.pricePaise; g.rows.push(r.row);
    groups.set(key, g);
  }
  return { rows, groups: [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || a.dham.localeCompare(b.dham)) };
}

/** A stable key for one send of the file, so importing the same file twice adds nothing twice. */
export function groupKey(g: SendGroup) {
  const s = `${g.key}|${[...g.lines].sort((a, b) => a.bookId - b.bookId).map((l) => `${l.bookId}x${l.qty}`).join(",")}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `xl:${g.date}:${g.dhamId}:${h.toString(36)}:${s.length}`;
}

/** The sample file: Sends sheet (with two example rows), Books and Dhams sheets to copy codes and names from. */
export async function sendsWorkbook(books: BookRef[], dhams: { name: string }[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Gaurangadham Grantha Seva";
  const ws = wb.addWorksheet("Sends", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.key, width: c.key === "title" ? 40 : c.key === "place" || c.key === "note" ? 30 : 16 }));
  ws.getRow(1).eachCell((cell, n) => {
    const col = COLUMNS[n - 1];
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col.required ? "FFD95512" : "FF1D3772" } };
    cell.note = `${col.required ? "Required. " : "Optional. "}${col.help}`;
  });
  const b = books[0];
  if (b && dhams[0]) {
    ws.addRow({ date: "01-12-2026", dham: dhams[0].name, code: b.sku, qty: 10, place: "Example — delete this row" });
    if (books[1]) ws.addRow({ date: "01-12-2026", dham: dhams[0].name, code: books[1].sku, qty: 5, place: "Example — delete this row" });
  }
  const bs = wb.addWorksheet("Books");
  bs.columns = [{ header: "Book Code", key: "sku", width: 16 }, { header: "Book Name", key: "title", width: 48 }, { header: "Language", key: "language", width: 14 }, { header: "Price (₹)", key: "price", width: 12 }];
  bs.getRow(1).font = { bold: true };
  for (const x of books) bs.addRow({ sku: x.sku, title: x.title, language: x.language, price: x.pricePaise / 100 });
  const ds = wb.addWorksheet("Dhams");
  ds.columns = [{ header: "Dham", key: "name", width: 36 }];
  ds.getRow(1).font = { bold: true };
  for (const d of dhams) ds.addRow({ name: d.name });
  const help = wb.addWorksheet("How to fill");
  help.columns = [{ header: "Column", key: "c", width: 22 }, { header: "Required?", key: "r", width: 12 }, { header: "What to type", key: "h", width: 90 }];
  help.getRow(1).font = { bold: true };
  COLUMNS.forEach((c) => help.addRow({ c: c.header, r: c.required ? "Yes" : "No", h: c.help }));
  help.addRow({});
  for (const line of [
    "One row per book per send. Rows with the same Date, Dham and Place become one send.",
    "Prices are taken from the app's book list (marathon prices).",
    "Each send waits for the Dham's Sector Sevak to accept it. Books they typed in earlier are matched, not added twice.",
    "Importing the same file again adds nothing twice.",
    "After uploading you see a preview; nothing is saved until you press Confirm import.",
  ]) help.addRow({ c: "•", h: line });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
