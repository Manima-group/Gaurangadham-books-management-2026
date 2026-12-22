"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireUser, type AppUser } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { H, holderStock, lockHolders, lockKey, pendingReportedQty } from "@/lib/stock";
import { availableFor } from "@/lib/transfers";
import { insertMovements } from "@/lib/lots";
import { inr, num, todayIST, toPaise } from "@/lib/format";
import { allocateTitle } from "@/lib/stall-math";
import { canManageEventsOf, dayBooks, dayRef, eventPhase, eventStallsOn, isOnStall, loadEvent, OFF_MESSAGE, type BookEvent } from "@/lib/events";

/**
 * Event Stalls (phase 2): books on a stall day, Quick Sell, Undo, Close today.
 * Books given to a stall stay with their holder (Dham shelf or the devotee) in the ledger and are kept aside
 * (reservations) until the day is closed. Closing posts the sold and missing copies; the rest are simply free again.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const stallPath = (eventId: number, stallId: number) => `/events/${eventId}/stall/${stallId}`;
const refresh = (eventId: number, stallId: number) => {
  revalidatePath(`/events/${eventId}`);
  revalidatePath(stallPath(eventId, stallId));
  revalidatePath("/events");
};

type Ctx = { e: BookEvent; s: typeof schema.eventStall.$inferSelect; manager: boolean; member: boolean; inCharge: boolean };

/** Loads event + stall and who this person is for it. Refuses when the switch is OFF or the event is finished. */
async function context(u: AppUser, fd: FormData): Promise<Ctx | { error: ActionState }> {
  const e = await loadEvent(Number(fd.get("eventId")));
  if (!e) return { error: fail("Event not found.") };
  if (!(await eventStallsOn(e.dhamId))) return { error: fail(OFF_MESSAGE) };
  const [s] = await db.select().from(schema.eventStall).where(and(eq(schema.eventStall.id, Number(fd.get("stallId"))), eq(schema.eventStall.eventId, e.id)));
  if (!s) return { error: fail("Stall not found.") };
  const manager = canManageEventsOf(u, e.dhamId);
  const member = u.dhamId === e.dhamId && (await isOnStall(s.id, u.id));
  if (!manager && !member) return { error: fail("Only this stall's team or the Sector Sevak can do this.") };
  if (e.status === "finished") return { error: fail("This event is finished.") };
  return { e, s, manager, member, inCharge: s.inChargeId === u.id };
}

async function lockDay(tx: Tx, stallId: number) {
  await lockKey(tx, `estall:${stallId}`);
  const [d] = await tx.select().from(schema.eventStallDay).where(and(eq(schema.eventStallDay.stallId, stallId), eq(schema.eventStallDay.status, "open")));
  return d;
}

function readQty(fd: FormData, prefix: string) {
  const out: { bookId: number; qty: number }[] = [];
  for (const [k, v] of fd.entries()) {
    const m = new RegExp(`^${prefix}_(\\d+)$`).exec(k);
    if (!m || String(v).trim() === "") continue;
    const q = Number(String(v).trim());
    if (!Number.isInteger(q) || q < 0) return { error: { [k]: "Whole number" } as Record<string, string> };
    if (q > 0) out.push({ bookId: Number(m[1]), qty: q });
  }
  return { lines: out };
}

/* ---------------- Give books / bring my books ---------------- */

/**
 * Put books on the stall's open day (opens today's day if none is open).
 * source=dham: from the Dham shelf, Sector Sevak only. source=mine: the person's own My Books, stall members.
 */
