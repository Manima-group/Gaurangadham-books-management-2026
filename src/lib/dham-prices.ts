import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

type Exec = Pick<typeof db, "select">;

/**
 * Price a Dham's devotees collect for a book: the Dham's own price when the Chakra Sevak allowed own prices
 * and it is higher than the official price; otherwise the official price.
 * (If the official price was raised above an old Dham price, the official price wins.)
 */
export function effectivePrice(official: number, dham: number | null | undefined) {
  return dham != null && dham > official ? dham : official;
}

/** The Dham's own prices (bookId → paise). Empty when the Dham may not use own prices. */
export async function dhamPrices(dhamId: number | null | undefined, exec: Exec = db) {
  if (!dhamId) return { allowed: false, name: null as string | null, map: new Map<number, number>() };
  const [d] = await exec.select({ allowed: schema.dham.ownPricesAllowed, name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!d?.allowed) return { allowed: false, name: d?.name ?? null, map: new Map<number, number>() };
  const rows = await exec.select({ bookId: schema.dhamBookPrice.bookId, price: schema.dhamBookPrice.pricePaise }).from(schema.dhamBookPrice).where(eq(schema.dhamBookPrice.dhamId, dhamId));
  return { allowed: true, name: d.name, map: new Map(rows.map((r) => [r.bookId, r.price])) };
}

/** Reports that count as money with the devotee (same rule as balances.ts / extra-money.ts). */
const COUNTED = sql`r.status in ('submitted','approved','changes_required')`;

export type MoneySplit = {
  /** Value of books sold at the price collected (Dham price or official). */
  sales: number;
  /** Official price × temple copies sold: goes back to the Central Store. */
  handBack: number;
  /** Dham price − official price, × temple copies: kept by the Sector Sevak. */
  dhamExtra: number;
  /** Full price × copies of a Dham's own books sold: never owed to the temple. */
  ownBooks: number;
  /** Official price × copies sold that came from a Temple Store send: goes to the Temple Store Sevak, not Central. */
  toTemple: number;
};

/**
 * Money from a Dham's own books, per selling Dham, book and owning Dham.
 * Which copies were own is decided when the sale is posted to stock (own copies go out first), from the
 * "sold" movements' source lots; the price is the sale line's price for that book in that report.
 * Reports whose stock is not posted yet (waiting for Sevak approval) count as temple copies until approved.
 */
async function ownSold(scope: { dhamId?: number | null }) {
  return lotSold(scope, sql`lot.source = 'dham_own'`);
}

/** Copies sold that came from Temple Store sends (recorded by the Temple Store Sevak): their money goes to the Temple Store. */
export async function templeStoreSold(scope: { dhamId?: number | null }) {
  return lotSold(scope, sql`lot.temple_send_id is not null`);
}

async function lotSold(scope: { dhamId?: number | null }, lotCond: ReturnType<typeof sql>) {
  const rows = (await db.execute(sql`
    select r.dham_id as "dhamId", m.book_id as "bookId", lot.owner_dham_id as "ownerDhamId", od.name as owner,
      sum(m.qty)::int as qty,
      sum(m.qty * p.price)::bigint as sales,
      sum(m.qty * p.official)::bigint as official
    from stock_movement m
    join stock_lot lot on lot.id = m.lot_id and ${lotCond}
    join daily_report r on r.id = m.report_id
    left join dham od on od.id = lot.owner_dham_id
    join lateral (
      select max(l.price_paise) as price, max(coalesce(l.official_price_paise, l.price_paise)) as official
      from daily_report_line l where l.report_id = m.report_id and l.book_id = m.book_id and l.sold_qty > 0
    ) p on true
    where m.kind = 'sold' and m.reversed_by is null and ${COUNTED} ${scope.dhamId != null ? sql`and r.dham_id = ${scope.dhamId}` : sql``}
    group by r.dham_id, m.book_id, lot.owner_dham_id, od.name`)) as unknown as { dhamId: number; bookId: number; ownerDhamId: number | null; owner: string | null; qty: number; sales: string; official: string }[];
  // Event Stalls: own copies are known when the stall day is closed (sold movements tagged with the day);
  // the price is that day's average sale price for the book (undo lines net out).
  const ev = (await db.execute(sql`
    select d.dham_id as "dhamId", m.book_id as "bookId", lot.owner_dham_id as "ownerDhamId", od.name as owner,
      sum(m.qty)::int as qty,
      sum(m.qty * p.price)::bigint as sales,
      sum(m.qty * p.official)::bigint as official
    from stock_movement m
    join stock_lot lot on lot.id = m.lot_id and ${lotCond}
    join event_stall_day d on d.id = m.event_stall_day_id
    left join dham od on od.id = lot.owner_dham_id
    join lateral (
      select case when sum(l.qty) > 0 then round(sum(l.amount_paise)::numeric / sum(l.qty)) else 0 end as price,
        case when sum(l.qty) > 0 then round(sum(l.qty * l.official_price_paise)::numeric / sum(l.qty)) else 0 end as official
      from event_stall_sale_line l where l.day_id = m.event_stall_day_id and l.book_id = m.book_id
    ) p on true
    where m.kind = 'sold' and m.reversed_by is null ${scope.dhamId != null ? sql`and d.dham_id = ${scope.dhamId}` : sql``}
    group by d.dham_id, m.book_id, lot.owner_dham_id, od.name`)) as unknown as typeof rows;
  return [...rows, ...ev].map((r) => ({ ...r, dhamId: Number(r.dhamId), bookId: Number(r.bookId), ownerDhamId: r.ownerDhamId == null ? null : Number(r.ownerDhamId), qty: Number(r.qty), sales: Number(r.sales ?? 0), official: Number(r.official ?? 0) }));
}

/** Report lines that count, plus Event Stall sale lines (counted for the event's Dham). */
const SOLD_LINES = (dhamId?: number | null) => sql`(
  select r.dham_id, l.book_id, l.sold_qty as qty, l.sold_qty * l.price_paise as sales, l.sold_qty * coalesce(l.official_price_paise, l.price_paise) as official
  from daily_report_line l join daily_report r on r.id = l.report_id
  where ${COUNTED} and l.sold_qty <> 0 ${dhamId != null ? sql`and r.dham_id = ${dhamId}` : sql``}
  union all
  select d.dham_id, e.book_id, e.qty, e.amount_paise, e.qty * e.official_price_paise
  from event_stall_sale_line e join event_stall_day d on d.id = e.day_id
  ${dhamId != null ? sql`where d.dham_id = ${dhamId}` : sql``})`;

/**
 * Where the money from sold books goes, per Dham: hand back (official) and Dham extra.
 * Donations (collected above the price) stay in extra-money.ts.
 */
export async function moneySplit(scope: { dhamId?: number | null }) {
  const [own, temple] = await Promise.all([ownSold(scope), templeStoreSold(scope)]);
  const rows = (await db.execute(sql`
    select x.dham_id as "dhamId", d.name as dham, coalesce(d.own_prices_allowed, false) as "ownPrices",
      coalesce(sum(x.sales), 0)::bigint as sales,
      coalesce(sum(x.official), 0)::bigint as "handBack"
    from ${SOLD_LINES(scope.dhamId)} x
    left join dham d on d.id = x.dham_id
    group by x.dham_id, d.name, d.own_prices_allowed
    order by d.name`)) as unknown as { dhamId: number; dham: string | null; ownPrices: boolean; sales: string; handBack: string }[];
  const byDham = rows.map((r) => {
    const mine = own.filter((o) => o.dhamId === Number(r.dhamId));
    const ownBooks = mine.reduce((a, o) => a + o.sales, 0), ownOfficial = mine.reduce((a, o) => a + o.official, 0);
    const tm = temple.filter((o) => o.dhamId === Number(r.dhamId));
    const toTemple = tm.reduce((a, o) => a + o.official, 0);
    const sales = Number(r.sales), handBack = Number(r.handBack) - ownOfficial - toTemple;
    // Own books sold here that belong to another Dham: that Dham's money (shown so it can be handed over).
    const others = new Map<number, { dhamId: number; dham: string; amount: number }>();
    for (const o of mine) if (o.ownerDhamId != null && o.ownerDhamId !== Number(r.dhamId)) {
      const x = others.get(o.ownerDhamId) ?? { dhamId: o.ownerDhamId, dham: o.owner ?? "—", amount: 0 };
      x.amount += o.sales;
      others.set(o.ownerDhamId, x);
    }
    return { dhamId: r.dhamId, dham: r.dham ?? "—", ownPrices: !!r.ownPrices, sales, handBack, dhamExtra: sales - handBack - toTemple - ownBooks, ownBooks, toTemple, templeCopies: tm.reduce((a, o) => a + o.qty, 0), ownCopies: mine.reduce((a, o) => a + o.qty, 0), ownOfOthers: [...others.values()] };
  });
  const total: MoneySplit = byDham.reduce((a, r) => ({ sales: a.sales + r.sales, handBack: a.handBack + r.handBack, dhamExtra: a.dhamExtra + r.dhamExtra, ownBooks: a.ownBooks + r.ownBooks, toTemple: a.toTemple + r.toTemple }), { sales: 0, handBack: 0, dhamExtra: 0, ownBooks: 0, toTemple: 0 });
  return { total, byDham };
}

/** Book-wise: what each book owes back, for one Dham (Sector Sevak's Collected Money). */
export async function moneySplitByBook(dhamId: number) {
  const [own, temple] = await Promise.all([ownSold({ dhamId }), templeStoreSold({ dhamId })]);
  const rows = (await db.execute(sql`
    select b.id, b.title, b.language,
      sum(x.qty)::int as sold,
      coalesce(sum(x.sales), 0)::bigint as sales,
      coalesce(sum(x.official), 0)::bigint as "handBack"
    from ${SOLD_LINES(dhamId)} x
    join book b on b.id = x.book_id
    group by b.id, b.title, b.language
    having sum(x.qty) > 0
    order by sum(x.official) desc`)) as unknown as { id: number; title: string; language: string; sold: number; sales: string; handBack: string }[];
  return rows.map((r) => {
    const mine = own.filter((o) => o.bookId === Number(r.id));
    const ownBooks = mine.reduce((a, o) => a + o.sales, 0), ownOfficial = mine.reduce((a, o) => a + o.official, 0);
    const tm = temple.filter((o) => o.bookId === Number(r.id));
    const toTemple = tm.reduce((a, o) => a + o.official, 0);
    const sales = Number(r.sales), handBack = Number(r.handBack) - ownOfficial - toTemple;
    return { ...r, sold: Number(r.sold), ownSold: mine.reduce((a, o) => a + o.qty, 0), templeSold: tm.reduce((a, o) => a + o.qty, 0), sales, handBack, dhamExtra: sales - handBack - toTemple - ownBooks, ownBooks, toTemple };
  });
}

/** Is this Dham allowed own prices? (for actions) */
export async function ownPricesAllowed(dhamId: number) {
  const [d] = await db.select({ a: schema.dham.ownPricesAllowed }).from(schema.dham).where(and(eq(schema.dham.id, dhamId), eq(schema.dham.isActive, true)));
  return !!d?.a;
}
