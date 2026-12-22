"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireApproved } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { H, lockHolders, lockKey } from "@/lib/stock";
import { createLot, insertMovements } from "@/lib/lots";
import { fmtDate, inr, num, toPaise, todayIST } from "@/lib/format";
import { templeSettings } from "@/lib/temple";
import { refTsd } from "@/lib/temple-send";
import { earlierLots } from "@/lib/temple-match";

const refresh = () => { revalidatePath("/temple"); revalidatePath("/temple/dhams"); revalidatePath("/temple/from-store"); revalidatePath("/temple/tally"); revalidatePath("/dashboard"); };

function qtys(fd: FormData, prefix: string) {
  const out = new Map<number, number>();
  const errors: Record<string, string> = {};
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith(prefix) || String(v).trim() === "") continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100000) errors[k] = "Whole number";
    else if (n > 0) out.set(Number(k.slice(prefix.length)), n);
  }
  return { out, errors };
}

async function requireStore() {
  const u = await requireApproved("devotee", "manager", "admin", "temple_store");
  return u.isTempleStore && !u.readOnly ? u : null;
}

/** Temple Store Sevak: send books to a Dham on a date. Nothing changes in the Dham until its Sector Sevak accepts. */
export async function sendToDham(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail("Only the Temple Store Sevak can send books to a Dham.");
  if (!(await templeSettings()).on) return fail("Temple sale is turned off.", "The Chakra Sevak turns it on on the Temple sale page.");
  const dhamId = Number(fd.get("dhamId"));
  const date = String(fd.get("date") || "").trim() || todayIST();
  const place = String(fd.get("place") || "").trim().slice(0, 120) || null;
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const clientKey = String(fd.get("clientKey") || "").slice(0, 64) || null;
  const { out, errors } = qtys(fd, "send_");
  if (Object.keys(errors).length) return fail("Some numbers are not valid.", undefined, errors);
  if (!dhamId) return fail("Choose the Dham.", undefined, { dhamId: "Choose" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayIST()) return fail("Choose a date up to today.", undefined, { date: "Not in the future" });
  if (!out.size) return fail("Type how many copies you are sending.");
  const [d] = await db.select({ name: schema.dham.name, active: schema.dham.isActive }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!d?.active) return fail("This Dham is not active.");
  const books = await db.select({ id: schema.book.id, price: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true));
  const price = new Map(books.map((b) => [b.id, b.price]));
  for (const b of out.keys()) if (!price.has(b)) return fail("A book is no longer active.");
  const res = await db.transaction(async (tx) => {
    if (clientKey) {
      const [dup] = await tx.select({ id: schema.templeSend.id }).from(schema.templeSend).where(and(eq(schema.templeSend.sentBy, u.id), eq(schema.templeSend.clientKey, clientKey)));
      if (dup) return { dup: dup.id };
    }
    const [s] = await tx.insert(schema.templeSend).values({ dhamId, sendDate: date, place, note, sentBy: u.id, clientKey }).returning({ id: schema.templeSend.id });
    await tx.insert(schema.templeSendLine).values([...out].map(([bookId, q]) => ({ sendId: s.id, bookId, qtySent: q, pricePaise: price.get(bookId)! })));
    return { id: s.id };
  });
  if ("dup" in res) return ok("Already sent ✓");
  const total = [...out.values()].reduce((a, b) => a + b, 0);
  const value = [...out].reduce((a, [b, q]) => a + q * price.get(b)!, 0);
  await logActivity(u.id, `${u.name} sent ${num(total)} books from the Temple Store to ${d.name} (${refTsd(res.id)})`, { dhamId });
  await notify(await dhamManagers(dhamId), `Books from the Temple Store — ${refTsd(res.id)} 🛕`, `${num(total)} books (${inr(value)}) dated ${fmtDate(date)}. Count them and accept.`, "/temple/from-store");
  refresh();
  return ok(`${num(total)} books sent to ${d.name} ✓`, "They join the Dham's stock when its Sector Sevak accepts.");
}

/** Temple Store Sevak: cancel a send the Dham hasn't accepted yet. */
export async function cancelTempleSend(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail("Only the Temple Store Sevak can cancel a send.");
  const id = Number(fd.get("id"));
  const [s] = await db.update(schema.templeSend).set({ status: "cancelled" })
    .where(and(eq(schema.templeSend.id, id), eq(schema.templeSend.status, "on_the_way"))).returning();
  if (!s) return fail("Only a send not yet accepted can be cancelled.");
  await logActivity(u.id, `${u.name} cancelled Temple Store send ${refTsd(id)}`, { dhamId: s.dhamId });
  await notify(await dhamManagers(s.dhamId), `${refTsd(id)} cancelled`, "The Temple Store Sevak cancelled this send. Nothing to accept.", "/temple/from-store");
  refresh();
  return ok("Send cancelled.");
}

/**
 * The Dham's Sector Sevak accepts what arrived. Accepted copies join the Dham's stock as "Temple Store" books,
 * dated on the Temple Store Sevak's date. A difference needs a note; the Temple Store Sevak is told.
 */
export async function acceptTempleSend(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("manager", "admin");
  if (u.readOnly) return fail("View only.");
  const id = Number(fd.get("id"));
  const recv = qtys(fd, "recv_");
  if (Object.keys(recv.errors).length) return fail("Some numbers are not valid.", undefined, recv.errors);
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `temple-send:${id}`);
    const [s] = await tx.select().from(schema.templeSend).where(eq(schema.templeSend.id, id));
    if (!s) return { err: "Not found." };
    if (u.role === "manager" && s.dhamId !== u.dhamId) return { err: "Only the receiving Dham's Sector Sevak can accept." };
    if (s.status !== "on_the_way") return { err: s.status === "cancelled" ? "This send was cancelled." : "Already accepted." };
    const lines = await tx.select().from(schema.templeSendLine).where(eq(schema.templeSendLine.sendId, id)).orderBy(asc(schema.templeSendLine.id));
    const errs: Record<string, string> = {};
    // Blank = all copies arrived.
    const plan = lines.map((l) => {
      const typed = fd.get(`recv_${l.bookId}`);
      const r = typed === null || String(typed).trim() === "" ? l.qtySent : (recv.out.get(l.bookId) ?? 0);
      if (r > l.qtySent) errs[`recv_${l.bookId}`] = `Only ${l.qtySent} sent`;
      return { l, r };
    });
    if (Object.keys(errs).length) return { errs };
    const diff = plan.some((p) => p.r !== p.l.qtySent);
    if (diff && !note) return { errs: { note: "Write what was different" } };
    const into = H.dham(s.dhamId);
    await lockHolders(tx, [into]);
    const rows = [];
    // Copies the Sector Sevak typed in earlier (Receive Books → Temple Store) are already in the Dham:
    // match them first (same book, any date), add only the rest.
    await lockKey(tx, `temple-match:${s.dhamId}`);
    const earlier = await earlierLots(tx, s.dhamId, plan.filter((p) => p.r > 0).map((p) => p.l.bookId));
    let matchedAll = 0;
    for (const p of plan) {
      let want = p.r, matched = 0;
      for (const lot of earlier) {
        if (!want) break;
        if (lot.bookId !== p.l.bookId || !lot.free) continue;
        const q = Math.min(lot.free, want);
        await tx.insert(schema.templeSendMatch).values({ lineId: p.l.id, lotId: lot.lotId, qty: q });
        // From now on these copies' sales count as Temple Store money.
        await tx.update(schema.stockLot).set({ templeSendId: id }).where(and(eq(schema.stockLot.id, lot.lotId), isNull(schema.stockLot.templeSendId)));
        lot.free -= q; want -= q; matched += q;
      }
      matchedAll += matched;
      await tx.update(schema.templeSendLine).set({ qtyReceived: p.r, qtyMatched: matched }).where(eq(schema.templeSendLine.id, p.l.id));
      const add = p.r - matched;
      if (!add) continue;
      const lotId = await createLot(tx, { bookId: p.l.bookId, source: "temple_store", qty: add, into, reference: refTsd(id), by: u.id, templeSendId: id });
      rows.push({ kind: "received" as const, bookId: p.l.bookId, qty: add, fromHolder: "external", toHolder: into, dhamId: s.dhamId, lotId,
        movementDate: s.sendDate, reference: refTsd(id), note: `From Temple Store (${refTsd(id)})`, createdBy: u.id });
    }
    if (rows.length) await insertMovements(tx, rows);
    await tx.update(schema.templeSend).set({ status: diff ? "partly_received" : "received", receivedBy: u.id, receivedAt: new Date(), receiveNote: note }).where(eq(schema.templeSend.id, id));
    return { s, got: plan.reduce((a, p) => a + p.r, 0), diff, matched: matchedAll };
  });
  if ("err" in res) return fail(res.err!);
  if ("errs" in res) return fail("Please check the numbers.", "Accepted can't be more than sent. Write a note when something is different.", res.errs);
  await logActivity(u.id, `${u.name} accepted ${num(res.got)} books from the Temple Store (${refTsd(id)})${res.matched ? `, ${num(res.matched)} of them already entered earlier` : ""}${res.diff ? " with differences" : ""}`, { dhamId: res.s.dhamId });
  await notify([res.s.sentBy], `${refTsd(id)} accepted${res.diff ? " with differences" : " ✓"}`, res.diff ? (note ?? undefined) : `${num(res.got)} books added to the Dham.`, "/temple/dhams");
  refresh();
  const added = res.got - res.matched;
  return ok(res.matched ? `Accepted ${num(res.got)} books ✓` : `${num(res.got)} books added to your Dham ✓`,
    res.matched ? `${num(res.matched)} were already in your Dham from your earlier entries (matched, not added again); ${num(added)} added, dated ${fmtDate(res.s.sendDate)}.` : `Counted as Temple Store books, dated ${fmtDate(res.s.sendDate)}.`);
}