export async function giveBooks(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("devotee", "manager", "admin");
  const c = await context(u, fd);
  if ("error" in c) return c.error;
  const mine = fd.get("source") === "mine";
  if (!mine && !c.manager) return fail("Only the Sector Sevak can give books from the Dham store.");
  if (mine && !c.member) return fail("Only people on this stall can bring their own books.");
  if (c.s.isClosed) return fail("This stall is closed.");
  const today = todayIST();
  const phase = eventPhase(c.e, today);
  if (phase === "upcoming") return fail("The event has not started yet.", `It starts on ${c.e.startDate}.`);
  if (phase !== "running") return fail("The event's dates are over.", "Change the event's last day if it is still going on.");
  const r = readQty(fd, "give");
  if ("error" in r) return fail("Please enter whole numbers.", undefined, r.error);
  if (!r.lines.length) return fail("Enter how many copies of at least one book.");
  const clientKey = String(fd.get("clientKey") || "").slice(0, 64) || null;
  const holder = mine ? H.devotee(u.id) : H.dham(c.e.dhamId);

  const res = await db.transaction(async (tx) => {
    let day = await lockDay(tx, c.s.id);
    if (day && clientKey) {
      const [dup] = await tx.select({ id: schema.eventStallIssue.id }).from(schema.eventStallIssue)
        .where(and(eq(schema.eventStallIssue.dayId, day.id), eq(schema.eventStallIssue.clientKey, clientKey)));
      if (dup) return ok("Already saved ✓", "These books were added once — not twice.");
    }
    await lockHolders(tx, [holder]);
    // Free copies = on hand − kept aside (transfers, stalls) − (devotee) reported but not yet posted.
    const free = await availableFor(holder, tx);
    if (mine) for (const [b, q] of await pendingReportedQty(u.id, undefined, tx)) free.set(b, (free.get(b) ?? 0) - q);
    const books = await tx.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language }).from(schema.book).where(inArray(schema.book.id, r.lines.map((l) => l.bookId)));
    const title = new Map(books.map((b) => [b.id, `${b.title} (${b.language})`]));
    const errors: Record<string, string> = {};
    for (const l of r.lines) {
      const f = Math.max(free.get(l.bookId) ?? 0, 0);
      if (!title.has(l.bookId)) errors[`give_${l.bookId}`] = "Unknown book";
      else if (l.qty > f) errors[`give_${l.bookId}`] = `Only ${num(f)} free`;
    }
    if (Object.keys(errors).length) return fail(mine ? "You don't have that many free copies." : "The Dham store doesn't have that many free copies.", "Please check the highlighted books.", errors);
    if (!day) {
      [day] = await tx.insert(schema.eventStallDay).values({ stallId: c.s.id, eventId: c.e.id, dhamId: c.e.dhamId, day: today, openedBy: u.id, inChargeId: c.s.inChargeId }).returning();
    }
    await tx.insert(schema.eventStallIssue).values(r.lines.map((l, i) => ({ dayId: day!.id, stallId: c.s.id, holder, bookId: l.bookId, qty: l.qty, addedBy: u.id, clientKey: i === 0 ? clientKey : null })));
    const total = r.lines.reduce((a, l) => a + l.qty, 0);
    return { ok: true as const, total, dayId: day.id, list: r.lines.map((l) => `${l.qty} × ${title.get(l.bookId)}`).join(", ") };
  });
  if (!("ok" in res && res.ok === true)) return res as ActionState;
  await logActivity(u.id, `${u.name} ${mine ? "brought own books" : "gave books"} to the stall "${c.s.name}" (${c.e.name}, ${dayRef(res.dayId)}): ${res.list}`.slice(0, 1900), { dhamId: c.e.dhamId, entity: "event_stall_day", entityId: res.dayId });
  if (mine) await notify((await dhamManagers(c.e.dhamId)).filter((x) => x !== u.id), `${u.name} brought ${num(res.total)} own books to ${c.s.name}`, res.list.slice(0, 300), stallPath(c.e.id, c.s.id));
  else if (c.s.inChargeId) await notify([c.s.inChargeId], `${num(res.total)} books given to ${c.s.name}`, res.list.slice(0, 300), stallPath(c.e.id, c.s.id));
  refresh(c.e.id, c.s.id);
  return ok(`${num(res.total)} ${res.total === 1 ? "copy" : "copies"} put on ${c.s.name} ✓`, mine ? "They stay yours. At day end you get back your share of what is left." : "They stay on the Dham's books, kept aside for this stall until the day is closed.");
}

