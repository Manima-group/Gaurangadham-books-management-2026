import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { moneySplit } from "@/lib/dham-prices";
import { db, schema } from "@/db";

/** Temple Store → Dham sends. Books join the Dham only when its Sector Sevak accepts. */
export const refTsd = (id: number) => `TSD-${String(id).padStart(5, "0")}`;

export const SEND_STATUS = {
  on_the_way: { label: "Waiting for the Dham to accept", tone: "amber" as const },
  received: { label: "Accepted by the Dham", tone: "green" as const },
  partly_received: { label: "Accepted with differences", tone: "red" as const },
  cancelled: { label: "Cancelled", tone: "gray" as const },
};

export type SendRow = Awaited<ReturnType<typeof templeSends>>[number];

/** Sends with their lines. dhamId null = every Dham. */
export async function templeSends(f: { dhamId?: number | null; status?: string; limit?: number } = {}) {
  const t = schema.templeSend;
  const c: SQL[] = [];
  if (f.dhamId != null) c.push(eq(t.dhamId, f.dhamId));
  if (f.status === "done") c.push(inArray(t.status, ["received", "partly_received"]));
  else if (f.status) c.push(eq(t.status, f.status as "on_the_way"));
  const rows = await db.select({ s: t, dham: schema.dham.name, by: schema.user.name }).from(t)
    .innerJoin(schema.dham, eq(schema.dham.id, t.dhamId))
    .leftJoin(schema.user, eq(schema.user.id, t.sentBy))
    .where(c.length ? and(...c) : undefined)
    .orderBy(desc(t.sendDate), desc(t.id))
    .limit(f.limit ?? 300);
  const ids = rows.map((r) => r.s.id);
  const lines = ids.length
    ? await db.select({ l: schema.templeSendLine, title: schema.book.title, language: schema.book.language })
        .from(schema.templeSendLine).innerJoin(schema.book, eq(schema.book.id, schema.templeSendLine.bookId))
        .where(inArray(schema.templeSendLine.sendId, ids)).orderBy(schema.book.title)
    : [];
  return rows.map(({ s, dham, by }) => {
    const ls = lines.filter((l) => l.l.sendId === s.id).map((l) => ({ ...l.l, title: l.title, language: l.language }));
    const sent = ls.reduce((a, l) => a + l.qtySent, 0);
    const received = ls.reduce((a, l) => a + l.qtyReceived, 0);
    return { ...s, dham, by, lines: ls, sent, received, value: ls.reduce((a, l) => a + l.qtySent * l.pricePaise, 0), acceptedValue: ls.reduce((a, l) => a + l.qtyReceived * l.pricePaise, 0) };
  });
}

export function sendTotals(ss: SendRow[]) {
  const live = ss.filter((s) => s.status !== "cancelled");
  const way = live.filter((s) => s.status === "on_the_way");
  const done = live.filter((s) => s.status !== "on_the_way");
  return {
    sends: live.length,
    wayCount: way.length,
    way: way.reduce((a, s) => a + s.sent, 0),
    accepted: done.reduce((a, s) => a + s.received, 0),
    value: done.reduce((a, s) => a + s.acceptedValue, 0),
    diffs: live.filter((s) => s.status === "partly_received").length,
  };
}

/**
 * Temple Store account per Dham: books accepted from sends, given back (confirmed), sold (copies of send lots
 * in daily reports / stall days), money due at official prices, paid to the Temple Store Sevak, balance.
 */
export async function templeAccounts(dhamId?: number | null) {
  const dh = dhamId != null ? sql`and x.dham_id = ${dhamId}` : sql``;
  const [split, acc, ret, paid, sold] = await Promise.all([
    moneySplit({ dhamId: dhamId ?? null }),
    db.execute(sql`select x.dham_id, d.name, coalesce(sum(l.qty_received),0)::int qty, coalesce(sum(l.qty_received * l.price_paise),0)::bigint value
      from temple_send x join temple_send_line l on l.send_id = x.id join dham d on d.id = x.dham_id
      where x.status in ('received','partly_received') ${dh} group by x.dham_id, d.name`),
    db.execute(sql`select x.dham_id, coalesce(sum(l.qty_received),0)::int qty,
        coalesce(sum(case when x.status = 'on_the_way' then l.qty_sent else 0 end),0)::int way
      from dham_return x join dham_return_line l on l.return_id = x.id
      where x.target = 'temple' ${dh} group by x.dham_id`),
    db.execute(sql`select x.dham_id, coalesce(sum(x.cash_paise + x.upi_paise),0)::bigint amount from temple_payment x where true ${dh} group by x.dham_id`),
    db.execute(sql`select coalesce(r.dham_id, sd.dham_id) dham_id, coalesce(sum(m.qty),0)::int qty
      from stock_movement m join stock_lot lot on lot.id = m.lot_id and lot.temple_send_id is not null
      left join daily_report r on r.id = m.report_id left join event_stall_day sd on sd.id = m.event_stall_day_id
      where m.kind = 'sold' and m.reversed_by is null group by 1`),
  ]);
  type R = Record<string, unknown>;
  const by = (rows: unknown, k = "dham_id") => new Map((rows as R[]).map((r) => [Number(r[k]), r]));
  const A = by(acc), Rt = by(ret), P = by(paid), S = by(sold);
  const due = new Map(split.byDham.map((d) => [Number(d.dhamId), d.toTemple]));
  const ids = new Set<number>([...A.keys(), ...Rt.keys(), ...P.keys(), ...due.keys()].filter((id) => dhamId == null || id === dhamId));
  const names = new Map((acc as unknown as R[]).map((r) => [Number(r.dham_id), String(r.name)]));
  if ([...ids].some((id) => !names.has(id))) {
    const ds = await db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham);
    for (const d of ds) if (!names.has(d.id)) names.set(d.id, d.name);
  }
  const rows = [...ids].map((id) => {
    const accepted = Number(A.get(id)?.qty ?? 0), returned = Number(Rt.get(id)?.qty ?? 0), returning = Number(Rt.get(id)?.way ?? 0);
    const soldQty = Number(S.get(id)?.qty ?? 0), d = due.get(id) ?? 0, p = Number(P.get(id)?.amount ?? 0);
    return { dhamId: id, dham: names.get(id) ?? "—", accepted, acceptedValue: Number(A.get(id)?.value ?? 0), returned, returning, sold: soldQty,
      left: Math.max(accepted - returned - returning - soldQty, 0), due: d, paid: p, balance: d - p };
  }).filter((r) => r.accepted || r.returned || r.due || r.paid).sort((a, b) => a.dham.localeCompare(b.dham));
  const total = rows.reduce((a, r) => ({ accepted: a.accepted + r.accepted, returned: a.returned + r.returned, sold: a.sold + r.sold, left: a.left + r.left, due: a.due + r.due, paid: a.paid + r.paid, balance: a.balance + r.balance }),
    { accepted: 0, returned: 0, sold: 0, left: 0, due: 0, paid: 0, balance: 0 });
  return { rows, total };
}

export async function templePayments(dhamId?: number | null) {
  const p = schema.templePayment;
  return db.select({ p, dham: schema.dham.name, by: schema.user.name }).from(p)
    .innerJoin(schema.dham, eq(schema.dham.id, p.dhamId)).leftJoin(schema.user, eq(schema.user.id, p.receivedBy))
    .where(dhamId != null ? eq(p.dhamId, dhamId) : undefined).orderBy(desc(p.payDate), desc(p.id)).limit(200);
}