/** Temple Store Sevak: money a Dham paid for Temple Store books (cash and/or UPI). */
export async function recordTemplePayment(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail("Only the Temple Store Sevak can record payments.");
  const dhamId = Number(fd.get("dhamId"));
  const date = String(fd.get("date") || "").trim() || todayIST();
  const cash = String(fd.get("cash") ?? "").trim() ? toPaise(String(fd.get("cash"))) : 0;
  const upi = String(fd.get("upi") ?? "").trim() ? toPaise(String(fd.get("upi"))) : 0;
  if (!dhamId) return fail("Choose the Dham.", undefined, { dhamId: "Choose" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayIST()) return fail("Choose a date up to today.", undefined, { date: "Not in the future" });
  if (!Number.isFinite(cash) || cash < 0) return fail("Enter the cash amount in rupees.", undefined, { cash: "e.g. 500" });
  if (!Number.isFinite(upi) || upi < 0) return fail("Enter the UPI amount in rupees.", undefined, { upi: "e.g. 500" });
  if (cash + upi <= 0) return fail("Enter the amount received.", undefined, { cash: "Cash or UPI" });
  const upiRef = String(fd.get("upiRef") || "").trim().slice(0, 60) || null;
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const [d] = await db.select({ name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!d) return fail("Dham not found.");
  await db.insert(schema.templePayment).values({ dhamId, payDate: date, cashPaise: cash, upiPaise: upi, upiRef, note, receivedBy: u.id });
  await logActivity(u.id, `${u.name} received ${inr(cash + upi)} from ${d.name} for Temple Store books`, { dhamId });
  await notify(await dhamManagers(dhamId), `Temple Store received ${inr(cash + upi)} ✓`, `Payment for Temple Store books, ${fmtDate(date)}.`, "/temple/from-store");
  refresh();
  revalidatePath("/temple/accounts");
  return ok(`${inr(cash + upi)} from ${d.name} recorded ✓`);
}

/** Temple Store Sevak: remove a payment typed by mistake. */
export async function deleteTemplePayment(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail("Only the Temple Store Sevak can do this.");
  const id = Number(fd.get("id"));
  const [p] = await db.delete(schema.templePayment).where(eq(schema.templePayment.id, id)).returning();
  if (!p) return fail("Already removed.");
  await logActivity(u.id, `${u.name} removed a Temple Store payment of ${inr(p.cashPaise + p.upiPaise)} (${fmtDate(p.payDate)})`, { dhamId: p.dhamId });
  refresh();
  revalidatePath("/temple/accounts");
  return ok("Payment removed.");
}
