"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { requireUser, type AppUser } from "@/lib/session";
import { logActivity, notify } from "@/lib/activity";
import { lockKey } from "@/lib/stock";
import { canManageEventsOf, eligiblePeople, eventStallsOn, loadEvent, OFF_MESSAGE, type BookEvent } from "@/lib/events";

/**
 * Event Stalls (phase 1): events, stalls and devotee teams. Only for a Dham with the switch ON,
 * only by that Dham's Sector Sevak / Co-Sevak or a Chakra Sevak. Nothing here moves books or money.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const path = (id: number) => `/events/${id}`;
const refresh = (id?: number) => {
  revalidatePath("/events");
  if (id) revalidatePath(path(id));
};

/** The event, if this person may change it and the Dham's switch is ON; else an error message. */
async function editableEvent(u: AppUser, eventId: number): Promise<{ e: BookEvent } | { error: ActionState }> {
  const e = await loadEvent(eventId);
  if (!e) return { error: fail("Event not found.") };
  if (!canManageEventsOf(u, e.dhamId)) return { error: fail("Only the Sector Sevak of this Dham (or a Chakra Sevak) can change this event.") };
  if (!(await eventStallsOn(e.dhamId))) return { error: fail(OFF_MESSAGE, "Ask your Chakra Sevak to turn it on in Dham Settings.") };
  if (e.status === "finished") return { error: fail("This event is finished.", "Open it again first if you need to change it.") };
  return { e };
}

async function stallOf(tx: Tx | typeof db, eventId: number, stallId: number) {
  const [s] = await tx.select().from(schema.eventStall).where(and(eq(schema.eventStall.id, stallId), eq(schema.eventStall.eventId, eventId)));
  return s;
}

/* ---------------- Events ---------------- */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Please choose the date.");
const EventSchema = z
  .object({
    name: z.string().trim().min(3, "Please give the event a name.").max(100, "Name is too long."),
    place: z.string().trim().max(160, "Place is too long.").optional(),
    startDate: date,
    endDate: date,
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "The last day can't be before the first day." });

export async function createEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const dhamId = u.role === "admin" ? Number(fd.get("dhamId")) : u.dhamId;
  if (!dhamId) return fail("Please choose the Dham.", undefined, { dhamId: "Choose a Dham" });
  if (!canManageEventsOf(u, dhamId)) return fail("You can create events only for your own Dham.");
  if (!(await eventStallsOn(dhamId))) return fail(OFF_MESSAGE, "Ask your Chakra Sevak to turn it on in Dham Settings.");
  const p = EventSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const [e] = await db.insert(schema.bookEvent).values({
    dhamId, name: p.data.name, place: p.data.place || null, startDate: p.data.startDate, endDate: p.data.endDate, sharedStalls: fd.get("stallKind") === "shared", createdBy: u.id,
  }).returning({ id: schema.bookEvent.id });
  await logActivity(u.id, `${u.name} created the event "${p.data.name}"`, { dhamId, entity: "book_event", entityId: e.id });
  refresh();
  redirect(`${path(e.id)}?created=1`);
}

