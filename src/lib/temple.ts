import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayIST } from "./format";

/**
 * Temple sale ("At the temple"): a person takes books from the Temple Store, sells them at the temple,
 * gives the rest back and settles the money there. Behind three switches, all OFF by default:
 * organization.temple_sales_enabled (Chakra Sevak) + dham.temple_sales_enabled (Chakra Sevak) + user.can_temple_sale.
 *
 * Stock: copies are held by the visit (holder tv:<id>), never by the devotee or the Dham, so Dham stock, daily reports,
 * transfers and stalls never see them. Movements carry temple_visit_id and no dham/devotee id (Day Closing stays as it is).
 * Money: settled at the temple, so it is never part of a devotee's money to submit or a Dham's hand back.
 * Counting: TEMPLE_LINES adds the books sold to devotee, Dham, Sankalp and WhatsApp book totals.
 */

export const TV = (id: number) => `tv:${id}`;
export const TEMPLE_HOLDER = "temple";
export const refTv = (id: number) => `TS-${String(id).padStart(5, "0")}`;

/** Books sold at the temple, one row per visit line (settled or confirmed visits only). Same columns as EVENT_LINES where they overlap. */
export const TEMPLE_LINES = sql`(select v.dham_id, v.devotee_id, v.visit_date as sale_date, v.id as visit_id, l.book_id, b.size,
    l.sold_qty as qty, (l.sold_qty * l.price_paise) as amount_paise
  from temple_visit_line l join temple_visit v on v.id = l.visit_id join book b on b.id = l.book_id
  where v.status in ('settled','confirmed') and l.sold_qty > 0)`;

export const VISIT_STATUS = {
  open: { label: "Books with the person", tone: "amber" as const },
  settled: { label: "Waiting for Temple Store Sevak", tone: "blue" as const },
  confirmed: { label: "Settled with the Temple Store", tone: "green" as const },
  cancelled: { label: "Cancelled", tone: "gray" as const },
};

export async function templeSettings() {
  const [o] = await db.select({ on: schema.organization.templeSalesEnabled, sameDay: schema.organization.templeSameDaySettle }).from(schema.organization).limit(1);
  return { on: !!o?.on, sameDay: o ? o.sameDay : true };
}

export type VisitRow = Awaited<ReturnType<typeof visits>>[number];

/** Visits with their lines and totals. Scope: one person, one Dham, or all (null). */
export async function visits(f: { devoteeId?: string; dhamId?: number | null; status?: string; from?: string; to?: string; limit?: number }) {
  const v = schema.templeVisit;
  const c = [];
  if (f.devoteeId) c.push(eq(v.devoteeId, f.devoteeId));
  if (f.dhamId != null) c.push(eq(v.dhamId, f.dhamId));
  if (f.status === "unsettled") c.push(inArray(v.status, ["open", "settled"]));
  else if (f.status) c.push(eq(v.status, f.status as "open"));
  if (f.from) c.push(sql`${v.visitDate} >= ${f.from}`);
  if (f.to) c.push(sql`${v.visitDate} <= ${f.to}`);
  const rows = await db
    .select({ v, name: schema.user.name, phone: schema.user.phone, dham: schema.dham.name })
    .from(v)
    .innerJoin(schema.user, eq(schema.user.id, v.devoteeId))
    .innerJoin(schema.dham, eq(schema.dham.id, v.dhamId))
    .where(c.length ? and(...c) : undefined)
    .orderBy(desc(v.visitDate), desc(v.id))
    .limit(f.limit ?? 300);
  const ids = rows.map((r) => r.v.id);
  const lines = ids.length
    ? await db
        .select({ l: schema.templeVisitLine, title: schema.book.title, language: schema.book.language })
        .from(schema.templeVisitLine)
        .innerJoin(schema.book, eq(schema.book.id, schema.templeVisitLine.bookId))
        .where(inArray(schema.templeVisitLine.visitId, ids))
        .orderBy(schema.book.title)
    : [];
  const today = todayIST();
  return rows.map(({ v: x, name, phone, dham }) => {
    const ls = lines.filter((l) => l.l.visitId === x.id).map((l) => ({ ...l.l, title: l.title, language: l.language }));
    const taken = ls.reduce((a, l) => a + l.takenQty, 0);
    const returned = ls.reduce((a, l) => a + l.returnedQty, 0);
    const sold = ls.reduce((a, l) => a + l.soldQty, 0);
    const due = ls.reduce((a, l) => a + l.soldQty * l.pricePaise, 0);
    const paid = x.cashPaise + x.upiPaise;
    return {
      ...x, name, phone, dham, lines: ls, taken, returned, sold, due, paid,
      donation: Math.max(paid - due, 0),
      overdue: x.status === "open" && x.visitDate < today,
    };
  });
}

/** Totals for the tiles: taken, sold, returned, money settled, still open. */
export function totals(vs: VisitRow[]) {
  const live = vs.filter((v) => v.status !== "cancelled");
  const done = live.filter((v) => v.status !== "open");
  return {
    visits: live.length,
    taken: live.reduce((a, v) => a + v.taken, 0),
    sold: done.reduce((a, v) => a + v.sold, 0),
    returned: done.reduce((a, v) => a + v.returned, 0),
    money: done.reduce((a, v) => a + v.paid, 0),
    open: live.filter((v) => v.status === "open").length,
    toConfirm: live.filter((v) => v.status === "settled").length,
    overdue: live.filter((v) => v.overdue).length,
  };
}

/** Books sold at the temple in a scope and period (for "Dham sales X · At the temple Y" lines). */
export async function templeSold(f: { dhamId?: number | null; devoteeId?: string; from?: string; to?: string }) {
  const c = [sql`true`];
  if (f.dhamId != null) c.push(sql`t.dham_id = ${f.dhamId}`);
  if (f.devoteeId) c.push(sql`t.devotee_id = ${f.devoteeId}`);
  if (f.from) c.push(sql`t.sale_date >= ${f.from}`);
  if (f.to) c.push(sql`t.sale_date <= ${f.to}`);
  const [r] = (await db.execute(sql`select coalesce(sum(t.qty),0)::int qty, coalesce(sum(t.amount_paise),0)::bigint amount from ${TEMPLE_LINES} t where ${sql.join(c, sql` and `)}`)) as unknown as { qty: number; amount: string }[];
  return { qty: Number(r?.qty ?? 0), amount: Number(r?.amount ?? 0) };
}

/** People who confirm Temple sales: Temple Store Sevaks + Chakra Sevaks. */
export async function templeConfirmers() {
  const r = await db.select({ id: schema.user.id }).from(schema.user)
    .where(and(eq(schema.user.isActive, true), sql`(${schema.user.role} = 'admin' or ${schema.user.isTempleStoreSevak})`));
  return r.map((x) => x.id);
}

/** People the Temple Store Sevak may give books to: Temple sale ON for the app, their Dham and themselves. */
export async function templePeople() {
  const rows = (await db.execute(sql`select u.id, u.name, u.phone, d.name as dham from "user" u join dham d on d.id = u.dham_id
    where u.is_active and u.approval_status = 'approved' and u.can_temple_sale and d.temple_sales_enabled
      and (u.role = 'manager' or (u.role = 'devotee' and u.can_distribute_books))
    order by u.name`)) as unknown as { id: string; name: string; phone: string | null; dham: string }[];
  return rows.map((r) => ({ id: r.id, label: r.name, sub: `${r.dham}${r.phone ? ` · ${r.phone}` : ""}`, search: `${r.phone ?? ""} ${r.dham}` }));
}
