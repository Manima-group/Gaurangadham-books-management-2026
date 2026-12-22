import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AppUser } from "./session";
import { dateRange } from "./hierarchy";
import { lostChargedBy, stallCollectedBy } from "./stalls";
import { fmtDate } from "./format";

/**
 * "Books by Date": dates down the left, devotees across the top (or books across the top, for one devotee).
 * One set of entries feeds the page, the Excel file and the PDF, so all three always show the same numbers.
 *
 * Same counting rules as the devotee's own page (devoteeBooks / devoteeProfile) and Collected Money (devoteeBalances):
 *  - books come from the stock ledger; an undone entry and its correction are not counted (undone ones are only listed);
 *  - sold = sent daily reports (approved or waiting for approval) + copies sold at stalls;
 *  - money collected / submitted / yet to submit = exactly what Collected Money shows.
 */
export const SHOW = {
  taken: { label: "Books taken", money: false },
  sold: { label: "Books sold", money: false },
  returned: { label: "Books returned", money: false },
  value: { label: "Sale value", money: true },
  money: { label: "Money submitted", money: true },
} as const;
export type Show = keyof typeof SHOW;
export type What = "taken" | "sold" | "returned" | "sent" | "lost" | "damaged" | "money" | "undone";
export const WHAT_LABEL: Record<What, string> = {
  taken: "Books taken", sold: "Books sold", returned: "Books returned", sent: "Books Transfer — sent", lost: "Lost (paid by the devotee)",
  damaged: "Damaged", money: "Money submitted", undone: "Undone (not counted)",
};

export type Entry = { date: string; devId: string; bookId: number | null; what: What; qty: number; paise: number };
export type Col = { id: string; label: string };
export type Account = { taken: number; sold: number; returned: number; sent: number; lost: number; left: number; value: number; collected: number; submitted: number; pending: number };
export type ByDateSP = { dham?: string; preset?: string; from?: string; to?: string; devotee?: string; book?: string; show?: string };

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as Row[];

/** Names must be different from each other: in Excel a column is found by its name. */
function uniqueLabels(list: { id: string; name: string; extra?: string | null }[]) {
  const seen = new Set<string>();
  const out = new Map<string, string>();
  for (const x of list) {
    // * ? ~ and a leading = < > mean something special in Excel lookups.
    const clean = x.name.replace(/[*?~]/g, "").replace(/^[=<>\s]+/, "").replace(/\s+/g, " ").trim() || "No name";
    let label = clean;
    if (seen.has(label.toLowerCase()) && x.extra) label = `${clean} (${x.extra})`;
    for (let i = 2; seen.has(label.toLowerCase()); i++) label = `${clean} (${i})`;
    seen.add(label.toLowerCase());
    out.set(x.id, label);
  }
  return out;
}

/** The value one entry adds to a grid cell. */
export const entryValue = (e: Entry, show: Show) =>
  show === "value" ? (e.what === "sold" ? e.paise : 0) : show === "money" ? (e.what === "money" ? e.paise : 0) : e.what === show ? e.qty : 0;

export type ByDate = Awaited<ReturnType<typeof booksByDate>>;

