import "server-only";
import { asc, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Central Store numbers that always add up: Received − Sent to Dhams + Returned (+ other adjustments) = Left in Central.
 * Built from every ledger line that touches "central" (undo corrections included, so undone entries cancel out),
 * classified by the other side of the movement:
 *   external        → Received (book receipts, Excel imports)
 *   dham:N, transit:cN → Sent to Dhams (direct sends, Central shipments; short copies coming back reduce it)
 *   transit:rN      → Returned to Central (end-of-drive returns)
 *   anything else   → Other adjustments (shown only when not zero)
 */
export type CentralBook = {
  id: number; title: string; language: string; pricePaise: number;
  received: number; sent: number; returned: number; other: number; left: number;
};

type Line = { book_id: number; cp: string; net: number };

async function lines(from?: string, to?: string) {
  return (await db.execute(sql`
    select m.book_id, case when m.to_holder = 'central' then m.from_holder else m.to_holder end as cp,
           sum(case when m.to_holder = 'central' then m.qty else -m.qty end)::int as net
    from stock_movement m
    where (m.to_holder = 'central' or m.from_holder = 'central')
      ${from ? sql`and m.movement_date >= ${from}` : sql``}
      ${to ? sql`and m.movement_date <= ${to}` : sql``}
    group by 1, 2`)) as unknown as Line[];
}

const kindOf = (cp: string) =>
  cp === "external" ? "received" : cp.startsWith("dham:") || cp.startsWith("transit:c") ? "sent" : cp.startsWith("transit:r") ? "returned" : "other";

/** Book-by-book Central numbers (only books that ever touched Central). Dates limit to movements in that range. */
export async function centralSummary(from?: string, to?: string) {
  const rows = await lines(from, to);
  const by = new Map<number, { received: number; sent: number; returned: number; other: number }>();
  for (const r of rows) {
    const b = by.get(Number(r.book_id)) ?? { received: 0, sent: 0, returned: 0, other: 0 };
    const k = kindOf(r.cp);
    const n = Number(r.net);
    if (k === "sent") b.sent -= n; // out of Central is negative net
    else b[k] += n;
    by.set(Number(r.book_id), b);
  }
  const ids = [...by.keys()];
  const books = ids.length
    ? await db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language, pricePaise: schema.book.pricePaise })
        .from(schema.book).where(inArray(schema.book.id, ids)).orderBy(asc(schema.book.title), asc(schema.book.language))
    : [];
  const list: CentralBook[] = books.map((b) => {
    const x = by.get(b.id)!;
    return { ...b, ...x, left: x.received - x.sent + x.returned + x.other };
  }).filter((b) => b.received || b.sent || b.returned || b.other || b.left);
  const total = list.reduce(
    (a, b) => ({
      received: a.received + b.received, sent: a.sent + b.sent, returned: a.returned + b.returned, other: a.other + b.other, left: a.left + b.left,
      receivedValue: a.receivedValue + b.received * b.pricePaise, sentValue: a.sentValue + b.sent * b.pricePaise,
      returnedValue: a.returnedValue + b.returned * b.pricePaise, leftValue: a.leftValue + b.left * b.pricePaise,
    }),
    { received: 0, sent: 0, returned: 0, other: 0, left: 0, receivedValue: 0, sentValue: 0, returnedValue: 0, leftValue: 0 },
  );
  return { list, total };
}

/** Sent to Dhams or Returned to Central, per Dham and book. */
export async function centralByDham(kind: "sent" | "returned") {
  const rows = (await lines()).filter((r) => kindOf(r.cp) === kind);
  const cIds = rows.filter((r) => r.cp.startsWith("transit:c")).map((r) => Number(r.cp.slice(9)));
  const rIds = rows.filter((r) => r.cp.startsWith("transit:r")).map((r) => Number(r.cp.slice(9)));
  const [ships, rets, dhams] = await Promise.all([
    cIds.length ? db.select({ id: schema.centralShipment.id, dhamId: schema.centralShipment.dhamId }).from(schema.centralShipment).where(inArray(schema.centralShipment.id, cIds)) : [],
    rIds.length ? db.select({ id: schema.dhamReturn.id, dhamId: schema.dhamReturn.dhamId }).from(schema.dhamReturn).where(inArray(schema.dhamReturn.id, rIds)) : [],
    db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham),
  ]);
  const shipDham = new Map(ships.map((s) => [s.id, s.dhamId]));
  const retDham = new Map(rets.map((s) => [s.id, s.dhamId]));
  const dhamOf = (cp: string) =>
    cp.startsWith("dham:") ? Number(cp.slice(5)) : cp.startsWith("transit:c") ? shipDham.get(Number(cp.slice(9))) : retDham.get(Number(cp.slice(9)));
  const out = new Map<number, Map<number, number>>(); // dham → book → copies
  for (const r of rows) {
    const d = dhamOf(r.cp);
    if (d == null) continue;
    const m = out.get(d) ?? new Map<number, number>();
    m.set(Number(r.book_id), (m.get(Number(r.book_id)) ?? 0) + (kind === "sent" ? -Number(r.net) : Number(r.net)));
    out.set(d, m);
  }
  const name = new Map(dhams.map((d) => [d.id, d.name]));
  return [...out].map(([dhamId, books]) => ({ dhamId, dham: name.get(dhamId) ?? "Dham", books })).sort((a, b) => a.dham.localeCompare(b.dham));
}
