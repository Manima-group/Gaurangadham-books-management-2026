"use server";

import { revalidatePath } from "next/cache";
import { and, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireApproved, requireCentral } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { H, lockHolders, lockKey } from "@/lib/stock";
import { insertMovements } from "@/lib/lots";
import { num, todayIST } from "@/lib/format";
import { DMG, TR, refRet, shelfForReturn } from "@/lib/returns";
import { templeConfirmers } from "@/lib/temple";

function qtys(fd: FormData, prefix: string) {
  const out = new Map<number, number>();
  const errors: Record<string, string> = {};
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith(prefix) || String(v).trim() === "") continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) errors[k] = "Whole number";
    else if (n > 0) out.set(Number(k.slice(prefix.length)), n);
  }
  return { out, errors };
}

async function centralPeople() {
  const r = await db.select({ id: schema.user.id }).from(schema.user)
    .where(and(eq(schema.user.isActive, true), or(eq(schema.user.role, "admin"), eq(schema.user.isCentralStoreSevak, true))));
  return r.map((x) => x.id);
}
const refresh = () => { revalidatePath("/returns"); revalidatePath("/central"); revalidatePath("/stock"); revalidatePath("/stock/sources"); };

/**
 * End of Drive: the Sector Sevak returns leftover shelf books. Central gets External (+ Unknown) copies, the Temple gets
 * Temple Store copies — chosen by source, oldest first. Central: on the way until confirmed. Temple: recorded at once.
 */
