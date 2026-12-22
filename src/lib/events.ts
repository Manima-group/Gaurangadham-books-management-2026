import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppUser } from "./session";
import { fmtDate } from "./format";

/**
 * Event Stalls: an event (festival, big site) of one Dham with any number of stalls,
 * a team of devotees on each stall and one in-charge.
 * Everything here works only while the Dham's switch (dham.event_stalls_enabled) is ON.
 * Phase 1 = events, stalls, teams. Nothing here moves books or money.
 */

export type BookEvent = typeof schema.bookEvent.$inferSelect;
export type EventStall = typeof schema.eventStall.$inferSelect;
export type EventPhase = "upcoming" | "running" | "past" | "finished";

export const OFF_MESSAGE = "Event Stalls is turned off for this Dham.";

/** Upcoming / Running / Past by its dates (IST), or Finished when the Sevak ended it. */
export function eventPhase(e: Pick<BookEvent, "status" | "startDate" | "endDate">, today: string): EventPhase {
  if (e.status === "finished") return "finished";
  if (today < e.startDate) return "upcoming";
  if (today > e.endDate) return "past";
  return "running";
}

export const PHASE: Record<EventPhase, { label: string; tone: "blue" | "green" | "gray" | "amber" }> = {
  upcoming: { label: "Upcoming", tone: "blue" },
  running: { label: "Running", tone: "green" },
  past: { label: "Dates over", tone: "amber" },
  finished: { label: "Finished", tone: "gray" },
};

export async function eventStallsOn(dhamId: number | null | undefined) {
  if (!dhamId) return false;
  const [d] = await db.select({ on: schema.dham.eventStallsEnabled }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  return !!d?.on;
}

/** Dhams where Event Stalls is ON (Chakra Sevak's Dham picker). */
export async function enabledDhams() {
  return db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham)
    .where(and(eq(schema.dham.eventStallsEnabled, true), eq(schema.dham.isActive, true))).orderBy(schema.dham.name);
}

/** Creates events and stalls, puts devotees on stalls: Sector Sevak / Co-Sevak of the Dham, or a Chakra Sevak. */
export const canManageEventsOf = (u: AppUser, dhamId: number) => u.role === "admin" || (u.role === "manager" && u.dhamId === dhamId);

export async function loadEvent(id: number) {
  if (!Number.isInteger(id)) return undefined;
  const [e] = await db.select().from(schema.bookEvent).where(eq(schema.bookEvent.id, id));
  return e;
}

/** Is this person on (or was on) any stall of the event? */
export async function wasOnEvent(eventId: number, userId: string) {
  const [r] = await db.select({ id: schema.eventStallMember.id }).from(schema.eventStallMember)
    .where(and(eq(schema.eventStallMember.eventId, eventId), eq(schema.eventStallMember.userId, userId))).limit(1);
  return !!r;
}

export async function canViewEvent(u: AppUser, e: BookEvent) {
  if (canManageEventsOf(u, e.dhamId)) return true;
  return u.role === "devotee" && u.dhamId === e.dhamId && (await wasOnEvent(e.id, u.id));
}

/** Events this person sees, newest first, with stall and team counts. */
export async function eventsFor(u: AppUser) {
  const scope =
    u.role === "admin" ? sql`d.event_stalls_enabled`
    : u.role === "manager" ? sql`e.dham_id = ${u.dhamId ?? -1}`
    : sql`e.dham_id = ${u.dhamId ?? -1} and exists (select 1 from event_stall_member m where m.event_id = e.id and m.user_id = ${u.id})`;
  return (await db.execute(sql`
    select e.id, e.name, e.place, e.start_date, e.end_date, e.status, e.dham_id, d.name as dham,
      (select count(*) from event_stall s where s.event_id = e.id and not s.is_closed)::int as stalls,
      (select count(*) from event_stall_member m where m.event_id = e.id and m.removed_at is null)::int as people
    from book_event e join dham d on d.id = e.dham_id
    where ${scope}
    order by e.start_date desc, e.id desc`)) as unknown as {
    id: number; name: string; place: string | null; start_date: string; end_date: string; status: "active" | "finished"; dham_id: number; dham: string; stalls: number; people: number;
  }[];
}

