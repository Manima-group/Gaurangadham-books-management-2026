import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { H, type Exec } from "@/lib/stock";

/**
 * Matching Temple Store sends with what a Dham's Sector Sevak typed in earlier.
 *
 * Before the Temple Store Sevak recorded sends in the app, Sector Sevaks typed Temple Store books in themselves
 * (Receive Books → Temple Store). Those copies are already in the Dham. When the Dham accepts a send, its copies
 * are first matched against these earlier entries (same Dham and book, any date: user rule "no limit"); only the
 * rest is added, dated on the Temple Store Sevak's date. So nothing is counted twice.
 */

export type EarlierLot = { lotId: number; bookId: number; entered: number; matched: number; free: number; date: string };

/**
 * Earlier entries of a Dham: Temple Store lots received into the Dham that were typed by a Sector Sevak
 * (not created by accepting a send), with how many copies are still not matched. Undone receipts don't count.
 */
export async function earlierLots(exec: Exec, dhamId: number, bookIds?: number[]): Promise<EarlierLot[]> {
  if (bookIds && !bookIds.length) return [];
  const rows = (await exec.execute(sql`
    select lot.id as "lotId", lot.book_id as "bookId", sum(m.qty)::int as entered, coalesce(mm.q, 0)::int as matched, min(m.movement_date)::text as date
    from stock_lot lot
    join stock_movement m on m.lot_id = lot.id and m.kind = 'received' and m.to_holder = lot.received_into and m.reversed_by is null
    left join (select lot_id, sum(qty) as q from temple_send_match group by lot_id) mm on mm.lot_id = lot.id
    where lot.source = 'temple_store' and lot.received_into = ${H.dham(dhamId)}
      and (lot.temple_send_id is null or mm.lot_id is not null)
      ${bookIds ? sql`and lot.book_id in (${sql.join(bookIds.map((b) => sql`${b}`), sql`, `)})` : sql``}
    group by lot.id, lot.book_id, mm.q
    order by min(m.movement_date), lot.id`)) as unknown as { lotId: number; bookId: number; entered: number; matched: number; date: string }[];
  return rows.map((r) => {
    const entered = Number(r.entered), matched = Number(r.matched);
    return { lotId: Number(r.lotId), bookId: Number(r.bookId), entered, matched, free: Math.max(entered - matched, 0), date: String(r.date) };
  });
}

/** Not-yet-matched earlier copies per book, for the accept form ("already in your Dham"). */
export async function earlierFree(dhamId: number) {
  const out = new Map<number, number>();
  for (const l of await earlierLots(db, dhamId)) out.set(l.bookId, (out.get(l.bookId) ?? 0) + l.free);
  return out;
}

export type TallyRow = {
  dhamId: number; dham: string; bookId: number; title: string; language: string;
  /** Copies the Temple Store Sevak recorded (not cancelled). */
  sent: number;
  /** Of those, still waiting for the Dham to accept. */
  waiting: number;
  /** Accepted by the Dham. */
  accepted: number;
  /** Accepted copies that were already in the Dham from earlier entries (matched, not added again). */
  matched: number;
  /** Accepted copies added to the Dham's stock on accepting. */
  added: number;
  /** Sent but not accepted (the Dham counted fewer). */
  short: number;
  /** Earlier entries typed by the Sector Sevak. */
  earlier: number;
  /** Earlier entries that match no Temple Store record yet. */
  unmatched: number;
};

export type TallyState = "ok" | "way" | "check";

export function tallyState(r: Pick<TallyRow, "waiting" | "short" | "unmatched">): TallyState {
  if (r.unmatched > 0 || r.short > 0) return "check";
  if (r.waiting > 0) return "way";
  return "ok";
}

