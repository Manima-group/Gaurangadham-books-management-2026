"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireApproved, requireUser } from "@/lib/session";
import { logActivity, notify } from "@/lib/activity";
import { lockKey } from "@/lib/stock";
import { reverseMovements } from "@/lib/ledger";
import { inr, num, toPaise, todayIST } from "@/lib/format";
import { TEMPLE_HOLDER, TV, refTv, templeSettings } from "@/lib/temple";

type Visit = typeof schema.templeVisit.$inferSelect;
const done = () => { revalidatePath("/temple"); revalidatePath("/dashboard"); };

/** Who the books are given to, checked against the three switches. Only the Temple Store Sevak (or a Chakra Sevak) gives books out. */
async function personFor(forId: string | null) {
  if (!forId) return { err: "Choose who you are giving the books to." };
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, forId));
  if (!p || !p.isActive || p.approvalStatus !== "approved" || (p.role !== "devotee" && p.role !== "manager") || !p.dhamId) return { err: "This person can't use Temple sale." };
  const s = await templeSettings();
  const [d] = await db.select({ on: schema.dham.templeSalesEnabled, name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.id, p.dhamId));
  if (!s.on) return { err: "Temple sale is turned off.", hint: "The Chakra Sevak turns it on on the Temple sale page." };
  if (!d?.on) return { err: `Temple sale is off for ${d?.name ?? "this Dham"}.`, hint: "The Chakra Sevak turns it on in Dham Settings." };
  if (!p.canTempleSale) return { err: `Temple sale is not turned on for ${p.name}.`, hint: "The Sector Sevak or Chakra Sevak turns it on in Dhams & Devotees." };
  if (p.role === "devotee" && !p.canDistributeBooks) return { err: `${p.name} doesn't have Book Distribution.` };
  return { p, dham: d.name, sameDay: s.sameDay };
}

/** Temple Store Sevak or Chakra Sevak, not view-only. */
async function requireStore() {
  const u = await requireApproved("devotee", "manager", "admin", "temple_store");
  return u.isTempleStore && !u.readOnly ? u : null;
}
const NOT_STORE = "Only the Temple Store Sevak can do this.";

async function loadVisit(id: number) {
  const [v] = await db.select().from(schema.templeVisit).where(eq(schema.templeVisit.id, id));
  return v as Visit | undefined;
}