/**
 * Event shared stalls only: move Dham-store copies that are still on this stall (not sold) to another stall of the event.
 * The copies never leave the Dham shelf: the move is a minus line on this stall's day and a plus line on the other
 * stall's open day (opened now if it has none). At most min(from Dham, left) per book, so the day-end split
 * (sold shared out in proportion to what each holder gave) can never give a holder more sold than it gave.
 */
export async function moveStallBooks(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("devotee", "manager", "admin");
  const c = await context(u, fd);
  if ("error" in c) return c.error;
  if (!c.e.sharedStalls) return fail("This event has separate stalls.", "Edit the event and choose Event shared stalls to move books between stalls.");
  if (!c.manager && !c.inCharge) return fail("Only the Sector Sevak or this stall's in-charge can move books.");
  if (c.s.isClosed) return fail("This stall is closed.");
  if (eventPhase(c.e, todayIST()) !== "running") return fail("Books can be moved only during the event's dates.");
  const toId = Number(fd.get("toStallId"));
  if (!toId || toId === c.s.id) return fail("Please choose the stall to move the books to.", undefined, { toStallId: "Choose a stall" });
  const [to] = await db.select().from(schema.eventStall).where(and(eq(schema.eventStall.id, toId), eq(schema.eventStall.eventId, c.e.id)));
  if (!to || to.isClosed) return fail("That stall is not open.", undefined, { toStallId: "Choose an open stall" });
  const r = readQty(fd, "move");
  if ("error" in r) return fail("Please enter whole numbers.", undefined, r.error);
  if (!r.lines.length) return fail("Enter how many copies of at least one book.");
  const dham = H.dham(c.e.dhamId);
  const today = todayIST();
  const clientKey = String(fd.get("clientKey") || "").slice(0, 64) || null;

  const res = await db.transaction(async (tx) => {
    // Same lock order for every move (lower stall id first), so two moves the other way can't wait on each other.
    const [a, b] = c.s.id < to.id ? [c.s.id, to.id] : [to.id, c.s.id];
    const dA = await lockDay(tx, a), dB = await lockDay(tx, b);
    const from = a === c.s.id ? dA : dB;
    let into = a === c.s.id ? dB : dA;
    if (!from) return fail("This stall has no books on it now.");
    if (clientKey) {
      const [dup] = await tx.select({ id: schema.eventStallIssue.id }).from(schema.eventStallIssue)
        .where(and(eq(schema.eventStallIssue.dayId, from.id), eq(schema.eventStallIssue.clientKey, clientKey)));
      if (dup) return ok("Already moved ✓", "These books were moved once — not twice.");
    }
    const books = await dayBooks(from.id, c.e.dhamId);
    const errors: Record<string, string> = {};
    const names = new Map(books.map((x) => [x.bookId, `${x.title} (${x.language})`]));
    for (const l of r.lines) {
      const bk = books.find((x) => x.bookId === l.bookId);
      const can = bk ? Math.max(Math.min(bk.fromDham, bk.left), 0) : 0;
      if (l.qty > can) errors[`move_${l.bookId}`] = can ? `Only ${num(can)} can move` : "None to move";
    }
    if (Object.keys(errors).length) return fail("Some books don't have that many copies left on this stall.", "Only unsold copies from the Dham store can be moved.", errors);
    if (!into) {
      [into] = await tx.insert(schema.eventStallDay).values({ stallId: to.id, eventId: c.e.id, dhamId: c.e.dhamId, day: today, openedBy: u.id, inChargeId: to.inChargeId }).returning();
    }
    await tx.insert(schema.eventStallIssue).values([
      ...r.lines.map((l, i) => ({ dayId: from.id, stallId: c.s.id, holder: dham, bookId: l.bookId, qty: -l.qty, addedBy: u.id, clientKey: i === 0 ? clientKey : null })),
      ...r.lines.map((l) => ({ dayId: into!.id, stallId: to.id, holder: dham, bookId: l.bookId, qty: l.qty, addedBy: u.id })),
    ]);
    const total = r.lines.reduce((x, l) => x + l.qty, 0);
    return { ok: true as const, total, fromDay: from.id, intoDay: into.id, list: r.lines.map((l) => `${l.qty} × ${names.get(l.bookId)}`).join(", ") };
  });
  if (!("ok" in res && res.ok === true)) return res as ActionState;
  await logActivity(u.id, `${u.name} moved books from "${c.s.name}" to "${to.name}" (${c.e.name}): ${res.list}`.slice(0, 1900), { dhamId: c.e.dhamId, entity: "event_stall_day", entityId: res.fromDay });
  const tell = [c.s.inChargeId, to.inChargeId].filter((x): x is string => !!x && x !== u.id);
  if (tell.length) await notify([...new Set(tell)], `${num(res.total)} books moved: ${c.s.name} → ${to.name}`, res.list.slice(0, 300), stallPath(c.e.id, to.id));
  refresh(c.e.id, c.s.id);
  revalidatePath(stallPath(c.e.id, to.id));
  return ok(`${num(res.total)} ${res.total === 1 ? "copy" : "copies"} moved to ${to.name} ✓`, "They stay on the Dham's books, now kept aside for that stall.");
}

