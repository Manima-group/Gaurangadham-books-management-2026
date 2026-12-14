import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppUser } from "./session";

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

/** Everything the event page needs: stalls, who is on each now, the full history and who is not on any stall. */
export async function eventBoard(e: BookEvent) {
  const [stalls, members, people] = await Promise.all([
    db.select().from(schema.eventStall).where(eq(schema.eventStall.eventId, e.id)).orderBy(schema.eventStall.isClosed, schema.eventStall.id),
    db.execute(sql`
      select m.id, m.stall_id, m.user_id, u.name, u.phone, m.added_at, m.removed_at, a.name as added_by_name
      from event_stall_member m join "user" u on u.id = m.user_id left join "user" a on a.id = m.added_by
      where m.event_id = ${e.id} order by m.added_at`) as unknown as Promise<MemberRow[]>,
    eligiblePeople(e.dhamId),
  ]);
  const current = members.filter((m) => !m.removed_at);
  const onStall = new Map(current.map((m) => [m.user_id, m.stall_id]));
  const teams = new Map<number, MemberRow[]>(stalls.map((s) => [s.id, []]));
  for (const m of current) teams.get(m.stall_id)?.push(m);
  for (const t of teams.values()) t.sort((a, z) => a.name.localeCompare(z.name));
  const notAssigned = people.filter((p) => !onStall.has(p.id));
  return { stalls, teams, members, current, onStall, people, notAssigned };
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
