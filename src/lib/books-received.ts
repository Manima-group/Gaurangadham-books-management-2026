import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AppUser } from "./session";
import { byDateDham } from "./books-by-date";
import { dateRange } from "./hierarchy";
import { fmtDate, fmtDateTime, num, plural, todayIST } from "./format";
import { refTsd } from "./temple-send";
import { pdfText } from "./export/books-by-date";
import type { ReportSpec, Section } from "./export/render";

/**
 * "Books Received": every installment of books that came into a Dham, from any place.
 * One set of entries feeds the page, the Excel file and the PDF, so all three always show the same numbers.
 *
 * Same counting rule as the "Received" column of Stock Sources: copies that reached the Dham (its store or its devotees)
 * from outside it. Books moving inside the Dham, returns from its own devotees, and undone entries are not counted.
 * Temple Store copies that the Sevak had typed in before accepting the send are in the ledger once, so they count once.
 */
export const FROM = {
  temple: { label: "Temple Store", icon: "🛕" },
  central: { label: "Central Store", icon: "🏬" },
  dham: { label: "Other Dhams", icon: "🚚" },
  own: { label: "Dham's own books", icon: "📚" },
  other: { label: "Source not recorded", icon: "📦" },
} as const;
export type From = keyof typeof FROM;
export type ReceivedSP = { dham?: string; preset?: string; from?: string; to?: string; book?: string; source?: string };

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as Row[];

export type Line = { bookId: number; book: string; qty: number; entered: Date; by: string };
export type Installment = {
  key: string; from: From; /** "Temple Store", "Gokul Dham"… */ place: string;
  date: string; ref: string; qty: number; lines: Line[];
};

