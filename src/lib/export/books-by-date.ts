import "server-only";
import path from "node:path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { APP_NAME } from "@/lib/brand";
import type { AppUser } from "@/lib/session";
import { fmtDate, inr, num, todayIST } from "@/lib/format";
import { ACCOUNT_ROWS, accountRows, booksByDate, byDateDham, SHOW, WHAT_LABEL, type Account, type ByDate, type ByDateSP, type Entry, type Show } from "@/lib/books-by-date";

const ORANGE = "FFD95512", NAVY = "FF0F1D3A", GREY = "FF5D6985";
const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const COUNT = '#,##,##0;-#,##,##0;""', COUNT0 = "#,##,##0";

/** Column letters: 1 → A, 27 → AA. */
function letter(n: number) {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const sum = (list: Entry[], f: (e: Entry) => number) => list.reduce((a, e) => a + f(e), 0);
const ENT = "All entries", ACC = "Account data";
const SHOW_LABEL = (k: Show) => (SHOW[k].money ? `${SHOW[k].label} (₹)` : SHOW[k].label);

/**
 * Excel: the grid is made of formulas over the "All entries" sheet, so the yellow boxes (Show / Book / Devotee)
 * work inside Excel. The right answers are also saved with each formula, so phones that only preview the file show them.
 */
export async function byDateXlsx(g: ByDate): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  const counted = g.entries.filter((e) => e.what !== "undone");
  const last = Math.max(g.entries.length + 1, 2);
  const R = (c: string) => `'${ENT}'!$${c}$2:$${c}$${last}`;
  const dates = [...new Set(counted.map((e) => e.date))];
  const whole = !g.entries.some((e) => e.paise % 100);
  const MONEY = whole ? COUNT0 : "#,##,##0.00";
  const valueOf = (e: Entry, k: Show) => (k === "value" ? (e.what === "sold" ? e.paise / 100 : 0) : k === "money" ? (e.what === "money" ? e.paise / 100 : 0) : e.what === k ? e.qty : 0);
  const accDevs = g.devCols, accRows: { dev: string; book: string; a: Account }[] = [];
  for (const d of accDevs) {
    for (const b of g.bookCols) accRows.push({ dev: d.label, book: b.label, a: g.account(d.id, b.id) });
    accRows.push({ dev: d.label, book: "-", a: g.account(d.id) });
  }
  const accLast = Math.max(accRows.length + 1, 2);
  const AR = (c: string) => `'${ACC}'!$${c}$2:$${c}$${accLast}`;
  const accCol = (k: keyof Account) => letter(3 + ACCOUNT_ROWS.findIndex((r) => r.key === k));

  type SheetSpec = {
    name: string; title: string; heads: { id: string; label: string }[]; show: Show; shows: Show[];
    second: { label: string; value: string; list: string };
    match: (e: Entry, col: string) => boolean; cond: (headCell: string) => string;
    account: (col: string | null, key: keyof Account) => number; accountFormula: (headCell: string, key: keyof Account) => string | null;
    perBook: boolean; accountTitle: string; colWidth: number;
  };
  const listCol: Record<string, string> = {};

  const sheet = (s: SheetSpec) => {
    const ws = wb.addWorksheet(s.name, {
      views: [{ state: "frozen", xSplit: 1, ySplit: 7 }],
      pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const n = s.heads.length, tot = n + 2, H = 7, r0 = 8, r1 = r0 + Math.max(dates.length, 1) - 1;
    ws.getColumn(1).width = 21;
    for (let i = 2; i <= Math.max(tot, 4); i++) ws.getColumn(i).width = s.colWidth;
    ws.getCell("A1").value = s.title;
    ws.getCell("A1").font = { bold: true, size: 15, color: { argb: NAVY } };
    ws.getCell("A2").value = `${g.dhamName} · ${g.rangeLabel} · Made on ${fmtDate(todayIST())}`;
    ws.getCell("A2").font = { size: 10, color: { argb: GREY } };
    ws.getCell("A3").value = "Tap a yellow box to change what you see. Tap the arrow beside Date to pick dates.";
    ws.getCell("A3").font = { italic: true, size: 10, color: { argb: GREY } };
    const box = (r: number, label: string, value: string, list: string) => {
      ws.getCell(r, 1).value = label;
      ws.getCell(r, 1).font = { bold: true };
      ws.mergeCells(r, 2, r, 4);
      const c = ws.getCell(r, 2);
      c.value = value;
      c.fill = fill("FFFFF2A8");
      c.font = { bold: true };
      const e = { style: "thin" as const };
      c.border = { top: e, bottom: e, left: e, right: e };
      c.dataValidation = { type: "list", allowBlank: false, formulae: [list], showErrorMessage: true, errorTitle: "Pick from the list", error: "Please choose one of the names in the list." };
    };
    box(4, "Show", SHOW_LABEL(s.show), listCol[s.shows.length === 5 ? "show" : "show4"]);
    box(5, s.second.label, s.second.value, s.second.list);

    const head = ws.getRow(H);
    ["Date", ...s.heads.map((h) => h.label), "Total"].forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h;
      c.fill = fill(ORANGE);
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.alignment = { wrapText: true, vertical: "middle", horizontal: i ? "center" : "left" };
    });
    head.height = s.heads.some((h) => h.label.length > s.colWidth * 2) ? 62 : 34;
    const nf = whole ? COUNT : '#,##,##0.##;-#,##,##0.##;""';
    const hair = { style: "hair" as const, color: { argb: "FFD9CFC4" } };
    dates.forEach((d, ri) => {
      const r = r0 + ri, day = counted.filter((e) => e.date === d);
      const dc = ws.getCell(r, 1);
      dc.value = new Date(d + "T00:00:00Z");
      dc.numFmt = "dd mmm yyyy";
      dc.alignment = { horizontal: "left" };
      let line = 0;
      s.heads.forEach((h, i) => {
        const v = sum(day.filter((e) => s.match(e, h.id)), (e) => valueOf(e, s.show));
        line += v;
        const cond = `${R("A")},$A${r},${s.cond(`${letter(i + 2)}$${H}`)}`;
        ws.getCell(r, i + 2).value = {
          formula: `IF($B$4="${SHOW_LABEL("value")}",SUMIFS(${R("F")},${R("C")},"${WHAT_LABEL.sold}",${cond}),IF($B$4="${SHOW_LABEL("money")}",SUMIFS(${R("F")},${R("C")},"${WHAT_LABEL.money}",${cond}),SUMIFS(${R("E")},${R("C")},$B$4,${cond})))`,
          result: v,
        };
      });
      ws.getCell(r, tot).value = { formula: `SUM(B${r}:${letter(tot - 1)}${r})`, result: line };
      for (let i = 1; i <= tot; i++) {
        const c = ws.getCell(r, i);
        if (i > 1) (c.numFmt = nf), (c.alignment = { horizontal: "center" });
        if (i === tot) c.font = { bold: true };
        if (ri % 2) c.fill = fill("FFFFF6ED");
        c.border = { bottom: hair, right: hair };
      }
    });
    if (!dates.length) ws.getCell(r0, 1).value = "No entries";
    else ws.autoFilter = { from: { row: H, column: 1 }, to: { row: r1, column: 1 } };
    // SUBTOTAL(109) adds only the dates left visible by the date filter.
    ws.getCell(r1 + 1, 1).value = "Total (dates shown)";
    for (let i = 1; i <= tot; i++) {
      const c = ws.getCell(r1 + 1, i);
      if (i > 1) {
        const list = i === tot ? counted.filter((e) => s.heads.some((h) => s.match(e, h.id))) : counted.filter((e) => s.match(e, s.heads[i - 2].id));
        c.value = { formula: `SUBTOTAL(109,${letter(i)}${r0}:${letter(i)}${r1})`, result: sum(list, (e) => valueOf(e, s.show)) };
        c.numFmt = whole ? COUNT0 : "#,##,##0.##";
        c.alignment = { horizontal: "center" };
      }
      c.font = { bold: true };
      c.fill = fill("FFFFEAD5");
    }
    const b = r1 + 3;
    ws.getCell(b, 1).value = s.accountTitle;
    ws.getCell(b, 1).font = { bold: true, size: 12, color: { argb: NAVY } };
    accountRows(g.account(null)).forEach((row, ri) => {
      const r = b + 1 + ri;
      ws.getCell(r, 1).value = row.money ? `${row.label} (₹)` : row.label;
      for (let i = 1; i <= tot; i++) {
        const c = ws.getCell(r, i), id = i === tot ? null : s.heads[i - 2]?.id;
        c.font = { bold: !!row.strong || i === 1 };
        if (row.strong) c.fill = fill("FFFFEAD5");
        if (i === 1 || (s.perBook && !row.perBook && i !== tot)) continue;
        const raw = s.account(id ?? null, row.key), result = row.money ? raw / 100 : raw;
        const f = i === tot && !s.perBook ? `SUM(B${r}:${letter(tot - 1)}${r})` : s.accountFormula(i === tot ? '"-"' : `${letter(i)}$${H}`, row.key);
        c.value = f ? { formula: f, result } : result;
        c.numFmt = row.money ? MONEY : COUNT0;
        c.alignment = { horizontal: "center" };
      }
    });
  };

  // Lists behind the yellow boxes. The sheet is created last (hidden), but its addresses are fixed here.
  const lists: Record<string, string[]> = {
    show: (Object.keys(SHOW) as Show[]).map(SHOW_LABEL),
    show4: (Object.keys(SHOW) as Show[]).filter((k) => k !== "money").map(SHOW_LABEL),
    book: ["All books", ...g.bookCols.map((b) => b.label)],
    dev: g.devCols.length ? g.devCols.map((d) => d.label) : ["-"],
  };
  Object.entries(lists).forEach(([k, v], i) => (listCol[k] = `Lists!$${letter(i + 1)}$1:$${letter(i + 1)}$${v.length}`));

  const four: Show[] = ["taken", "sold", "returned", "value"];
  if (!g.devId || g.show === "money") // money is not kept book by book, so for one devotee it is shown here
    sheet({
      name: "All devotees", title: "Books by date and devotee", heads: g.devCols, show: g.show, shows: Object.keys(SHOW) as Show[],
      second: { label: "Book", value: g.bookId ? g.bookLabel.get(String(g.bookId))! : "All books", list: listCol.book },
      match: (e, col) => e.devId === col && (!g.bookId || e.bookId === g.bookId),
      cond: (h) => `${R("B")},${h},${R("D")},IF($B$5="All books","*",$B$5)`,
      account: (col, key) => g.account(col)[key], accountFormula: () => null,
      perBook: false, accountTitle: "Each devotee's account till today (all books, all dates)", colWidth: 13,
    });
  const one = g.devCols.find((d) => d.id === g.devId) ?? g.devCols[0];
  if (one)
    sheet({
      name: "One devotee", title: "One devotee: books by date", heads: g.bookCols, show: g.show === "money" ? "taken" : g.show, shows: four,
      second: { label: "Devotee", value: one.label, list: listCol.dev },
      match: (e, col) => e.devId === one.id && String(e.bookId) === col,
      cond: (h) => `${R("D")},${h},${R("B")},$B$5`,
      account: (col, key) => g.account(one.id, col ?? undefined)[key],
      accountFormula: (h, key) => `SUMIFS(${AR(accCol(key))},${AR("A")},$B$5,${AR("B")},${h})`,
      perBook: true, accountTitle: "This devotee's account till today (all dates)", colWidth: 17,
    });

  const es = wb.addWorksheet(ENT, { views: [{ state: "frozen", ySplit: 1 }] });
  es.columns = ([["Date", 14], ["Devotee", 24], ["What happened", 26], ["Book", 42], ["Copies", 10], ["Amount (₹)", 14]] as const).map(([header, width]) => ({ header, width }));
  es.getRow(1).eachCell((c) => ((c.fill = fill(ORANGE)), (c.font = { bold: true, color: { argb: "FFFFFFFF" } })));
  for (const e of g.entries) {
    const r = es.addRow([new Date(e.date + "T00:00:00Z"), g.devLabel.get(e.devId), WHAT_LABEL[e.what], e.bookId ? g.bookLabel.get(String(e.bookId)) : "-", e.what === "money" ? null : e.qty, e.paise ? e.paise / 100 : null]);
    r.getCell(1).numFmt = "dd mmm yyyy";
    r.getCell(1).alignment = { horizontal: "left" };
    r.getCell(6).numFmt = MONEY;
    if (e.what === "undone") r.eachCell((c) => (c.font = { italic: true, color: { argb: "FF9A9A9A" } }));
  }
  if (g.entries.length) es.autoFilter = `A1:F${g.entries.length + 1}`;

  const as = wb.addWorksheet(ACC, { state: "hidden" });
  as.addRow(["Devotee", "Book", ...ACCOUNT_ROWS.map((r) => r.label)]);
  for (const x of accRows) as.addRow([x.dev, x.book, ...ACCOUNT_ROWS.map((r) => (r.perBook || x.book === "-" ? (r.money ? x.a[r.key] / 100 : x.a[r.key]) : 0))]);
  const ls = wb.addWorksheet("Lists", { state: "hidden" });
  Object.values(lists).forEach((v, i) => v.forEach((x, j) => (ls.getCell(j + 1, i + 1).value = x)));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const FONT = path.join(process.cwd(), "assets", "fonts", "NotoSans-Regular.ttf");
const FONT_BOLD = path.join(process.cwd(), "assets", "fonts", "NotoSans-Bold.ttf");
/** The PDF font has no Telugu / Hindi letters: "Krishna / కృష్ణ (Telugu)" is printed as "Krishna (Telugu)". */
export const pdfText = (s: string) => {
  const t = s.replace(/[\u0900-\u0DFF\u200B-\u200D]+/g, "").replace(/\s*\/\s*(?=\(|$)/g, " ").replace(/\s+/g, " ").trim();
  return /[A-Za-z0-9]/.test(t.replace(/\([^)]*\)/g, "")) ? t : s;
};

const PER_PAGE = 10;
/** PDF: the same grid, with at most ten columns on a page; the dates are repeated on every page. */
export async function byDatePdf(g: ByDate): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, bufferPages: true, font: FONT, info: { Title: "Books by date", Author: APP_NAME } });
  doc.registerFont("R", FONT);
  doc.registerFont("B", FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const W = 770, L = 36, W0 = 108, BOTTOM = 556;
  const money = SHOW[g.show].money;
  const val = (v: number, m: boolean) => (m ? inr(v) : num(v));
  const who = g.devId ? pdfText(g.devLabel.get(g.devId)!) : null;
  const title = who ? `${who}: ${SHOW[g.show].label.toLowerCase()}, by date` : `${SHOW[g.show].label}, by date and devotee`;
  const bookText = g.bookId ? pdfText(g.bookLabel.get(String(g.bookId))!) : g.show === "money" ? null : "All books";
  const parts = Math.max(1, Math.ceil(g.cols.length / PER_PAGE)), per = Math.max(1, Math.ceil(g.cols.length / parts));
  const total = g.account(g.devId);
  let y = 0, first = true;

  for (let p = 0; p < parts; p++) {
    const cols = g.cols.slice(p * per, (p + 1) * per), lastPart = p === parts - 1;
    const heads = [...cols.map((c) => pdfText(c.label)), ...(lastPart ? ["Total"] : [])];
    const cw = Math.min((W - W0) / (per + 1), 150), tw = W0 + cw * heads.length;
    const row = (label: string, vals: string[], o: { min?: number; bg?: string; bold?: boolean; white?: boolean } = {}) => {
      doc.font(o.bold ? "B" : "R").fontSize(8.5);
      const h = Math.max(o.min ?? 16, ...vals.map((v) => doc.heightOfString(v || " ", { width: cw - 6 }) + 5));
      if (o.bg) doc.rect(L, y, tw, h).fill(o.bg);
      doc.fillColor(o.white ? "#ffffff" : "#1b2b4f");
      doc.text(label, L + 4, y + (h - doc.heightOfString(label, { width: W0 - 8 })) / 2, { width: W0 - 8 });
      vals.forEach((v, i) => {
        doc.font(o.bold || (lastPart && i === vals.length - 1) ? "B" : "R").fontSize(8.5);
        doc.text(v, L + W0 + i * cw + 3, y + (h - doc.heightOfString(v || " ", { width: cw - 6 })) / 2, { width: cw - 6, align: "center" });
      });
      y += h;
      doc.moveTo(L, y).lineTo(L + tw, y).lineWidth(0.3).strokeColor("#d9cfc4").stroke();
    };
    const page = () => {
      if (!first) doc.addPage();
      first = false;
      doc.rect(0, 0, doc.page.width, 6).fill("#d95512");
      doc.font("B").fontSize(16).fillColor("#0f1d3a").text(title, L, 18, { width: W });
      const range = parts > 1 ? `${who ? "Books" : "Devotees"} ${p * per + 1} to ${p * per + cols.length} of ${g.cols.length}` : null;
      doc.font("R").fontSize(9).fillColor("#5d6985").text([pdfText(g.dhamName), g.rangeLabel, who ? null : bookText, range, `Made on ${fmtDate(todayIST())}`].filter(Boolean).join(" · "), L, doc.y + 1, { width: W });
      y = doc.y + 8;
      row(g.dates.length ? "Date" : "", heads, { min: 26, bg: "#d95512", bold: true, white: true });
    };
    page();
    if (!g.dates.length) {
      doc.font("R").fontSize(10).fillColor("#5d6985").text("No entries for these filters.", L + 4, y + 8);
      y += 30;
    }
    g.dates.forEach((d, i) => {
      if (y + 17 > BOTTOM) page();
      const vals = cols.map((c) => g.cell(d, c.id));
      if (lastPart) vals.push(g.cell(d, null));
      row(fmtDate(d), vals.map((v) => (v ? val(v, money) : "")), { bg: i % 2 ? "#fff6ed" : undefined });
    });
    if (y + 18 > BOTTOM) page();
    row("Total", [...cols.map((c) => g.cell(null, c.id)), ...(lastPart ? [g.cell(null, null)] : [])].map((v) => val(v, money)), { min: 18, bg: "#ffead5", bold: true });

    if (!cols.length) continue;
    const rows = accountRows(total), perBook = !!g.devId;
    if (y + 34 + rows.length * 17 > BOTTOM) page();
    y += 12;
    doc.font("B").fontSize(11).fillColor("#0f1d3a").text("Account till today (all books, all dates)", L, y, { width: W });
    y += 18;
    for (const r of rows) {
      const vals = cols.map((c) => {
        if (!perBook) return val(g.account(c.id)[r.key], !!r.money);
        return r.perBook && g.show !== "money" ? val(g.account(g.devId, c.id)[r.key], !!r.money) : "";
      });
      if (lastPart) vals.push(val(total[r.key], !!r.money));
      row(r.label, vals, { bg: r.strong ? "#ffead5" : undefined, bold: r.strong });
    }
  }
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font("R").fontSize(8).fillColor("#8792ab").text(`${APP_NAME} · Books by date · Page ${i + 1} of ${range.count}`, L, doc.page.height - 26, { width: W, align: "center", lineBreak: false });
  }
  doc.end();
  return done;
}

export async function booksByDateFile(u: AppUser, p: ByDateSP, format: "pdf" | "xlsx") {
  const dhamId = await byDateDham(u, p);
  if (!dhamId) throw new Error("No Dham for this person");
  const g = await booksByDate(dhamId, p);
  const who = g.devId ? `-${g.devLabel.get(g.devId)}` : "";
  return { title: "Books by Date", filename: `books-by-date${who}-${todayIST()}`, body: format === "pdf" ? await byDatePdf(g) : await byDateXlsx(g) };
}