/* ---------------- Quick Sell / Undo ---------------- */

export async function sellAtStall(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("devotee", "manager", "admin");
  const c = await context(u, fd);
  if ("error" in c) return c.error;
  const clientKey = String(fd.get("clientKey") || "").slice(0, 64);
  if (!clientKey) return fail("Please refresh the page and try again.");
  const mode = fd.get("mode") === "upi" ? "upi" : fd.get("mode") === "split" ? "split" : "cash";
  const r = readQty(fd, "sell");
  if ("error" in r) return fail("Enter whole numbers.", undefined, r.error);
  if (!r.lines.length) return fail("Tap + on at least one book.");
  const recipientId = String(fd.get("recipientId") || u.id);

  const res = await db.transaction(async (tx) => {
    const day = await lockDay(tx, c.s.id); // one sale at a time per stall: no overselling
    if (!day) return fail("The stall has no books for today yet.");
    const [dup] = await tx.select({ id: schema.eventStallSale.id }).from(schema.eventStallSale)
      .where(and(eq(schema.eventStallSale.dayId, day.id), eq(schema.eventStallSale.clientKey, clientKey)));
    if (dup) return ok("Already saved ✓", "This sale was recorded once — not added twice.");
    if (recipientId !== u.id && !(await isOnStall(c.s.id, recipientId, tx)) && !(await isManagerOf(tx, recipientId, c.e.dhamId)))
      return fail("The person who received the money must be on this stall.");
    const books = new Map((await dayBooks(day.id, c.e.dhamId)).map((b) => [b.bookId, b]));
    const errors: Record<string, string> = {};
    for (const l of r.lines) {
      const b = books.get(l.bookId);
      if (!b) errors[`sell_${l.bookId}`] = "Not on this stall";
      else if (l.qty > b.left) errors[`sell_${l.bookId}`] = `Only ${b.left} left`;
    }
    if (Object.keys(errors).length) return fail("Some books don't have that many copies left on the stall.", undefined, errors);
    const priced = r.lines.map((l) => { const b = books.get(l.bookId)!; return { ...l, price: b.price, official: b.official, amount: l.qty * b.price }; });
    const total = priced.reduce((a, l) => a + l.amount, 0);
    let cash = mode === "cash" ? total : 0;
    let upi = mode === "upi" ? total : 0;
    if (mode === "split") {
      cash = toPaise(String(fd.get("cash") || "0") || "0");
      upi = toPaise(String(fd.get("upi") || "0") || "0");
      if (!(cash > 0 && upi > 0) || cash + upi !== total) return fail(`Cash + UPI must equal ${inr(total)}.`, `You entered ${inr(cash)} + ${inr(upi)}.`, { cash: "Parts don't add up" });
    }
    const [sale] = await tx.insert(schema.eventStallSale).values({ dayId: day.id, stallId: c.s.id, clientKey, operatorId: u.id, recipientId, mode, totalPaise: total, cashPaise: cash, upiPaise: upi })
      .returning({ id: schema.eventStallSale.id });
    await tx.insert(schema.eventStallSaleLine).values(priced.map((l) => ({ saleId: sale.id, dayId: day.id, bookId: l.bookId, qty: l.qty, pricePaise: l.price, officialPricePaise: l.official, amountPaise: l.amount })));
    return ok(`Sold ${num(r.lines.reduce((a, l) => a + l.qty, 0))} · ${inr(total)} ✓`, mode === "split" ? `Cash ${inr(cash)} + UPI ${inr(upi)}` : mode === "upi" ? "UPI" : "Cash");
  });
  refresh(c.e.id, c.s.id);
  return res;
}