export async function sendReturns(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("manager", "admin");
  const dhamId = u.role === "manager" ? u.dhamId! : Number(fd.get("dhamId"));
  if (!dhamId) return fail("Please choose the Dham.");
  const clientKey = String(fd.get("clientKey") || "").slice(0, 64) || null;
  const reference = String(fd.get("reference") || "").trim().slice(0, 100) || null;
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const c = qtys(fd, "central_"), t = qtys(fd, "temple_"), dc = qtys(fd, "dcentral_"), dt = qtys(fd, "dtemple_");
  const bad = { ...c.errors, ...t.errors, ...dc.errors, ...dt.errors };
  if (Object.keys(bad).length) return fail("Some numbers are not valid.", undefined, bad);
  if (!c.out.size && !t.out.size && !dc.out.size && !dt.out.size) return fail("Type how many copies go back.");
  const date = todayIST();
  const res = await db.transaction(async (tx) => {
    await lockHolders(tx, [H.dham(dhamId), DMG(dhamId)]);
    if (clientKey) {
      const [dup] = await tx.select({ id: schema.dhamReturn.id }).from(schema.dhamReturn)
        .where(and(eq(schema.dhamReturn.sentBy, u.id), eq(schema.dhamReturn.clientKey, clientKey)));
      if (dup) return { dup: true };
    }
    const shelf = new Map((await shelfForReturn(dhamId, tx)).map((r) => [r.bookId, r]));
    const errs: Record<string, string> = {};
    for (const [b, n] of c.out) if (n > (shelf.get(b)?.central ?? 0)) errs[`central_${b}`] = `Only ${num(shelf.get(b)?.central ?? 0)} from Central`;
    for (const [b, n] of t.out) if (n > (shelf.get(b)?.temple ?? 0)) errs[`temple_${b}`] = `Only ${num(shelf.get(b)?.temple ?? 0)} from Temple`;
    for (const [b, n] of dc.out) if (n > (shelf.get(b)?.dCentral ?? 0)) errs[`dcentral_${b}`] = `Only ${num(shelf.get(b)?.dCentral ?? 0)} damaged`;
    for (const [b, n] of dt.out) if (n > (shelf.get(b)?.dTemple ?? 0)) errs[`dtemple_${b}`] = `Only ${num(shelf.get(b)?.dTemple ?? 0)} damaged`;
    if (Object.keys(errs).length) return { errs };
    const made: { target: "central" | "temple"; id: number; total: number }[] = [];
    for (const [target, m, dm] of [["central", c.out, dc.out], ["temple", t.out, dt.out]] as const) {
      if (!m.size && !dm.size) continue;
      const [r] = await tx.insert(schema.dhamReturn).values({
        dhamId, target, status: "on_the_way", reference, note,
        clientKey: clientKey ? `${clientKey}:${target}` : null, sentBy: u.id,
      }).returning({ id: schema.dhamReturn.id });
      const bookIds = [...new Set([...m.keys(), ...dm.keys()])];
      await tx.insert(schema.dhamReturnLine).values(bookIds.map((bookId) => {
        const qty = m.get(bookId) ?? 0;
        return { returnId: r.id, bookId, qtySent: qty, qtySentDamaged: dm.get(bookId) ?? 0 };
      }));
      const base = { movementDate: date, reference: `return:${r.id}`, createdBy: u.id, dhamId };
      // Damaged copies leave the Dham's damaged shelf; they were already taken out of usable stock when marked damaged.
      if (dm.size) await insertMovements(tx, [...dm].map(([bookId, qty]) => ({
        ...base, kind: "damaged_return" as const, bookId, qty, fromHolder: DMG(dhamId), toHolder: TR(r.id),
        note: `${refRet(r.id)} damaged copies back to ${target === "central" ? "Central" : "the Temple Store"}`,
      })), { sources: target === "central" ? ["external_central", "unknown"] : ["temple_store"] });
      if (m.size) await insertMovements(tx, [...m].map(([bookId, qty]) => target === "central"
        ? { ...base, kind: "transfer_out" as const, bookId, qty, fromHolder: H.dham(dhamId), toHolder: TR(r.id), note: `${refRet(r.id)} back to Central` }
        : { ...base, kind: "transfer_out" as const, bookId, qty, fromHolder: H.dham(dhamId), toHolder: TR(r.id), note: `${refRet(r.id)} back to the Temple Store (on the way)` }),
        { sources: target === "central" ? ["external_central", "unknown"] : ["temple_store"] });
      made.push({ target, id: r.id, total: [...m.values(), ...dm.values()].reduce((a, b) => a + b, 0) });
    }
    return { made };
  });
  if ("dup" in res) return ok("Already sent ✓");
  if ("errs" in res) return fail("Some numbers are more than the shelf has.", "Take books back from devotees first, or lower the number.", res.errs);
  const [d] = await db.select({ name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  for (const m of res.made) {
    await logActivity(u.id, `${u.name}: ${num(m.total)} books from ${d?.name} returned to ${m.target === "central" ? "Central" : "the Temple Store"} (on the way) — ${refRet(m.id)}`, { dhamId });
    if (m.target === "central") await notify(await centralPeople(), `Books coming back to Central — ${refRet(m.id)} 📦`, `${num(m.total)} books from ${d?.name}. Confirm when they arrive.`, "/returns");
    else await notify(await templeConfirmers(), `Books coming back to the Temple Store — ${refRet(m.id)} 🛕`, `${num(m.total)} books from ${d?.name}. Count them and confirm.`, "/temple/dhams#returns");
  }
  refresh();
  const parts = res.made.map((m) => `${num(m.total)} to ${m.target === "central" ? "Central" : "the Temple Store"} (on the way)`);
  return ok(`Returned: ${parts.join(", ")} ✓`, res.made.some((m) => m.target === "central") ? "Central will confirm what arrived." : "The Temple Store Sevak will confirm what arrived.");
}

/** Central Store Sevak confirms a Dham's return: received → Central, damaged → written off, short → back to the Dham. */
export async function receiveReturn(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireCentral();
  const id = Number(fd.get("id"));
  const recv = qtys(fd, "recv_"), dmg = qtys(fd, "dmg_");
  if (Object.keys({ ...recv.errors, ...dmg.errors }).length) return fail("Some numbers are not valid.", undefined, { ...recv.errors, ...dmg.errors });
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const date = todayIST();
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `return:${id}`);
    const [r] = await tx.select().from(schema.dhamReturn).where(eq(schema.dhamReturn.id, id));
    if (!r || r.target !== "central") return { err: "Not found." };
    if (r.status !== "on_the_way") return { err: "Already confirmed." };
    const lines = await tx.select().from(schema.dhamReturnLine).where(eq(schema.dhamReturnLine.returnId, id));
    const errs: Record<string, string> = {};
    const plan = lines.map((l) => {
      const a = recv.out.get(l.bookId) ?? 0, b = dmg.out.get(l.bookId) ?? 0;
      if (a + b > l.qtySent) errs[`recv_${l.bookId}`] = `Only ${l.qtySent} sent`;
      return { l, a, b, short: l.qtySent - a - b };
    });
    if (Object.keys(errs).length) return { errs };
    const issues = plan.some((p) => p.b || p.short);
    if (issues && !note) return { errs: { note: "Write what was short or damaged" } };
    await lockHolders(tx, [TR(id), H.central, H.dham(r.dhamId)]);
    // Arrivals at Central belong to Central (dhamId null), so the Dham's totals don't count them as "received".
    const base = { movementDate: date, reference: `return:${id}`, createdBy: u.id, dhamId: null as number | null };
    await insertMovements(tx, plan.flatMap((p) => [
      ...(p.a ? [{ ...base, kind: "transfer_in" as const, bookId: p.l.bookId, qty: p.a, fromHolder: TR(id), toHolder: H.central, note: `${refRet(id)} received at Central` }] : []),
      ...(p.b ? [{ ...base, kind: "damaged" as const, bookId: p.l.bookId, qty: p.b, fromHolder: TR(id), toHolder: "damaged", note: `${refRet(id)} damaged on arrival` }] : []),
      ...(p.l.qtySentDamaged ? [{ ...base, kind: "damaged" as const, bookId: p.l.bookId, qty: p.l.qtySentDamaged, fromHolder: TR(id), toHolder: "damaged", note: `${refRet(id)} sent back damaged` }] : []),
      ...(p.short ? [{ ...base, dhamId: r.dhamId, kind: "transfer_return" as const, bookId: p.l.bookId, qty: p.short, fromHolder: TR(id), toHolder: H.dham(r.dhamId), note: `${refRet(id)} short — back to the Dham` }] : []),
    ]));
    for (const p of plan) await tx.update(schema.dhamReturnLine).set({ qtyReceived: p.a, qtyDamaged: p.b, qtyShort: p.short }).where(eq(schema.dhamReturnLine.id, p.l.id));
    await tx.update(schema.dhamReturn).set({ status: issues ? "partly_received" : "received", receivedBy: u.id, receivedAt: new Date(), receiveNote: note }).where(eq(schema.dhamReturn.id, id));
    return { r, got: plan.reduce((a, p) => a + p.a, 0), issues };
  });
  if ("err" in res) return fail(res.err!);
  if ("errs" in res) return fail("Please check the numbers.", "Received + damaged can't be more than sent. A note is needed for short or damaged copies.", res.errs);
  await logActivity(u.id, `${u.name} received ${num(res.got)} returned books at Central (${refRet(id)})${res.issues ? " with differences" : ""}`, { dhamId: res.r.dhamId });
  await notify(await dhamManagers(res.r.dhamId), `${refRet(id)} received at Central${res.issues ? " with differences" : " ✓"}`, note ?? undefined, "/returns");
  refresh();
  return ok(`${num(res.got)} books added to Central ✓`, res.issues ? "Short copies went back to the Dham; damaged copies were written off." : undefined);
}