/** `dhamId` must already be checked: a Sector Sevak's own Dham, or any Dham for the Chakra Sevak. */
export async function booksByDate(dhamId: number, sp: ByDateSP) {
  const range = dateRange(sp);
  const inDham = sql`u.dham_id = ${dhamId} and u.role in ('devotee','manager')`;
  const [people, ledger, reports, subs, money, bookRows, [dham]] = await Promise.all([
    rows(sql`select u.id, u.name, u.phone from "user" u where ${inDham} order by u.name, u.id`),
    // Books in and out of each devotee's hands. Report sales come from the reports below, so only stall sales are taken here.
    rows(sql`
      select to_char(m.movement_date,'YYYY-MM-DD') as date, u.id as dev, m.book_id, m.kind,
        (m.to_holder = 'devotee:' || u.id) as incoming, (m.reversed_by is not null) as undone, sum(m.qty)::int as qty
      from stock_movement m join "user" u on (m.from_holder = 'devotee:' || u.id or m.to_holder = 'devotee:' || u.id)
      where ${inDham} and m.kind <> 'correction'
        and not (m.kind = 'sold' and m.report_id is not null)
        and not (m.reversed_by is not null and m.report_id is not null)
      group by 1, 2, 3, 4, 5, 6`),
    rows(sql`
      select to_char(r.report_date,'YYYY-MM-DD') as date, u.id as dev, l.book_id, sum(l.sold_qty)::int as qty, sum(l.amount_paise)::bigint as paise
      from daily_report_line l join daily_report r on r.id = l.report_id join "user" u on u.id = r.devotee_id
      where ${inDham} and r.status in ('submitted','approved') and l.sold_qty > 0 group by 1, 2, 3`),
    rows(sql`
      select to_char(s.submission_date,'YYYY-MM-DD') as date, u.id as dev, sum(s.amount_paise)::bigint as paise
      from money_submission s join "user" u on u.id = s.devotee_id where ${inDham} and s.status <> 'disputed' group by 1, 2`),
    rows(sql`
      select u.id, (coalesce((select sum(collected_paise) from daily_report r where r.devotee_id = u.id and r.status in ('submitted','approved','changes_required')),0)
        + ${stallCollectedBy(sql`u.id`)} + ${lostChargedBy(sql`u.id`)})::bigint as collected
      from "user" u where ${inDham}`),
    rows(sql`select id, title, language, sku from book order by title, language, id`),
    rows(sql`select name from dham where id = ${dhamId}`),
  ]);

  const all: Entry[] = [];
  const base = (r: Row) => ({ date: String(r.date), devId: String(r.dev), bookId: Number(r.book_id) });
  let stallSales = false;
  for (const r of ledger) {
    const kind = String(r.kind), qty = Number(r.qty);
    let what: What;
    if (r.undone) what = "undone";
    else if (r.incoming) what = "taken";
    else if (kind === "sold") (what = "sold"), (stallSales = true);
    else if (kind === "returned") what = "returned";
    else if (kind === "lost") what = "lost";
    else if (kind === "damaged") what = "damaged";
    else what = "sent";
    all.push({ ...base(r), what, qty, paise: 0 });
  }
  for (const r of reports) all.push({ ...base(r), what: "sold", qty: Number(r.qty), paise: Number(r.paise) });
  for (const r of subs) all.push({ date: String(r.date), devId: String(r.dev), bookId: null, what: "money", qty: 0, paise: Number(r.paise) });

  const devLabel = uniqueLabels(people.map((p) => ({ id: String(p.id), name: String(p.name), extra: p.phone ? String(p.phone).slice(-4) : null })));
  const bookLabel = uniqueLabels(bookRows.map((b) => ({ id: String(b.id), name: `${b.title} (${b.language})`, extra: String(b.sku) })));
  const devOrder = people.map((p) => String(p.id)), bookOrder = bookRows.map((b) => String(b.id));

  const devId = sp.devotee && devLabel.has(sp.devotee) ? sp.devotee : null;
  const show: Show = sp.show && Object.hasOwn(SHOW, sp.show) ? (sp.show as Show) : "taken";
  // Money is handed over as one amount, not book by book; and for one devotee the books are already the columns.
  const bookId = !devId && show !== "money" && sp.book && bookLabel.has(sp.book) ? Number(sp.book) : null;

  // Entries of the chosen dates (and devotee). Book and "Show" only choose what the grid adds up.
  const devPos = new Map(devOrder.map((id, i) => [id, i]));
  const entries = all
    .filter((e) => (!range.from || e.date >= range.from) && (!range.to || e.date <= range.to) && (!devId || e.devId === devId))
    .sort((a, b) => a.date.localeCompare(b.date) || devPos.get(a.devId)! - devPos.get(b.devId)! || a.what.localeCompare(b.what));

  const counted = entries.filter((e) => e.what !== "undone");
  const devsIn = new Set(counted.filter((e) => !bookId || e.bookId === bookId).map((e) => e.devId)), booksIn = new Set(counted.map((e) => String(e.bookId)));
  const devCols: Col[] = devOrder.filter((id) => devsIn.has(id)).map((id) => ({ id, label: devLabel.get(id)! }));
  const bookCols: Col[] = bookOrder.filter((id) => booksIn.has(id)).map((id) => ({ id, label: bookLabel.get(id)! }));
  const cols: Col[] = !devId ? devCols : show === "money" ? [{ id: "money", label: "Money submitted" }] : bookCols;
  const colOf = (e: Entry) => (!devId ? e.devId : show === "money" ? "money" : String(e.bookId));

  const cells = new Map<string, number>();
  const add = (k: string, v: number) => cells.set(k, (cells.get(k) ?? 0) + v);
  for (const e of counted) {
    if (bookId && e.bookId !== bookId) continue;
    const v = entryValue(e, show);
    if (!v) continue;
    add(`${e.date}|${colOf(e)}`, v); add(`${e.date}|`, v); add(`|${colOf(e)}`, v); add("|", v);
  }
  const cell = (date: string | null, col: string | null) => cells.get(`${date ?? ""}|${col ?? ""}`) ?? 0;
  const dates = [...new Set(counted.map((e) => e.date))].filter((d) => cells.has(`${d}|`));

  // The account is always "till today", for all books: it must not change with the dates picked above.
  const collected = new Map(money.map((m) => [String(m.id), Number(m.collected)]));
  const byDev = new Map<string, Entry[]>();
  for (const e of all) byDev.has(e.devId) ? byDev.get(e.devId)!.push(e) : byDev.set(e.devId, [e]);
  const account = (dev: string | null, book?: string): Account => {
    const a: Account = { taken: 0, sold: 0, returned: 0, sent: 0, lost: 0, left: 0, value: 0, collected: 0, submitted: 0, pending: 0 };
    const devs = dev ? [dev] : devCols.map((c) => c.id);
    for (const e of devs.flatMap((d) => byDev.get(d) ?? [])) {
      if (book && String(e.bookId) !== book) continue;
      if (e.what === "taken" || e.what === "returned" || e.what === "sent") a[e.what] += e.qty;
      else if (e.what === "sold") (a.sold += e.qty), (a.value += e.paise);
      else if (e.what === "lost" || e.what === "damaged") a.lost += e.qty;
      else if (e.what === "money") a.submitted += e.paise;
    }
    a.left = a.taken - a.sold - a.returned - a.sent - a.lost;
    for (const d of devs) {
      const c = collected.get(d) ?? 0;
      a.collected += c;
      // Per person, as on Collected Money: one devotee's extra never hides what another still has to submit.
      a.pending += Math.max(c - (byDev.get(d) ?? []).filter((e) => e.what === "money").reduce((s, e) => s + e.paise, 0), 0);
    }
    return a;
  };

  const everTook = new Set(all.filter((e) => e.what !== "undone").map((e) => e.devId));
  const withEntries = new Set(counted.map((e) => e.devId));
  return {
    dhamId, dhamName: String(dham?.name ?? ""), range, show, devId, bookId,
    rangeLabel: range.from || range.to ? `${range.from ? fmtDate(range.from) : "Start"} to ${range.to ? fmtDate(range.to) : "today"}` : "All dates",
    /** Everyone who can be picked in the Devotee filter. */
    people: devOrder.filter((id) => everTook.has(id)).map((id) => ({ id, label: devLabel.get(id)! })),
    books: bookOrder.filter((id) => all.some((e) => String(e.bookId) === id)).map((id) => ({ id, label: bookLabel.get(id)! })),
    leftOut: devId ? 0 : [...everTook].filter((id) => !withEntries.has(id)).length,
    stallSales, entries, devCols, bookCols, cols, dates, cell, account, devLabel, bookLabel,
  };
}