async function isManagerOf(tx: Tx, userId: string, dhamId: number) {
  const [x] = await tx.select({ role: schema.user.role, dhamId: schema.user.dhamId }).from(schema.user).where(eq(schema.user.id, userId));
  return !!x && x.role === "manager" && x.dhamId === dhamId;
}

/** Undo = a new opposite sale; the original stays. The seller, the in-charge or the Sevak, while the day is open. */
export async function undoStallSale(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("devotee", "manager", "admin");
  const c = await context(u, fd);
  if ("error" in c) return c.error;
  const saleId = Number(fd.get("saleId"));
  const reason = String(fd.get("reason") || "").trim().slice(0, 200);
  if (reason.length < 3) return fail("Please write why (e.g. wrong book).", undefined, { reason: "Reason needed" });
  const res = await db.transaction(async (tx) => {
    const day = await lockDay(tx, c.s.id);
    const [sale] = await tx.select().from(schema.eventStallSale).where(and(eq(schema.eventStallSale.id, saleId), eq(schema.eventStallSale.stallId, c.s.id)));
    if (!sale) return fail("Sale not found.");
    if (!day || sale.dayId !== day.id) return fail("Sales can be undone only on the day, before it is closed.");
    if (sale.operatorId !== u.id && !c.inCharge && !c.manager) return fail("Only the person who sold, the in-charge or the Sector Sevak can undo a sale.");
    if (sale.reversalOf || sale.reversedBy) return ok("Already undone.");
    const lines = await tx.select().from(schema.eventStallSaleLine).where(eq(schema.eventStallSaleLine.saleId, saleId));
    const [rev] = await tx.insert(schema.eventStallSale).values({
      dayId: day.id, stallId: c.s.id, clientKey: `undo:${saleId}`, operatorId: u.id, recipientId: sale.recipientId, mode: sale.mode,
      totalPaise: -sale.totalPaise, cashPaise: -sale.cashPaise, upiPaise: -sale.upiPaise, reversalOf: saleId, note: reason,
    }).onConflictDoNothing().returning({ id: schema.eventStallSale.id });
    if (!rev) return ok("Already undone.");
    await tx.insert(schema.eventStallSaleLine).values(lines.map((l) => ({ saleId: rev.id, dayId: day.id, bookId: l.bookId, qty: -l.qty, pricePaise: l.pricePaise, officialPricePaise: l.officialPricePaise, amountPaise: -l.amountPaise })));
    await tx.update(schema.eventStallSale).set({ reversedBy: rev.id }).where(eq(schema.eventStallSale.id, saleId));
    return ok(`Sale undone (${inr(sale.totalPaise)}).`, "The books are back on the stall. Both entries stay in the list.");
  });
  refresh(c.e.id, c.s.id);
  return res;
}