export type Person = { id: string; name: string; phone: string | null; role: string; isCoSevak: boolean };

/** People of a Dham who can be put on a stall: approved, active, Book Distribution ON (Sevaks always). */
export async function eligiblePeople(dhamId: number): Promise<Person[]> {
  const r = (await db.execute(sql`
    select u.id, u.name, u.phone, u.role, u.is_co_sevak from "user" u
    where u.dham_id = ${dhamId} and u.is_active and u.approval_status = 'approved'
      and (u.role = 'manager' or (u.role = 'devotee' and u.can_distribute_books))
    order by u.name`)) as unknown as { id: string; name: string; phone: string | null; role: string; is_co_sevak: boolean }[];
  return r.map((x) => ({ id: x.id, name: x.name, phone: x.phone, role: x.role, isCoSevak: !!x.is_co_sevak }));
}

export type MemberRow = {
  id: number; stall_id: number; user_id: string; name: string; phone: string | null;
  added_at: string; removed_at: string | null; added_by_name: string | null;
};

export type GuestRow = { id: number; stall_id: number; name: string; phone: string | null; added_at: string; removed_at: string | null; added_by_name: string | null };

/** Everything the event page needs: stalls, who is on each now, the full history and who is not on any stall. */
export async function eventBoard(e: BookEvent) {
  const [stalls, members, people, guestRows] = await Promise.all([
    db.select().from(schema.eventStall).where(eq(schema.eventStall.eventId, e.id)).orderBy(schema.eventStall.isClosed, schema.eventStall.id),
    db.execute(sql`
      select m.id, m.stall_id, m.user_id, u.name, u.phone, m.added_at, m.removed_at, a.name as added_by_name
      from event_stall_member m join "user" u on u.id = m.user_id left join "user" a on a.id = m.added_by
      where m.event_id = ${e.id} order by m.added_at`) as unknown as Promise<MemberRow[]>,
    eligiblePeople(e.dhamId),
    db.execute(sql`
      select g.id, g.stall_id, g.name, g.phone, g.added_at, g.removed_at, a.name as added_by_name
      from event_stall_guest g left join "user" a on a.id = g.added_by
      where g.event_id = ${e.id} order by g.added_at`) as unknown as Promise<GuestRow[]>,
  ]);
  const guests = guestRows.filter((g) => !g.removed_at);
  const guestTeams = new Map<number, GuestRow[]>(stalls.map((s) => [s.id, []]));
  for (const g of guests) guestTeams.get(g.stall_id)?.push(g);
  const current = members.filter((m) => !m.removed_at);
  const onStall = new Map(current.map((m) => [m.user_id, m.stall_id]));
  const teams = new Map<number, MemberRow[]>(stalls.map((s) => [s.id, []]));
  for (const m of current) teams.get(m.stall_id)?.push(m);
  for (const t of teams.values()) t.sort((a, z) => a.name.localeCompare(z.name));
  const notAssigned = people.filter((p) => !onStall.has(p.id));
  return { stalls, teams, members, current, onStall, people, notAssigned, guests, guestRows, guestTeams };
}

/** Every stall a person was on, across all events (newest first). */
export async function stallHistory(userId: string, eventId?: number) {
  return (await db.execute(sql`
    select m.id, m.added_at, m.removed_at, e.id as event_id, e.name as event, e.start_date, e.end_date, e.status,
      s.id as stall_id, s.name as stall, s.place_note, s.in_charge_id, ic.name as in_charge, (s.in_charge_id = m.user_id and m.removed_at is null) as is_in_charge
    from event_stall_member m
    join book_event e on e.id = m.event_id
    join event_stall s on s.id = m.stall_id
    left join "user" ic on ic.id = s.in_charge_id
    where m.user_id = ${userId} ${eventId ? sql`and m.event_id = ${eventId}` : sql``}
    order by e.start_date desc, m.added_at desc`)) as unknown as {
    id: number; added_at: string; removed_at: string | null; event_id: number; event: string; start_date: string; end_date: string; status: "active" | "finished";
    stall_id: number; stall: string; place_note: string | null; in_charge_id: string | null; in_charge: string | null; is_in_charge: boolean;
  }[];
}