/** A Sector Sevak only ever gets their own Dham; the Chakra Sevak picks one. */
export async function byDateDham(u: AppUser, sp: ByDateSP): Promise<number | null> {
  if (u.role === "manager") return u.dhamId ?? null;
  if (u.role !== "admin") return null;
  const dhams = await rows(sql`select id from dham order by name`);
  const want = Number(sp.dham);
  return dhams.some((d) => Number(d.id) === want) ? want : dhams.length ? Number(dhams[0].id) : null;
}

/** Rows under the grid. `perBook` false = money that isn't kept book by book. */
export const ACCOUNT_ROWS: { key: keyof Account; label: string; money?: boolean; strong?: boolean; perBook: boolean; optional?: boolean }[] = [
  { key: "taken", label: "Books taken", perBook: true },
  { key: "sold", label: "Books sold", perBook: true },
  { key: "returned", label: "Books returned", perBook: true },
  { key: "sent", label: "Sent to others", perBook: true, optional: true },
  { key: "lost", label: "Damaged or lost", perBook: true, optional: true },
  { key: "left", label: "Books left", perBook: true, strong: true },
  { key: "value", label: "Sale value", money: true, perBook: true },
  { key: "collected", label: "Money collected", money: true, perBook: false },
  { key: "submitted", label: "Money submitted", money: true, perBook: false },
  { key: "pending", label: "Yet to submit", money: true, strong: true, perBook: false },
];
/** Leaves out "Sent to others" / "Damaged or lost" when nobody has any. */
export const accountRows = (total: Account) => ACCOUNT_ROWS.filter((r) => !r.optional || total[r.key]);