export async function updateEvent(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const p = EventSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  await db.update(schema.bookEvent).set({ name: p.data.name, place: p.data.place || null, startDate: p.data.startDate, endDate: p.data.endDate, sharedStalls: fd.get("stallKind") === "shared" })
    .where(eq(schema.bookEvent.id, r.e.id));
  await logActivity(u.id, `${u.name} changed the event "${p.data.name}"`, { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
  refresh(r.e.id);
  return ok("Event saved.");
}

/** Finish (or open again). Finishing takes everyone off the stalls, so the history shows when each person left. */
export async function setEventFinished(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const e = await loadEvent(Number(fd.get("eventId")));
  if (!e) return fail("Event not found.");
  if (!canManageEventsOf(u, e.dhamId)) return fail("Only the Sector Sevak of this Dham (or a Chakra Sevak) can change this event.");
  if (!(await eventStallsOn(e.dhamId))) return fail(OFF_MESSAGE);
  const finish = fd.get("finish") === "1";
  await db.transaction(async (tx) => {
    await lockKey(tx, `event:${e.id}`);
    await tx.update(schema.bookEvent).set({ status: finish ? "finished" : "active" }).where(eq(schema.bookEvent.id, e.id));
    if (finish)
      await tx.update(schema.eventStallMember).set({ removedAt: new Date(), removedBy: u.id })
        .where(and(eq(schema.eventStallMember.eventId, e.id), isNull(schema.eventStallMember.removedAt)));
  });
  await logActivity(u.id, `${u.name} ${finish ? "finished" : "opened again"} the event "${e.name}"`, { dhamId: e.dhamId, entity: "book_event", entityId: e.id });
  refresh(e.id);
  return ok(finish ? "Event finished." : "Event opened again.", finish ? "Everyone was taken off the stalls. Their history is kept." : "Put devotees on the stalls again as needed.");
}

/* ---------------- Stalls ---------------- */

const StallSchema = z.object({
  name: z.string().trim().min(2, "Please give the stall a name.").max(80, "Name is too long."),
  placeNote: z.string().trim().max(160, "Place is too long.").optional(),
});

export async function addStall(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const p = StallSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const names = await db.select({ name: schema.eventStall.name }).from(schema.eventStall).where(eq(schema.eventStall.eventId, r.e.id));
  if (names.some((n) => n.name.trim().toLowerCase() === p.data.name.toLowerCase())) return fail("A stall with this name is already in this event.", undefined, { name: "Choose another name" });
  await db.insert(schema.eventStall).values({ eventId: r.e.id, dhamId: r.e.dhamId, name: p.data.name, placeNote: p.data.placeNote || null, createdBy: u.id });
  await logActivity(u.id, `${u.name} added the stall "${p.data.name}" to "${r.e.name}"`, { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
  refresh(r.e.id);
  return ok(`Stall "${p.data.name}" added.`, "Now put devotees on it and choose the in-charge.");
}

export async function updateStall(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const s = await stallOf(db, r.e.id, Number(fd.get("stallId")));
  if (!s) return fail("Stall not found.");
  const p = StallSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const names = await db.select({ id: schema.eventStall.id, name: schema.eventStall.name }).from(schema.eventStall).where(eq(schema.eventStall.eventId, r.e.id));
  if (names.some((n) => n.id !== s.id && n.name.trim().toLowerCase() === p.data.name.toLowerCase())) return fail("A stall with this name is already in this event.", undefined, { name: "Choose another name" });
  await db.update(schema.eventStall).set({ name: p.data.name, placeNote: p.data.placeNote || null }).where(eq(schema.eventStall.id, s.id));
  refresh(r.e.id);
  return ok("Stall saved.");
}

/** Close a stall for good (its team becomes "not on any stall"), or open it again. */
export async function setStallClosed(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const close = fd.get("close") === "1";
  const s = await db.transaction(async (tx) => {
    await lockKey(tx, `event:${r.e.id}`);
    const s = await stallOf(tx, r.e.id, Number(fd.get("stallId")));
    if (!s) return null;
    await tx.update(schema.eventStall).set({ isClosed: close, inChargeId: close ? null : s.inChargeId }).where(eq(schema.eventStall.id, s.id));
    if (close)
      await tx.update(schema.eventStallMember).set({ removedAt: new Date(), removedBy: u.id })
        .where(and(eq(schema.eventStallMember.stallId, s.id), isNull(schema.eventStallMember.removedAt)));
    return s;
  });
  if (!s) return fail("Stall not found.");
  await logActivity(u.id, `${u.name} ${close ? "closed" : "opened again"} the stall "${s.name}" (${r.e.name})`, { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
  refresh(r.e.id);
  return ok(close ? `"${s.name}" closed.` : `"${s.name}" is open again.`, close ? "Its devotees are now in the Not on any stall list." : undefined);
}

/* ---------------- Teams ---------------- */

/** Put one or more devotees on a stall. Someone already on another stall of this event is moved. */
export async function assignToStall(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const stallId = Number(fd.get("stallId"));
  const ids = [...new Set(fd.getAll("userId").map(String).filter(Boolean))];
  if (!stallId) return fail("Please choose a stall.", undefined, { stallId: "Choose a stall" });
  if (!ids.length) return fail("Please choose at least one devotee.");
  const allowed = new Map((await eligiblePeople(r.e.dhamId)).map((p) => [p.id, p]));
  const bad = ids.filter((id) => !allowed.has(id));
  if (bad.length) return fail("Some of the chosen people can't be put on a stall.", "Only approved people of this Dham with Book Distribution ON can be on a stall.");

  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `event:${r.e.id}`);
    const s = await stallOf(tx, r.e.id, stallId);
    if (!s || s.isClosed) return { error: "This stall is closed or not found." };
    const open = await tx.select().from(schema.eventStallMember)
      .where(and(eq(schema.eventStallMember.eventId, r.e.id), inArray(schema.eventStallMember.userId, ids), isNull(schema.eventStallMember.removedAt)));
    const already = open.filter((m) => m.stallId === stallId).map((m) => m.userId);
    const moving = open.filter((m) => m.stallId !== stallId);
    if (moving.length) {
      await tx.update(schema.eventStallMember).set({ removedAt: new Date(), removedBy: u.id }).where(inArray(schema.eventStallMember.id, moving.map((m) => m.id)));
      // Someone who was in charge of the stall they leave is no longer its in-charge.
      for (const m of moving)
        await tx.update(schema.eventStall).set({ inChargeId: null }).where(and(eq(schema.eventStall.id, m.stallId), eq(schema.eventStall.inChargeId, m.userId)));
    }
    const add = ids.filter((id) => !already.includes(id));
    if (add.length) await tx.insert(schema.eventStallMember).values(add.map((userId) => ({ eventId: r.e.id, stallId, userId, addedBy: u.id })));
    return { s, add, moved: moving.length, already: already.length };
  });
  if ("error" in res) return fail(res.error ?? "Could not save.");
  const names = res.add.map((id) => allowed.get(id)!.name);
  if (res.add.length) {
    await logActivity(u.id, `${u.name} put ${names.join(", ")} on the stall "${res.s.name}" (${r.e.name})`.slice(0, 1900), { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
    await notify(res.add, `You are on the stall "${res.s.name}"`, `${r.e.name}${r.e.place ? ` · ${r.e.place}` : ""}. Open Event Stalls to see your team.`, path(r.e.id));
  }
  refresh(r.e.id);
  if (!res.add.length) return ok(res.already === 1 ? "Already on this stall." : "They are already on this stall.");
  const who = res.add.length === 1 ? names[0] : `${res.add.length} devotees`;
  return ok(`${who} put on "${res.s.name}".`, res.moved ? `${res.moved} moved from another stall.` : undefined);
}

export async function removeFromStall(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const memberId = Number(fd.get("memberId"));
  const m = await db.transaction(async (tx) => {
    await lockKey(tx, `event:${r.e.id}`);
    const [m] = await tx.update(schema.eventStallMember).set({ removedAt: new Date(), removedBy: u.id })
      .where(and(eq(schema.eventStallMember.id, memberId), eq(schema.eventStallMember.eventId, r.e.id), isNull(schema.eventStallMember.removedAt)))
      .returning();
    if (m) await tx.update(schema.eventStall).set({ inChargeId: null }).where(and(eq(schema.eventStall.id, m.stallId), eq(schema.eventStall.inChargeId, m.userId)));
    return m;
  });
  if (!m) return fail("Already taken off this stall.");
  const [p] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, m.userId));
  await logActivity(u.id, `${u.name} took ${p?.name ?? "a devotee"} off a stall (${r.e.name})`, { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
  refresh(r.e.id);
  return ok(`${p?.name ?? "Devotee"} taken off the stall.`, "They are now in the Not on any stall list.");
}

/** Choose the stall's in-charge (must be on the stall). Empty = no in-charge. */
export async function setInCharge(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const userId = String(fd.get("userId") || "");
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `event:${r.e.id}`);
    const s = await stallOf(tx, r.e.id, Number(fd.get("stallId")));
    if (!s || s.isClosed) return { error: "This stall is closed or not found." };
    if (userId) {
      const [m] = await tx.select({ id: schema.eventStallMember.id }).from(schema.eventStallMember)
        .where(and(eq(schema.eventStallMember.stallId, s.id), eq(schema.eventStallMember.userId, userId), isNull(schema.eventStallMember.removedAt)));
      if (!m) return { error: "Put this devotee on the stall first." };
    }
    await tx.update(schema.eventStall).set({ inChargeId: userId || null }).where(eq(schema.eventStall.id, s.id));
    return { s };
  });
  if ("error" in res) return fail(res.error ?? "Could not save.");
  const [p] = userId ? await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, userId)) : [];
  await logActivity(u.id, userId ? `${u.name} made ${p?.name} in-charge of "${res.s.name}" (${r.e.name})` : `${u.name} cleared the in-charge of "${res.s.name}" (${r.e.name})`, { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
  if (userId) await notify([userId], `You are in-charge of "${res.s.name}"`, `${r.e.name}. Please look after the stall's team.`, path(r.e.id));
  refresh(r.e.id);
  return ok(userId ? `${p?.name} is now in-charge of "${res.s.name}".` : "In-charge cleared.");
}

/* ---------------- Helpers who are not registered ---------------- */

const GuestSchema = z.object({
  name: z.string().trim().min(2, "Please write the helper's name.").max(80, "Name is too long."),
  phone: z.string().trim().optional().transform((v) => (v ?? "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "")).refine((v) => v === "" || /^[6-9]\d{9}$/.test(v), "Enter a 10-digit mobile number, or leave it empty."),
});

/** Put a helper who is not registered on a stall (name + optional mobile). */
export async function addGuest(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const p = GuestSchema.safeParse({ name: fd.get("name") ?? "", phone: fd.get("phone") ?? "" });
  if (!p.success) return fromZod(p.error);
  const s = await stallOf(db, r.e.id, Number(fd.get("stallId")));
  if (!s || s.isClosed) return fail("This stall is closed or not found.");
  if (p.data.phone) {
    const [reg] = await db.select({ name: schema.user.name }).from(schema.user).where(and(eq(schema.user.phone, p.data.phone), eq(schema.user.dhamId, r.e.dhamId), eq(schema.user.isActive, true)));
    if (reg) return fail(`${reg.name} is registered with this mobile number.`, "Put them on the stall from the devotee list instead.", { phone: "Already registered" });
    const [dup] = await db.select({ id: schema.eventStallGuest.id }).from(schema.eventStallGuest)
      .where(and(eq(schema.eventStallGuest.eventId, r.e.id), eq(schema.eventStallGuest.phone, p.data.phone), isNull(schema.eventStallGuest.removedAt)));
    if (dup) return fail("A helper with this mobile number is already on a stall of this event.", undefined, { phone: "Already on a stall" });
  }
  await db.insert(schema.eventStallGuest).values({ eventId: r.e.id, stallId: s.id, name: p.data.name, phone: p.data.phone || null, addedBy: u.id });
  await logActivity(u.id, `${u.name} added helper ${p.data.name} (not registered) to "${s.name}" (${r.e.name})`, { dhamId: r.e.dhamId, entity: "book_event", entityId: r.e.id });
  refresh(r.e.id);
  return ok(`${p.data.name} added to "${s.name}".`, "Helpers who are not registered can't use the app, so a registered member records their sales.");
}

/** Take a helper off (to=0) or move them to another stall of the event (to=<stallId>). History is kept. */
export async function moveGuest(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const r = await editableEvent(u, Number(fd.get("eventId")));
  if ("error" in r) return r.error;
  const to = Number(fd.get("to") || 0);
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `event:${r.e.id}`);
    const [g] = await tx.update(schema.eventStallGuest).set({ removedAt: new Date(), removedBy: u.id })
      .where(and(eq(schema.eventStallGuest.id, Number(fd.get("guestId"))), eq(schema.eventStallGuest.eventId, r.e.id), isNull(schema.eventStallGuest.removedAt)))
      .returning();
    if (!g) return { error: "Already taken off." };
    if (to) {
      const s = await stallOf(tx, r.e.id, to);
      if (!s || s.isClosed) throw new Error("closed");
      await tx.insert(schema.eventStallGuest).values({ eventId: r.e.id, stallId: s.id, name: g.name, phone: g.phone, addedBy: u.id });
      return { g, s };
    }
    return { g };
  }).catch(() => ({ error: "That stall is closed or not found." }));
  if ("error" in res) return fail(res.error ?? "Could not save.");
  refresh(r.e.id);
  return ok("s" in res && res.s ? `${res.g.name} moved to "${res.s.name}".` : `${res.g.name} taken off the stall.`);
}