/** Step 1: the Temple Store Sevak gives books to a person. Copies are held by the visit, not the person. */
export async function startTempleVisit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail(NOT_STORE);
  const who = await personFor(fd.get("devoteeId") ? String(fd.get("devoteeId")) : null);
  if ("err" in who) return fail(who.err!, who.hint);
  const { p } = who;
  const today = todayIST();
  const books = await db.select({ id: schema.book.id, title: schema.book.title, price: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true));
  const lines: { bookId: number; qty: number; price: number; title: string }[] = [];
  const errors: Record<string, string> = {};
  for (const b of books) {
    const raw = String(fd.get(`qty_${b.id}`) ?? "").trim();
    if (!raw) continue;
    const q = Number(raw);
    if (!Number.isInteger(q) || q < 0 || q > 5000) { errors[`qty_${b.id}`] = "Enter a whole number."; continue; }
    if (q > 0) lines.push({ bookId: b.id, qty: q, price: b.price, title: b.title });
  }
  if (Object.keys(errors).length) return fail("Please check the numbers.", undefined, errors);
  if (!lines.length) return fail("Enter how many copies you are giving.", "Type the number of copies next to each book.");
  let id = 0;
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `temple:${p.id}`);
    const open = await tx.select({ id: schema.templeVisit.id, date: schema.templeVisit.visitDate }).from(schema.templeVisit)
      .where(and(eq(schema.templeVisit.devoteeId, p.id), eq(schema.templeVisit.status, "open")));
    if (open.length) return open[0].date < today && who.sameDay
      ? "overdue" : "open";
    const [v] = await tx.insert(schema.templeVisit).values({ devoteeId: p.id, dhamId: p.dhamId!, visitDate: today, createdBy: u.id }).returning({ id: schema.templeVisit.id });
    id = v.id;
    await tx.insert(schema.templeVisitLine).values(lines.map((l) => ({ visitId: id, bookId: l.bookId, takenQty: l.qty, pricePaise: l.price })));
    await tx.insert(schema.stockMovement).values(lines.map((l) => ({
      kind: "temple_take" as const, bookId: l.bookId, qty: l.qty, fromHolder: TEMPLE_HOLDER, toHolder: TV(id),
      movementDate: today, reference: refTv(id), note: `Temple sale for ${p.name}`, createdBy: u.id, templeVisitId: id,
    })));
    return null;
  });
  if (res === "overdue") return fail(`${p.name} has an earlier Temple sale not settled yet.`, "Take back the books left and settle the money for it first — Temple sales must be settled the same day.");
  if (res === "open") return fail(`${p.name} already has books from the Temple Store.`, "Settle that first (books given back and money), then give new books.");
  const total = lines.reduce((a, l) => a + l.qty, 0);
  await notify([p.id].filter((x) => x !== u.id), "Books given to you at the temple 🛕", `${num(total)} books from the Temple Store (${refTv(id)}). Sell them at the temple, then give back what is left and settle with the Temple Store Sevak${who.sameDay ? " today" : ""}.`, "/temple");
  await logActivity(u.id, `${u.name} gave ${num(total)} books from the Temple Store to ${p.name} (${refTv(id)})`, { dhamId: p.dhamId });
  done();
  return ok(`Given ${num(total)} books to ${p.name}.`,
    who.sameDay ? "At the end of the day, take back what is left and settle the money — it must be done today." : "When they finish, take back what is left and settle the money.");
}

