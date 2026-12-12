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
  /** Official price × copies: goes back to the Central Store. */
  handBack: number;
  /** Dham price − official price, × copies: kept by the Sector Sevak. */
  dhamExtra: number;
};

/**
 * Where the money from sold books goes, per Dham: hand back (official) and Dham extra.
 * Donations (collected above the price) stay in extra-money.ts.
 */
export async function moneySplit(scope: { dhamId?: number | null }) {
  const where = [COUNTED];
  if (scope.dhamId != null) where.push(sql`r.dham_id = ${scope.dhamId}`);
  const rows = (await db.execute(sql`
    select r.dham_id as "dhamId", d.name as dham, coalesce(d.own_prices_allowed, false) as "ownPrices",
      coalesce(sum(l.sold_qty * l.price_paise), 0)::bigint as sales,
      coalesce(sum(l.sold_qty * coalesce(l.official_price_paise, l.price_paise)), 0)::bigint as "handBack"
    from daily_report_line l
    join daily_report r on r.id = l.report_id
    left join dham d on d.id = r.dham_id
    where ${sql.join(where, sql` and `)}
    group by r.dham_id, d.name, d.own_prices_allowed
    order by d.name`)) as unknown as { dhamId: number; dham: string | null; ownPrices: boolean; sales: string; handBack: string }[];
  const byDham = rows.map((r) => {
    const sales = Number(r.sales), handBack = Number(r.handBack);
    return { dhamId: r.dhamId, dham: r.dham ?? "—", ownPrices: !!r.ownPrices, sales, handBack, dhamExtra: sales - handBack };
  });
  const total: MoneySplit = byDham.reduce((a, r) => ({ sales: a.sales + r.sales, handBack: a.handBack + r.handBack, dhamExtra: a.dhamExtra + r.dhamExtra }), { sales: 0, handBack: 0, dhamExtra: 0 });
  return { total, byDham };
}

/** Book-wise: what each book owes back, for one Dham (Sector Sevak's Collected Money). */
export async function moneySplitByBook(dhamId: number) {
  const rows = (await db.execute(sql`
    select b.id, b.title, b.language,
      sum(l.sold_qty)::int as sold,
      coalesce(sum(l.sold_qty * l.price_paise), 0)::bigint as sales,
      coalesce(sum(l.sold_qty * coalesce(l.official_price_paise, l.price_paise)), 0)::bigint as "handBack"
    from daily_report_line l
    join daily_report r on r.id = l.report_id
    join book b on b.id = l.book_id
    where ${COUNTED} and r.dham_id = ${dhamId} and l.sold_qty > 0
    group by b.id, b.title, b.language
    order by sum(l.sold_qty * coalesce(l.official_price_paise, l.price_paise)) desc`)) as unknown as { id: number; title: string; language: string; sold: number; sales: string; handBack: string }[];
  return rows.map((r) => ({ ...r, sold: Number(r.sold), sales: Number(r.sales), handBack: Number(r.handBack), dhamExtra: Number(r.sales) - Number(r.handBack) }));
}

/** Is this Dham allowed own prices? (for actions) */
export async function ownPricesAllowed(dhamId: number) {
  const [d] = await db.select({ a: schema.dham.ownPricesAllowed }).from(schema.dham).where(and(eq(schema.dham.id, dhamId), eq(schema.dham.isActive, true)));
  return !!d?.a;
}