/** `dhamId` must already be checked (see receivedFor). */
export async function booksReceived(dhamId: number, sp: ReceivedSP) {
  const range = dateRange(sp);
  const shelf = `dham:${dhamId}`;
  const inside = (col: ReturnType<typeof sql>) => sql`(${col} = ${shelf} or ${col} in (select 'devotee:' || id from "user" where dham_id = ${dhamId}))`;
  const [ledger, [matched], [way], bookRows, [dham]] = await Promise.all([
    rows(sql`
      with a as (
        select m.*, t.id as transfer_id,
          case when t.id is not null then coalesce(t.from_holder, 'dham:' || t.from_dham_id) else m.from_holder end as origin
        from stock_movement m
        left join dham_transfer t on m.from_holder = 'transit:' || t.id
        where m.kind <> 'correction' and m.reversed_by is null and ${inside(sql`m.to_holder`)}
          and m.from_holder !~ '^transit:r'
      )
      select to_char(a.movement_date,'YYYY-MM-DD') as date, a.kind, a.origin, a.transfer_id, a.book_id, a.reference, a.qty,
        (extract(epoch from a.created_at) * 1000)::bigint as entered, p.name as by, l.source, l.temple_send_id,
        coalesce(d.name, dd.name) as from_dham
      from a
      left join stock_lot l on l.id = a.lot_id
      left join "user" p on p.id = a.created_by
      left join dham d on 'dham:' || d.id = a.origin
      left join "user" du on 'devotee:' || du.id = a.origin
      left join dham dd on dd.id = du.dham_id
      where not ${inside(sql`a.origin`)}
      order by a.movement_date, a.id`),
    rows(sql`
      select coalesce(sum(l.qty_matched), 0)::int as qty from temple_send s join temple_send_line l on l.send_id = s.id
      where s.dham_id = ${dhamId} and s.status in ('received','partly_received')`),
    rows(sql`
      select
        coalesce((select sum(l.qty_sent) from temple_send s join temple_send_line l on l.send_id = s.id where s.dham_id = ${dhamId} and s.status = 'on_the_way'), 0)::int as temple,
        coalesce((select sum(l.qty_sent) from central_shipment s join central_shipment_line l on l.shipment_id = s.id where s.dham_id = ${dhamId} and s.status = 'on_the_way'), 0)::int as central`),
    rows(sql`select id, title, language from book order by title, language, id`),
    rows(sql`select name from dham where id = ${dhamId}`),
  ]);

  const bookName = new Map(bookRows.map((b) => [Number(b.id), `${b.title}${b.language ? ` (${b.language})` : ""}`]));
  const all = new Map<string, Installment>();
  for (const r of ledger) {
    const date = String(r.date), origin = String(r.origin), reference = r.reference ? String(r.reference) : "";
    const send = r.kind === "received" && r.temple_send_id != null ? Number(r.temple_send_id) : null;
    let from: From, place: string, ref = "", id: string;
    if (r.kind === "received") {
      from = r.source === "temple_store" ? "temple" : r.source === "dham_own" ? "own" : r.source === "external_central" ? "central" : "other";
      place = FROM[from].label;
      ref = send ? refTsd(send) : reference;
      id = send ? `send${send}` : ref;
    } else if (origin === "central" || origin.startsWith("transit:c")) {
      from = "central";
      place = FROM.central.label;
      ref = origin === "central" ? "" : `CS-${origin.slice(9).padStart(5, "0")}`;
      id = ref;
    } else {
      from = "dham";
      place = r.from_dham ? String(r.from_dham) : "Another Dham";
      ref = r.transfer_id ? `Books Transfer #${r.transfer_id}` : "";
      id = `${place}|${ref}`;
    }
    // One installment = what came from one place on one date (and one batch, where the app knows the batch).
    const key = `${date}|${from}|${id}`;
    let x = all.get(key);
    if (!x) all.set(key, (x = { key, from, place, date, ref, qty: 0, lines: [] }));
    const bookId = Number(r.book_id), qty = Number(r.qty);
    x.qty += qty;
    // A book can be split over source lots: show it once. Typed again at another time = its own line.
    const entered = new Date(Number(r.entered)), by = r.by ? String(r.by) : "";
    const same = x.lines.find((l) => l.bookId === bookId && l.entered.getTime() === entered.getTime());
    if (same) same.qty += qty;
    else x.lines.push({ bookId, book: bookName.get(bookId) ?? "Book", qty, entered, by });
  }
  const ever = new Set([...all.values()].map((x) => x.from));

  const source = sp.source && Object.hasOwn(FROM, sp.source) ? (sp.source as From) : null;
  const everBooks = new Set([...all.values()].flatMap((x) => x.lines.map((l) => l.bookId)));
  const bookId = sp.book && everBooks.has(Number(sp.book)) ? Number(sp.book) : null;

  // Dates and book first: the tiles show every source for them. The chosen source then narrows the lists.
  const inDates = [...all.values()]
    .filter((x) => (!range.from || x.date >= range.from) && (!range.to || x.date <= range.to))
    .map((x) => (bookId ? { ...x, lines: x.lines.filter((l) => l.bookId === bookId) } : x))
    .map((x) => ({ ...x, qty: x.lines.reduce((a, l) => a + l.qty, 0) }))
    .filter((x) => x.lines.length);
  const sum = (l: Installment[]) => ({ qty: l.reduce((a, x) => a + x.qty, 0), n: l.length });
  const list = inDates.filter((x) => !source || x.from === source);

  const per = new Map<number, { bookId: number; book: string; qty: number }>();
  for (const x of list)
    for (const id of new Set(x.lines.map((l) => l.bookId))) {
      const b = per.get(id) ?? { bookId: id, book: bookName.get(id) ?? "Book", qty: 0 };
      b.qty += x.lines.reduce((a, l) => a + (l.bookId === id ? l.qty : 0), 0);
      per.set(id, b);
    }
  return {
    dhamId, dhamName: String(dham?.name ?? ""), range, source, bookId,
    bookLabel: bookId ? bookName.get(bookId)! : null,
    rangeLabel: range.from || range.to ? `${range.from ? fmtDate(range.from) : "Start"} to ${range.to ? fmtDate(range.to) : "today"}` : "All dates",
    /** Oldest first. */
    list, total: sum(list), totalAll: sum(inDates),
    tiles: (Object.keys(FROM) as From[]).filter((k) => k === "temple" || k === "central" || k === source || ever.has(k)).map((k) => ({ from: k, ...sum(inDates.filter((x) => x.from === k)) })),
    books: bookRows.map((b) => Number(b.id)).flatMap((id) => per.get(id) ?? []),
    bookChoices: bookRows.filter((b) => everBooks.has(Number(b.id))).map((b) => ({ id: Number(b.id), label: bookName.get(Number(b.id))! })),
    /** Accepted Temple Store copies that were typed in before accepting: counted once, on the earlier date (all dates). */
    earlier: Number(matched?.qty ?? 0),
    waiting: { temple: Number(way?.temple ?? 0), central: Number(way?.central ?? 0) },
  };
}