/** Step 3: the Temple Store Sevak takes back what is left and the money. Sold = taken − returned. Done and checked in one step. */
export async function settleTempleVisit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail(NOT_STORE);
  const v = await loadVisit(Number(fd.get("visitId")));
  if (!v) return fail("This Temple sale was not found.");
  if (v.status !== "open") return fail("This Temple sale is already settled.");
  const lines = await db.select().from(schema.templeVisitLine).where(eq(schema.templeVisitLine.visitId, v.id));
  const errors: Record<string, string> = {};
  const upd: { id: number; bookId: number; ret: number; sold: number; price: number }[] = [];
  for (const l of lines) {
    const raw = String(fd.get(`ret_${l.id}`) ?? "").trim();
    const r = raw === "" ? 0 : Number(raw);
    if (!Number.isInteger(r) || r < 0) { errors[`ret_${l.id}`] = "Enter a whole number."; continue; }
    if (r > l.takenQty) { errors[`ret_${l.id}`] = `Only ${l.takenQty} were taken.`; continue; }
    upd.push({ id: l.id, bookId: l.bookId, ret: r, sold: l.takenQty - r, price: l.pricePaise });
  }
  if (Object.keys(errors).length) return fail("Given back can't be more than taken.", undefined, errors);
  const due = upd.reduce((a, l) => a + l.sold * l.price, 0);
  const cash = String(fd.get("cash") ?? "").trim() ? toPaise(String(fd.get("cash"))) : 0;
  const upi = String(fd.get("upi") ?? "").trim() ? toPaise(String(fd.get("upi"))) : 0;
  if (!Number.isFinite(cash) || cash < 0) return fail("Enter the cash amount in rupees.", undefined, { cash: "Enter an amount, e.g. 500" });
  if (!Number.isFinite(upi) || upi < 0) return fail("Enter the UPI amount in rupees.", undefined, { upi: "Enter an amount, e.g. 500" });
  if (cash + upi < due) return fail(`Money is short by ${inr(due - cash - upi)}.`, `Books sold are worth ${inr(due)}. Settle the full amount at the temple.`, { cash: "Less than the books sold" });
  const upiRef = String(fd.get("upiRef") ?? "").trim() || null;
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `temple-visit:${v.id}`);
    const [cur] = await tx.select({ s: schema.templeVisit.status }).from(schema.templeVisit).where(eq(schema.templeVisit.id, v.id));
    if (cur?.s !== "open") return "done";
    for (const l of upd) await tx.update(schema.templeVisitLine).set({ returnedQty: l.ret, soldQty: l.sold }).where(eq(schema.templeVisitLine.id, l.id));
    const base = { movementDate: v.visitDate, reference: refTv(v.id), createdBy: u.id, templeVisitId: v.id, fromHolder: TV(v.id) };
    const moves = [
      ...upd.filter((l) => l.sold).map((l) => ({ ...base, kind: "sold" as const, bookId: l.bookId, qty: l.sold, toHolder: "sold", note: "Sold at the temple" })),
      ...upd.filter((l) => l.ret).map((l) => ({ ...base, kind: "temple_return" as const, bookId: l.bookId, qty: l.ret, toHolder: TEMPLE_HOLDER })),
    ];
    if (moves.length) await tx.insert(schema.stockMovement).values(moves);
    const now = new Date();
    await tx.update(schema.templeVisit).set({ status: "confirmed", cashPaise: cash, upiPaise: upi, upiRef, settledAt: now, settledBy: u.id, confirmedAt: now, confirmedBy: u.id }).where(eq(schema.templeVisit.id, v.id));
    return null;
  });
  if (res) return fail("This Temple sale is already settled.");
  const sold = upd.reduce((a, l) => a + l.sold, 0), ret = upd.reduce((a, l) => a + l.ret, 0);
  const [p] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, v.devoteeId));
  await notify([v.devoteeId].filter((x) => x !== u.id), "Temple sale settled ✓",
    `${refTv(v.id)}: ${num(sold)} sold at the temple · ${num(ret)} given back · ${inr(cash + upi)} settled with the Temple Store.`, "/temple");
  await logActivity(u.id, `${u.name} settled Temple sale ${refTv(v.id)} of ${p?.name ?? ""}: ${num(sold)} sold, ${num(ret)} given back, ${inr(cash + upi)}`, { dhamId: v.dhamId });
  done();
  return ok(`Settled with ${p?.name ?? "the person"}: ${num(sold)} sold, ${num(ret)} given back.`, `${inr(cash + upi)} received at the temple.`);
}

/** Undo an open visit (nothing sold yet): the books go back to the Temple Store. */
export async function cancelTempleVisit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStore();
  if (!u) return fail(NOT_STORE);
  const v = await loadVisit(Number(fd.get("visitId")));
  if (!v) return fail("This Temple sale was not found.");
  if (v.status !== "open") return fail("Only an open Temple sale can be cancelled.");
  await db.transaction(async (tx) => {
    const ids = (await tx.select({ id: schema.stockMovement.id }).from(schema.stockMovement)
      .where(and(eq(schema.stockMovement.templeVisitId, v.id), eq(schema.stockMovement.kind, "temple_take")))).map((m) => m.id);
    await reverseMovements(tx, ids, u.id, `Temple sale ${refTv(v.id)} cancelled`);
    await tx.update(schema.templeVisit).set({ status: "cancelled" }).where(eq(schema.templeVisit.id, v.id));
  });
  await logActivity(u.id, `${u.name} cancelled Temple sale ${refTv(v.id)}`, { dhamId: v.dhamId });
  done();
  return ok("Temple sale cancelled.", "The books taken are counted as given back to the Temple Store.");
}