/* ------------------------------------------------------------------ */
/* Phase 2: stall days — books given, Quick Sell, day close             */
/* ------------------------------------------------------------------ */

export type StallDay = typeof schema.eventStallDay.$inferSelect;
export const dayRef = (id: number) => `ES-${String(id).padStart(5, "0")}`;
export const holderLabel = (h: string, names: Map<string, string>) => (h.startsWith("dham:") ? "Dham store" : names.get(h.slice(8)) ?? "Devotee");

/** The stall's open day, if any (at most one). */
export async function openDayOf(stallId: number, exec: { select: typeof db.select } = db) {
  const [d] = await exec.select().from(schema.eventStallDay).where(and(eq(schema.eventStallDay.stallId, stallId), eq(schema.eventStallDay.status, "open")));
  return d;
}

export type DayBook = {
  bookId: number; title: string; language: string; price: number; official: number;
  fromDham: number; fromDevotees: number; given: number; sold: number; left: number;
  byHolder: { holder: string; qty: number }[];
};

/** Books of a stall day: given (Dham shelf + devotees), sold (net of undos), left. Price = the Dham's selling price. */
export async function dayBooks(dayId: number, dhamId: number): Promise<DayBook[]> {
  const rows = (await db.execute(sql`
    select i.book_id, i.holder, sum(i.qty)::int as qty, b.title, b.language, b.price_paise,
      (select p.price_paise from dham_book_price p join dham dd on dd.id = p.dham_id and dd.own_prices_allowed where p.dham_id = ${dhamId} and p.book_id = i.book_id) as dham_price
    from event_stall_issue i join book b on b.id = i.book_id
    where i.day_id = ${dayId}
    group by i.book_id, i.holder, b.title, b.language, b.price_paise
    order by b.title, b.language, i.holder`)) as unknown as { book_id: number; holder: string; qty: number; title: string; language: string; price_paise: number; dham_price: number | null }[];
  const sold = (await db.execute(sql`
    select book_id, sum(qty)::int as qty from event_stall_sale_line where day_id = ${dayId} group by book_id`)) as unknown as { book_id: number; qty: number }[];
  const soldOf = new Map(sold.map((s) => [Number(s.book_id), Number(s.qty)]));
  const out = new Map<number, DayBook>();
  for (const r of rows) {
    const id = Number(r.book_id);
    const official = Number(r.price_paise);
    const dp = r.dham_price == null ? null : Number(r.dham_price);
    const b = out.get(id) ?? { bookId: id, title: r.title, language: r.language, price: dp != null && dp > official ? dp : official, official, fromDham: 0, fromDevotees: 0, given: 0, sold: 0, left: 0, byHolder: [] };
    const q = Number(r.qty);
    if (r.holder.startsWith("dham:")) b.fromDham += q;
    else b.fromDevotees += q;
    b.given += q;
    b.byHolder.push({ holder: r.holder, qty: q });
    out.set(id, b);
  }
  for (const b of out.values()) {
    b.sold = soldOf.get(b.bookId) ?? 0;
    b.left = b.given - b.sold;
    // Dham shelf first, then devotees by name order of holder id (stable).
    b.byHolder.sort((a, z) => Number(z.holder.startsWith("dham:")) - Number(a.holder.startsWith("dham:")) || a.holder.localeCompare(z.holder));
  }
  return [...out.values()];
}

export async function daySales(dayId: number) {
  return (await db.execute(sql`
    select s.id, s.created_at, s.mode, s.total_paise, s.cash_paise, s.upi_paise, s.reversal_of, s.reversed_by, s.note,
      s.operator_id, op.name as operator, s.recipient_id, rc.name as recipient,
      (select string_agg(abs(l.qty) || ' × ' || b.title || ' (' || b.language || ')', ', ' order by b.title) from event_stall_sale_line l join book b on b.id = l.book_id where l.sale_id = s.id) as books,
      (select sum(l.qty) from event_stall_sale_line l where l.sale_id = s.id)::int as copies
    from event_stall_sale s join "user" op on op.id = s.operator_id join "user" rc on rc.id = s.recipient_id
    where s.day_id = ${dayId} order by s.created_at desc, s.id desc`)) as unknown as {
    id: number; created_at: string; mode: "cash" | "upi" | "split"; total_paise: number; cash_paise: number; upi_paise: number; reversal_of: number | null; reversed_by: number | null; note: string | null;
    operator_id: string; operator: string; recipient_id: string; recipient: string; books: string | null; copies: number;
  }[];
}