/** A Sector Sevak / Co-Sevak only ever gets their own Dham; the Chakra Sevak picks one. */
export const receivedDham = (u: AppUser, sp: ReceivedSP) => byDateDham(u, sp);

/** Copies of one book in one installment. */
export const qtyOf = (x: Installment, bookId: number) => x.lines.reduce((a, l) => a + (l.bookId === bookId ? l.qty : 0), 0);
export const copies = (n: number) => `${num(n)} ${n === 1 ? "copy" : "copies"}`;

/** Books per page in the PDF: more would make the columns too narrow to read. */
const PER_PAGE = 8;

/** Excel / PDF: the same simple table as the page. One row per installment, one column per book. */
export async function receivedExport(u: AppUser, sp: ReceivedSP & { format?: string }): Promise<ReportSpec> {
  const dhamId = await receivedDham(u, sp);
  if (!dhamId) throw new Error("No Dham for this person");
  const g = await booksReceived(dhamId, sp);
  const pdf = sp.format === "pdf";
  // The PDF font has no Telugu / Hindi letters.
  const text = (s: string) => (pdf ? pdfText(s) : s);
  const inst = (x: Installment) => ({ date: x.date, from: text(x.place) + (x.ref ? ` · ${text(x.ref)}` : "") });
  const gridRows = g.list.map((x) => ({ ...inst(x), total: x.qty, ...Object.fromEntries(g.books.map((b) => [`b${b.bookId}`, qtyOf(x, b.bookId) || null])) }));
  const size = pdf ? PER_PAGE : Math.max(g.books.length, 1);
  const parts = Math.max(1, Math.ceil(g.books.length / size));
  const grid: Section[] = Array.from({ length: parts }, (_, p) => {
    const books = g.books.slice(p * size, (p + 1) * size);
    return {
      name: parts > 1 ? `Installments: books ${p * size + 1} to ${p * size + books.length} of ${g.books.length}` : "Installments",
      tallHead: true,
      freeze: 3,
      columns: [
        { header: "Date", key: "date", kind: "date" as const },
        { header: "Received from", key: "from", width: pdf ? 30 : 42 },
        ...(p === 0 ? [{ header: "Total copies", key: "total", kind: "int" as const }] : []),
        ...books.map((b) => ({ header: text(b.book), key: `b${b.bookId}`, kind: "int" as const })),
      ],
      // Later parts list only the installments that have one of their books.
      rows: p === 0 ? gridRows : gridRows.filter((_, i) => books.some((b) => qtyOf(g.list[i], b.bookId))),
      totals: ["total", ...books.map((b) => `b${b.bookId}`)],
    };
  });
  return {
    title: "Books Received",
    filename: `books-received-${g.dhamName}-${g.source ? `${g.source}-` : ""}${todayIST()}`,
    meta: [
      ["Dham", text(g.dhamName)],
      ["Dates", g.rangeLabel],
      ["Received from", g.source ? FROM[g.source].label : "All places"],
      ...(g.bookLabel ? ([["Book", text(g.bookLabel)]] as [string, string][]) : []),
      ["Total received", `${copies(g.total.qty)} in ${plural(g.total.n, "installment")}`],
    ],
    sections: pdf ? grid : [
      ...grid,
      // Excel only: a plain list that is easy to filter and sort.
      {
        name: "All entries",
        columns: [
          { header: "Date", key: "date", kind: "date" },
          { header: "Received from", key: "from", width: 42 },
          { header: "Book", key: "book", width: 42 },
          { header: "Copies", key: "qty", kind: "int" },
          { header: "Entered in the app", key: "entered", width: 24 },
          { header: "Entered by", key: "by", width: 24 },
        ],
        rows: g.list.flatMap((x) => x.lines.map((l) => ({ ...inst(x), book: l.book, entered: fmtDateTime(l.entered), by: l.by, qty: l.qty }))),
        totals: ["qty"],
      },
    ],
  };
}