/** Temple Store Sevak / Chakra Sevak: books and money match → confirmed. */
export async function confirmTempleVisit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("devotee", "manager", "admin", "temple_store");
  if (!u.isTempleStore) return fail("Only the Temple Store Sevak or a Chakra Sevak can confirm.");
  const v = await loadVisit(Number(fd.get("visitId")));
  if (!v) return fail("This Temple sale was not found.");
  if (v.status !== "settled") return fail(v.status === "confirmed" ? "Already confirmed." : "This Temple sale is not settled yet.");
  await db.update(schema.templeVisit).set({ status: "confirmed", confirmedAt: new Date(), confirmedBy: u.id }).where(and(eq(schema.templeVisit.id, v.id), eq(schema.templeVisit.status, "settled")));
  await notify([v.devoteeId].filter((x) => x !== u.id), "Temple sale confirmed ✓", `${refTv(v.id)}: the Temple Store checked the books and money.`, "/temple");
  await logActivity(u.id, `${u.name} confirmed Temple sale ${refTv(v.id)}`, { dhamId: v.dhamId });
  done();
  return ok("Confirmed.", "The books and money of this Temple sale are settled.");
}

/** Temple Store Sevak / Chakra Sevak: doesn't match → back to open so the person can settle again. */
export async function reopenTempleVisit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("devotee", "manager", "admin", "temple_store");
  if (!u.isTempleStore) return fail("Only the Temple Store Sevak or a Chakra Sevak can send it back.");
  const v = await loadVisit(Number(fd.get("visitId")));
  if (!v || v.status !== "settled") return fail("Only a settled, unconfirmed Temple sale can be sent back.");
  const why = String(fd.get("why") ?? "").trim();
  if (!why) return fail("Say what doesn't match.", undefined, { why: "e.g. 2 Gitas missing, ₹100 short" });
  await db.transaction(async (tx) => {
    const ids = (await tx.select({ id: schema.stockMovement.id }).from(schema.stockMovement)
      .where(and(eq(schema.stockMovement.templeVisitId, v.id), inArray(schema.stockMovement.kind, ["sold", "temple_return"])))).map((m) => m.id);
    await reverseMovements(tx, ids, u.id, `Temple sale ${refTv(v.id)} sent back`);
    await tx.update(schema.templeVisitLine).set({ returnedQty: 0, soldQty: 0 }).where(eq(schema.templeVisitLine.visitId, v.id));
    await tx.update(schema.templeVisit).set({ status: "open", cashPaise: 0, upiPaise: 0, upiRef: null, settledAt: null, settledBy: null, note: why }).where(eq(schema.templeVisit.id, v.id));
  });
  await notify([v.devoteeId], "Temple sale sent back", `${refTv(v.id)}: ${why}. The Temple Store Sevak will settle it again.`, "/temple");
  await logActivity(u.id, `${u.name} sent back Temple sale ${refTv(v.id)}: ${why}`, { dhamId: v.dhamId });
  done();
  return ok("Sent back: settle it again with the right numbers.");
}

/** Chakra Sevak: the app-wide switches (Temple sale ON/OFF, must settle the same day). */
export async function setTempleSetting(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  if (u.readOnly) return fail("View only.");
  const which = String(fd.get("which"));
  const on = fd.get("value") === "on";
  const [org] = await db.select({ id: schema.organization.id }).from(schema.organization).limit(1);
  if (!org) return fail("Organisation not set up yet.", "Finish step 1 of Setup first.");
  if (which === "enabled") await db.update(schema.organization).set({ templeSalesEnabled: on }).where(eq(schema.organization.id, org.id));
  else if (which === "same_day") await db.update(schema.organization).set({ templeSameDaySettle: on }).where(eq(schema.organization.id, org.id));
  else return fail("Unknown setting.");
  const label = which === "enabled" ? "Temple sale" : "Temple sale must be settled the same day";
  await logActivity(u.id, `${u.name} turned ${on ? "ON" : "OFF"} "${label}"`, {});
  revalidatePath("/", "layout");
  return ok(`${label}: ${on ? "ON" : "OFF"}`);
}