/** Temple Store Sevak (or Chakra Sevak) confirms a Dham's return to the Temple Store: received → Temple Store, damaged → written off, short → back to the Dham. */
export async function receiveTempleReturn(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("devotee", "manager", "admin", "temple_store");
  if (!u.isTempleStore || u.readOnly) return fail("Only the Temple Store Sevak can confirm.");
  const id = Number(fd.get("id"));
  const recv = qtys(fd, "recv_"), dmg = qtys(fd, "dmg_");
  if (Object.keys({ ...recv.errors, ...dmg.errors }).length) return fail("Some numbers are not valid.", undefined, { ...recv.errors, ...dmg.errors });
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const date = todayIST();
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `return:${id}`);
    const [r] = await tx.select().from(schema.dhamReturn).where(eq(schema.dhamReturn.id, id));
    if (!r || r.target !== "temple") return { err: "Not found." };
    if (r.status !== "on_the_way") return { err: "Already confirmed." };
    const lines = await tx.select().from(schema.dhamReturnLine).where(eq(schema.dhamReturnLine.returnId, id));
    const errs: Record<string, string> = {};
    const plan = lines.map((l) => {
      const typed = fd.get(`recv_${l.bookId}`);
      const a = typed === null || String(typed).trim() === "" ? l.qtySent : (recv.out.get(l.bookId) ?? 0);
      const b = dmg.out.get(l.bookId) ?? 0;
      if (a + b > l.qtySent) errs[`recv_${l.bookId}`] = `Only ${l.qtySent} sent`;
      return { l, a, b, short: l.qtySent - a - b };
    });
    if (Object.keys(errs).length) return { errs };
    const issues = plan.some((p) => p.b || p.short);
    if (issues && !note) return { errs: { note: "Write what was short or damaged" } };
    await lockHolders(tx, [TR(id), H.dham(r.dhamId)]);
    const base = { movementDate: date, reference: `return:${id}`, createdBy: u.id, dhamId: r.dhamId };
    await insertMovements(tx, plan.flatMap((p) => [
      ...(p.a ? [{ ...base, kind: "returned_temple" as const, bookId: p.l.bookId, qty: p.a, fromHolder: TR(id), toHolder: "temple", note: `${refRet(id)} received at the Temple Store` }] : []),
      ...(p.b ? [{ ...base, kind: "damaged" as const, bookId: p.l.bookId, qty: p.b, fromHolder: TR(id), toHolder: "damaged", note: `${refRet(id)} damaged on arrival` }] : []),
      ...(p.l.qtySentDamaged ? [{ ...base, kind: "damaged" as const, bookId: p.l.bookId, qty: p.l.qtySentDamaged, fromHolder: TR(id), toHolder: "damaged", note: `${refRet(id)} sent back damaged` }] : []),
      ...(p.short ? [{ ...base, kind: "transfer_return" as const, bookId: p.l.bookId, qty: p.short, fromHolder: TR(id), toHolder: H.dham(r.dhamId), note: `${refRet(id)} short — back to the Dham` }] : []),
    ]));
    for (const p of plan) await tx.update(schema.dhamReturnLine).set({ qtyReceived: p.a, qtyDamaged: p.b, qtyShort: p.short }).where(eq(schema.dhamReturnLine.id, p.l.id));
    await tx.update(schema.dhamReturn).set({ status: issues ? "partly_received" : "received", receivedBy: u.id, receivedAt: new Date(), receiveNote: note }).where(eq(schema.dhamReturn.id, id));
    return { r, got: plan.reduce((a, p) => a + p.a, 0), issues };
  });
  if ("err" in res) return fail(res.err!);
  if ("errs" in res) return fail("Please check the numbers.", "Received + damaged can't be more than sent. A note is needed for short or damaged copies.", res.errs);
  await logActivity(u.id, `${u.name} received ${num(res.got)} returned books at the Temple Store (${refRet(id)})${res.issues ? " with differences" : ""}`, { dhamId: res.r.dhamId });
  await notify(await dhamManagers(res.r.dhamId), `${refRet(id)} received at the Temple Store${res.issues ? " with differences" : " ✓"}`, note ?? undefined, "/returns");
  revalidatePath("/temple/dhams");
  refresh();
  return ok(`${num(res.got)} books received back at the Temple Store ✓`, res.issues ? "Short copies went back to the Dham; damaged copies were written off." : undefined);
}