/** Every day of a stall (newest first) with its totals. */
export async function stallDays(stallId: number) {
  return (await db.execute(sql`
    select d.id, d.day, d.status, d.closed_at, d.note, ic.name as in_charge, cb.name as closed_by,
      coalesce((select sum(qty) from event_stall_issue i where i.day_id = d.id), 0)::int as given,
      coalesce((select sum(qty) from event_stall_sale_line l where l.day_id = d.id), 0)::int as sold,
      coalesce((select sum(total_paise) from event_stall_sale s where s.day_id = d.id), 0)::bigint as money,
      coalesce((select sum(missing) from event_stall_close_line c where c.day_id = d.id), 0)::int as missing,
      coalesce((select sum(amount_paise) from money_submission ms where ms.event_stall_day_id = d.id and ms.status = 'received'), 0)::bigint as handed,
      coalesce((select sum(amount_paise) from money_submission ms where ms.event_stall_day_id = d.id and ms.status = 'submitted'), 0)::bigint as handing
    from event_stall_day d left join "user" ic on ic.id = d.in_charge_id left join "user" cb on cb.id = d.closed_by
    where d.stall_id = ${stallId} order by d.day desc, d.id desc`)) as unknown as {
    id: number; day: string; status: "open" | "closed"; closed_at: string | null; note: string | null; in_charge: string | null; closed_by: string | null;
    given: number; sold: number; money: string; missing: number; handed: string; handing: string;
  }[];
}

/**
 * Money state of a stall day: "settled" once the day is closed and money handed over for it
 * (Submit Money "for an event stall", confirmed received by a Sevak) covers all its sales.
 */
export function dayMoneyState(d: { status: string; money: string | number; handed: string | number; handing: string | number }) {
  const money = Number(d.money), handed = Number(d.handed), handing = Number(d.handing);
  if (money <= 0) return { settled: false, label: "No money", tone: "gray" as const, left: 0 };
  if (d.status === "closed" && handed >= money) return { settled: true, label: "Settled", tone: "green" as const, left: 0 };
  const left = Math.max(money - handed, 0);
  return { settled: false, label: handing > 0 ? "Money being confirmed" : "Money to hand over", tone: "amber" as const, left, handing };
}

/** Labels "Stall · date" for stall days (money lists). */
export async function dayLabels(ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const r = await db.select({ id: schema.eventStallDay.id, day: schema.eventStallDay.day, stall: schema.eventStall.name })
    .from(schema.eventStallDay).innerJoin(schema.eventStall, eq(schema.eventStall.id, schema.eventStallDay.stallId))
    .where(inArray(schema.eventStallDay.id, ids));
  return new Map(r.map((x) => [x.id, `${x.stall} · ${fmtDate(x.day)}`]));
}

/** Event stall days where this person received money, and what is still to hand over for each (newest first). */
export async function myEventDaysWithMoney(userId: string) {
  const r = (await db.execute(sql`
    select d.id, d.day, s.name as stall, e.name as event,
      coalesce(sum(es.total_paise), 0)::bigint as received,
      coalesce((select sum(ms.amount_paise) from money_submission ms where ms.devotee_id = ${userId} and ms.event_stall_day_id = d.id and ms.status <> 'disputed'), 0)::bigint as handed
    from event_stall_sale es
    join event_stall_day d on d.id = es.day_id
    join event_stall s on s.id = d.stall_id
    join book_event e on e.id = d.event_id
    where es.recipient_id = ${userId}
    group by d.id, d.day, s.name, e.name
    having coalesce(sum(es.total_paise), 0) > 0
    order by d.day desc, d.id desc`)) as unknown as { id: number; day: string; stall: string; event: string; received: string; handed: string }[];
  return r.map((x) => ({ id: Number(x.id), day: x.day, stall: x.stall, event: x.event, received: Number(x.received), handed: Number(x.handed), left: Math.max(Number(x.received) - Number(x.handed), 0) }));
}