/** Dham × book comparison of the Temple Store's records with what the Dham has. dhamId null = every Dham. */
export async function templeTally(dhamId?: number | null) {
  const dh = (col: ReturnType<typeof sql>) => (dhamId != null ? sql`and ${col} = ${dhamId}` : sql``);
  const [sends, earlier] = await Promise.all([
    db.execute(sql`
      select s.dham_id as "dhamId", l.book_id as "bookId",
        sum(l.qty_sent)::int as sent,
        sum(case when s.status = 'on_the_way' then l.qty_sent else 0 end)::int as waiting,
        sum(case when s.status in ('received','partly_received') then l.qty_received else 0 end)::int as accepted,
        sum(case when s.status in ('received','partly_received') then l.qty_matched else 0 end)::int as matched,
        sum(case when s.status in ('received','partly_received') then l.qty_sent - l.qty_received else 0 end)::int as short
      from temple_send s join temple_send_line l on l.send_id = s.id
      where s.status <> 'cancelled' ${dh(sql`s.dham_id`)}
      group by s.dham_id, l.book_id`),
    db.execute(sql`
      select split_part(lot.received_into, ':', 2)::int as "dhamId", lot.book_id as "bookId",
        sum(e.entered)::int as earlier, sum(greatest(e.entered - coalesce(mm.q, 0), 0))::int as unmatched
      from stock_lot lot
      join (select lot_id, sum(qty) as entered from stock_movement where kind = 'received' and reversed_by is null group by lot_id) e on e.lot_id = lot.id
      left join (select lot_id, sum(qty) as q from temple_send_match group by lot_id) mm on mm.lot_id = lot.id
      where lot.source = 'temple_store' and lot.received_into like 'dham:%'
        and (lot.temple_send_id is null or mm.lot_id is not null)
        ${dhamId != null ? sql`and lot.received_into = ${H.dham(dhamId)}` : sql``}
      group by 1, 2`),
  ]);
  type S = { dhamId: number; bookId: number; sent: number; waiting: number; accepted: number; matched: number; short: number };
  type E = { dhamId: number; bookId: number; earlier: number; unmatched: number };
  const key = (d: number, b: number) => `${d}:${b}`;
  const map = new Map<string, Omit<TallyRow, "dham" | "title" | "language">>();
  const get = (d: number, b: number) => {
    const k = key(d, b);
    let r = map.get(k);
    if (!r) { r = { dhamId: d, bookId: b, sent: 0, waiting: 0, accepted: 0, matched: 0, added: 0, short: 0, earlier: 0, unmatched: 0 }; map.set(k, r); }
    return r;
  };
  for (const s of sends as unknown as S[]) {
    const r = get(Number(s.dhamId), Number(s.bookId));
    r.sent = Number(s.sent); r.waiting = Number(s.waiting); r.accepted = Number(s.accepted); r.matched = Number(s.matched);
    r.added = r.accepted - r.matched; r.short = Number(s.short);
  }
  for (const e of earlier as unknown as E[]) {
    const r = get(Number(e.dhamId), Number(e.bookId));
    r.earlier = Number(e.earlier); r.unmatched = Number(e.unmatched);
  }
  const rows = [...map.values()];
  if (!rows.length) return [] as TallyRow[];
  const [books, dhams] = await Promise.all([
    db.execute(sql`select id, title, language from book where id in (${sql.join([...new Set(rows.map((r) => r.bookId))].map((b) => sql`${b}`), sql`, `)})`),
    db.execute(sql`select id, name from dham where id in (${sql.join([...new Set(rows.map((r) => r.dhamId))].map((d) => sql`${d}`), sql`, `)})`),
  ]);
  const B = new Map((books as unknown as { id: number; title: string; language: string }[]).map((b) => [Number(b.id), b]));
  const D = new Map((dhams as unknown as { id: number; name: string }[]).map((d) => [Number(d.id), d.name]));
  return rows
    .map((r) => ({ ...r, dham: D.get(r.dhamId) ?? "—", title: B.get(r.bookId)?.title ?? "—", language: B.get(r.bookId)?.language ?? "" }))
    .sort((a, b) => a.dham.localeCompare(b.dham) || a.title.localeCompare(b.title) || a.language.localeCompare(b.language));
}

/** One line per Dham for the tally page. */
export function tallyByDham(rows: TallyRow[]) {
  const by = new Map<number, { dhamId: number; dham: string; books: TallyRow[]; sent: number; waiting: number; accepted: number; matched: number; added: number; short: number; earlier: number; unmatched: number; state: TallyState }>();
  for (const r of rows) {
    const d = by.get(r.dhamId) ?? { dhamId: r.dhamId, dham: r.dham, books: [], sent: 0, waiting: 0, accepted: 0, matched: 0, added: 0, short: 0, earlier: 0, unmatched: 0, state: "ok" as TallyState };
    d.books.push(r);
    d.sent += r.sent; d.waiting += r.waiting; d.accepted += r.accepted; d.matched += r.matched; d.added += r.added; d.short += r.short; d.earlier += r.earlier; d.unmatched += r.unmatched;
    by.set(r.dhamId, d);
  }
  return [...by.values()].map((d) => ({ ...d, state: tallyState(d) }));
}
