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
export type RawRow = { row: number } & Partial<Record<ColKey, string>>;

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
  const ws = wb.worksheets.find((w) => w.name.toLowerCase() === "sends") ?? wb.worksheets[0];
  if (!ws) throw new Error("The file has no sheets.");
  const grid: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (r, n) => {
    const vals: string[] = [];
    for (let c = 1; c <= Math.max(ws.columnCount, COLUMNS.length); c++) vals.push(cellText(r.getCell(c).value));
    grid[n - 1] = vals;
  });
  const rows = Array.from(grid, (r) => r ?? []);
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

export type BookRef = { id: number; sku: string; title: string; language: string; pricePaise: number };
export type CheckedRow = { row: number; date: string; dham: string; dhamId: number | null; book: string; bookId: number | null; pricePaise: number; qty: number; place: string; note: string; errors: string[] };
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
    const d = D.get(norm(r.dham ?? ""));
    if (!r.dham) errors.push("Dham missing");
    else if (!d) errors.push(`No Dham named “${r.dham}”`);
    let b: BookRef | undefined;
    if (r.code) { b = byCode.get(r.code.toLowerCase()); if (!b) errors.push(`No book with code “${r.code}”`); }
    else if (r.title) { b = byName.get(`${norm(r.title)}|${norm(r.language ?? "")}`); if (!b) errors.push(`No book “${r.title}${r.language ? ` (${r.language})` : ""}” — use the Book Code`); }
    else errors.push("Book Code missing");
    const qty = Number((r.qty ?? "").replace(/,/g, ""));
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) errors.push("Copies must be a whole number above 0");
    return { row: r.row, date: date ?? (r.date ?? ""), dham: d?.name ?? (r.dham ?? ""), dhamId: d?.id ?? null, book: b ? `${b.title} (${b.language})` : (r.code || r.title || ""), bookId: b?.id ?? null,
      pricePaise: b?.pricePaise ?? 0, qty: Number.isFinite(qty) ? qty : 0, place: (r.place ?? "").slice(0, 120), note: (r.note ?? "").slice(0, 300), errors };
  });
  const groups = new Map<string, SendGroup>();
  for (const r of rows) {
    if (r.errors.length) continue;
    const key = `${r.date}|${r.dhamId}|${r.place.toLowerCase()}`;
    const g = groups.get(key) ?? { key, date: r.date, dhamId: r.dhamId!, dham: r.dham, place: r.place, note: "", lines: [], copies: 0, value: 0, rows: [] };
    const l = g.lines.find((x) => x.bookId === r.bookId);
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