/* ---------------- Close today ---------------- */

/**
 * In-charge or Sevak: count the books left per title. Per book, sold and missing copies are shared over whoever
 * gave them (Dham store, devotees) in proportion to what each gave; the rest go back to each (nothing moves for them).
 * Posts "sold" and "damaged" (missing) movements in one save, then the day is closed.
 */
export async function closeStallDay(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("devotee", "manager", "admin");
  const c = await context(u, fd);
  if ("error" in c) return c.error;
  if (!c.inCharge && !c.manager) return fail("Only the in-charge or the Sector Sevak can close the stall for the day.");
  const note = String(fd.get("note") || "").trim().slice(0, 300);

  const res = await db.transaction(async (tx) => {
    const day = await lockDay(tx, c.s.id);
    if (!day) return fail("The stall has no open day to close.");
    const books = await dayBooks(day.id, c.e.dhamId);
    const errors: Record<string, string> = {};
    const plan: { b: (typeof books)[number]; counted: number; rows: ReturnType<typeof allocateTitle>["rows"] }[] = [];
    for (const b of books) {
      const raw = String(fd.get(`left_${b.bookId}`) ?? "").trim();
      const counted = raw === "" ? NaN : Number(raw);
      if (!Number.isInteger(counted) || counted < 0) { errors[`left_${b.bookId}`] = "Count needed"; continue; }
      if (counted > b.left) { errors[`left_${b.bookId}`] = `At most ${b.left}`; continue; }
      const a = allocateTitle(b.byHolder.map((h) => ({ userId: h.holder, contributed: h.qty })), b.sold, counted);
      if (a.error) { errors[`left_${b.bookId}`] = a.error; continue; }
      plan.push({ b, counted, rows: a.rows });
    }
    if (Object.keys(errors).length) return fail("Please count every book left on the table.", "The count can't be more than what should be left.", errors);
    const missing = plan.reduce((a, p) => a + (p.b.left - p.counted), 0);
    if (missing > 0 && note.length < 3) return fail(`${num(missing)} ${missing === 1 ? "copy is" : "copies are"} missing.`, "Please write a short note about the missing copies.", { note: "Note needed" });

    const holders = [...new Set(plan.flatMap((p) => p.rows.map((r) => r.userId)))];
    await lockHolders(tx, holders);
    for (const h of holders) {
      const hold = await holderStock(h, tx);
      for (const p of plan) {
        const r = p.rows.find((x) => x.userId === h);
        if (r && r.attributedSold + r.loss > (hold.get(p.b.bookId) ?? 0)) return fail("Some books are no longer with their holder, so the day can't be closed.", "Ask the Sector Sevak to check the stock.");
      }
    }
    const date = day.day;
    const base = (h: string) => ({ dhamId: c.e.dhamId, devoteeId: h.startsWith("devotee:") ? h.slice(8) : null, movementDate: date, createdBy: u.id, eventStallDayId: day.id, reference: dayRef(day.id) });
    const moves: (typeof schema.stockMovement.$inferInsert)[] = [];
    for (const p of plan)
      for (const r of p.rows) {
        if (r.attributedSold) moves.push({ ...base(r.userId), kind: "sold", bookId: p.b.bookId, qty: r.attributedSold, fromHolder: r.userId, toHolder: "sold", note: `Event stall ${c.s.name} (${c.e.name})` });
        if (r.loss) moves.push({ ...base(r.userId), kind: "damaged", bookId: p.b.bookId, qty: r.loss, fromHolder: r.userId, toHolder: "damaged", note: `Missing at event stall ${c.s.name}: ${note}`.slice(0, 300) });
      }
    if (moves.length) await insertMovements(tx, moves);
    const lines = plan.flatMap((p) => p.rows.map((r) => ({ dayId: day.id, holder: r.userId, bookId: p.b.bookId, given: r.contributed, sold: r.attributedSold, back: r.takeHome, missing: r.loss })));
    if (lines.length) await tx.insert(schema.eventStallCloseLine).values(lines);
    await tx.update(schema.eventStallDay).set({ status: "closed", closedBy: u.id, closedAt: new Date(), note: note || null, inChargeId: c.s.inChargeId }).where(eq(schema.eventStallDay.id, day.id));
    const [{ money }] = (await tx.execute(sql`select coalesce(sum(total_paise),0)::bigint as money from event_stall_sale where day_id = ${day.id}`)) as unknown as { money: string }[];
    return { done: true as const, day, lines, missing, sold: plan.reduce((a, p) => a + p.b.sold, 0), back: plan.reduce((a, p) => a + p.counted, 0), money: Number(money) };
  });
  if (!("done" in res)) return res;
  // Devotees who brought own books: what they get back.
  const mineBack = new Map<string, number>();
  for (const l of res.lines) if (l.holder.startsWith("devotee:")) mineBack.set(l.holder.slice(8), (mineBack.get(l.holder.slice(8)) ?? 0) + l.back);
  for (const [uid, back] of mineBack)
    await notify([uid], `${c.s.name} closed: take back ${num(back)} of your books`, "Please check you got them and tap “I got my books back”.", stallPath(c.e.id, c.s.id));
  await notify((await dhamManagers(c.e.dhamId)).filter((x) => x !== u.id), `${c.s.name} closed for ${res.day.day}`,
    `${num(res.sold)} sold · ${inr(res.money)} · ${num(res.back)} back${res.missing ? ` · ${num(res.missing)} missing` : ""}`, stallPath(c.e.id, c.s.id));
  await logActivity(u.id, `${u.name} closed the stall "${c.s.name}" (${c.e.name}, ${dayRef(res.day.id)}): ${num(res.sold)} sold, ${num(res.back)} back, ${num(res.missing)} missing, ${inr(res.money)}`, { dhamId: c.e.dhamId, entity: "event_stall_day", entityId: res.day.id });
  refresh(c.e.id, c.s.id);
  return ok(`${c.s.name} closed for today ✓`, `${num(res.sold)} sold · ${num(res.back)} back on the shelf / with their owners${res.missing ? ` · ${num(res.missing)} missing` : ""}.`);
}