/**
 * One total for the whole event (shared stalls): every stall, every day.
 * Sold and money count undos (negative lines). Today = stall days of today. "On the stalls now" = given − sold on open days.
 */
export async function eventTotals(eventId: number, today: string) {
  const [r] = (await db.execute(sql`
    select
      coalesce((select sum(l.qty) from event_stall_sale_line l join event_stall_day d on d.id = l.day_id where d.event_id = ${eventId}), 0)::int as sold,
      coalesce((select sum(s.total_paise) from event_stall_sale s join event_stall_day d on d.id = s.day_id where d.event_id = ${eventId}), 0)::bigint as money,
      coalesce((select sum(l.qty) from event_stall_sale_line l join event_stall_day d on d.id = l.day_id where d.event_id = ${eventId} and d.day = ${today}), 0)::int as sold_today,
      coalesce((select sum(s.total_paise) from event_stall_sale s join event_stall_day d on d.id = s.day_id where d.event_id = ${eventId} and d.day = ${today}), 0)::bigint as money_today,
      coalesce((select sum(i.qty) from event_stall_issue i join event_stall_day d on d.id = i.day_id where d.event_id = ${eventId} and d.status = 'open'), 0)::int
        - coalesce((select sum(l.qty) from event_stall_sale_line l join event_stall_day d on d.id = l.day_id where d.event_id = ${eventId} and d.status = 'open'), 0)::int as on_stalls,
      (select count(distinct d.stall_id) from event_stall_day d where d.event_id = ${eventId}) as stalls_used`)) as unknown as
    { sold: number; money: string; sold_today: number; money_today: string; on_stalls: number; stalls_used: number }[];
  return { sold: Number(r.sold), money: Number(r.money), soldToday: Number(r.sold_today), moneyToday: Number(r.money_today), onStalls: Number(r.on_stalls), stallsUsed: Number(r.stalls_used) };
}

/** Open-day totals for every stall of an event (event page cards). */
export async function openDayTotals(eventId: number) {
  const r = (await db.execute(sql`
    select d.stall_id, d.id, d.day,
      coalesce((select sum(qty) from event_stall_issue i where i.day_id = d.id), 0)::int as given,
      coalesce((select sum(qty) from event_stall_sale_line l where l.day_id = d.id), 0)::int as sold,
      coalesce((select sum(total_paise) from event_stall_sale s where s.day_id = d.id), 0)::bigint as money
    from event_stall_day d where d.event_id = ${eventId} and d.status = 'open'`)) as unknown as { stall_id: number; id: number; day: string; given: number; sold: number; money: string }[];
  return new Map(r.map((x) => [Number(x.stall_id), { dayId: Number(x.id), day: x.day, given: Number(x.given), sold: Number(x.sold), left: Number(x.given) - Number(x.sold), money: Number(x.money) }]));
}

/** Is this person on the stall now? */
export async function isOnStall(stallId: number, userId: string, exec: { select: typeof db.select } = db) {
  const [m] = await exec.select({ id: schema.eventStallMember.id }).from(schema.eventStallMember)
    .where(and(eq(schema.eventStallMember.stallId, stallId), eq(schema.eventStallMember.userId, userId), isNull(schema.eventStallMember.removedAt)));
  return !!m;
}

/** Copies a Dham shelf has kept aside for open stall days (the "At event stalls" line). */
export async function atEventStalls(dhamId: number | null) {
  const r = (await db.execute(sql`
    select coalesce(sum(i.qty), 0)::int as qty
    from event_stall_issue i join event_stall_day d on d.id = i.day_id
    where d.status = 'open' and i.holder like 'dham:%' ${dhamId != null ? sql`and d.dham_id = ${dhamId}` : sql``}`)) as unknown as { qty: number }[];
  return Number(r[0]?.qty ?? 0);
}