/** A devotee who brought own books: "I got my books back" or "Something is wrong". */
export async function ackStallBooks(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("devotee", "manager", "admin");
  const dayId = Number(fd.get("dayId"));
  const problem = fd.get("decision") === "problem";
  const note = String(fd.get("note") || "").trim().slice(0, 300);
  if (problem && note.length < 3) return fail("Please write what is wrong.", undefined, { note: "Needed" });
  const [day] = await db.select().from(schema.eventStallDay).where(eq(schema.eventStallDay.id, dayId));
  if (!day || day.status !== "closed") return fail("This stall day is not closed yet.");
  const [mine] = await db.select({ id: schema.eventStallCloseLine.id }).from(schema.eventStallCloseLine)
    .where(and(eq(schema.eventStallCloseLine.dayId, dayId), eq(schema.eventStallCloseLine.holder, H.devotee(u.id)))).limit(1);
  if (!mine) return fail("You did not bring books to this stall day.");
  const done = await db.insert(schema.eventStallAck).values({ dayId, userId: u.id, status: problem ? "problem" : "ok", note: note || null }).onConflictDoNothing().returning({ id: schema.eventStallAck.id });
  if (!done.length) return ok("Already sent.");
  const [s] = await db.select({ name: schema.eventStall.name }).from(schema.eventStall).where(eq(schema.eventStall.id, day.stallId));
  if (problem) await notify(await dhamManagers(day.dhamId), `${u.name}: problem with books back from ${s?.name ?? "a stall"}`, note, stallPath(day.eventId, day.stallId));
  refresh(day.eventId, day.stallId);
  return ok(problem ? "Sent to your Sector Sevak." : "Thank you — marked as received ✓");
}
