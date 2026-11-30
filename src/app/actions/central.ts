"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireApproved, requireCentral, requireUser } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { H, holderStock, lockHolders, lockKey } from "@/lib/stock";
import { insertMovements } from "@/lib/lots";
import { num, todayIST } from "@/lib/format";

const CT = (id: number) => `transit:c${id}`;
const refC = (id: number) => `CS-${String(id).padStart(5, "0")}`;
const refR = (id: number) => `CR-${String(id).padStart(5, "0")}`;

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

/** Everyone who runs the Central Store (Chakra Sevaks + Central Store Sevaks). */
async function centralPeople() {
  const r = await db.select({ id: schema.user.id }).from(schema.user)
    .where(and(eq(schema.user.isActive, true), or(eq(schema.user.role, "admin"), eq(schema.user.isCentralStoreSevak, true))));
  return r.map((x) => x.id);
}
const refresh = () => { revalidatePath("/central"); revalidatePath("/central/request"); };

/** Sector Sevak asks Central for books for their Dham. */
export async function requestFromCentral(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager");
  const { out, errors } = qtys(fd, "qty_");
  if (Object.keys(errors).length) return fail("Some numbers are not valid.", undefined, errors);
  if (!out.size) return fail("Type how many copies you need.");
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const id = await db.transaction(async (tx) => {
    const [r] = await tx.insert(schema.centralRequest).values({ dhamId: u.dhamId!, requestedBy: u.id, note }).returning({ id: schema.centralRequest.id });
    await tx.insert(schema.centralRequestLine).values([...out].map(([bookId, q]) => ({ requestId: r.id, bookId, qtyRequested: q })));
    return r.id;
  });
  const total = [...out.values()].reduce((a, b) => a + b, 0);
  await logActivity(u.id, `${u.name} requested ${num(total)} books from Central (${refR(id)})`, { dhamId: u.dhamId });
  await notify(await centralPeople(), `Book request ${refR(id)} from ${u.dhamName}`, `${num(total)} books. Please send or decline.`, "/central");
  refresh();
  return ok(`Request ${refR(id)} sent to Central.`, "You'll be told when the books are on the way.");
}

export async function cancelCentralRequest(fd: FormData) {
  const u = await requireUser("manager", "admin");
  const id = Number(fd.get("id"));
  await db.update(schema.centralRequest).set({ status: "cancelled", closedAt: new Date() })
    .where(and(eq(schema.centralRequest.id, id), eq(schema.centralRequest.status, "requested"), u.role === "admin" ? undefined : eq(schema.centralRequest.dhamId, u.dhamId ?? -1)));
  refresh();
}

export async function declineCentralRequest(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireCentral();
  const id = Number(fd.get("id"));
  const reason = String(fd.get("reason") || "").trim().slice(0, 300);
  if (!reason) return fail("Please write why.", undefined, { reason: "Needed" });
  const [r] = await db.update(schema.centralRequest).set({ status: "declined", declineReason: reason, closedAt: new Date() })
    .where(and(eq(schema.centralRequest.id, id), inArray(schema.centralRequest.status, ["requested", "partly_sent"]))).returning();
  if (!r) return fail("This request is already closed.");
  await notify([r.requestedBy], `Central declined ${refR(id)}`, reason, "/central/request");
  await logActivity(u.id, `${u.name} declined ${refR(id)}: ${reason}`, { dhamId: r.dhamId });
  refresh();
  return ok("Request declined.");
}

/** Central Store Sevak / Chakra Sevak sends books to a Dham — for a request or on their own. No approval. */
export async function sendFromCentral(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireCentral();
  const dhamId = Number(fd.get("dhamId"));
  const requestId = Number(fd.get("requestId")) || null;
  const clientKey = String(fd.get("clientKey") || "").slice(0, 64) || null;
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const { out, errors } = qtys(fd, "send_");
  if (Object.keys(errors).length) return fail("Some numbers are not valid.", undefined, errors);
  if (!dhamId) return fail("Please choose the Dham.", undefined, { dhamId: "Choose" });
  if (!out.size) return fail("Type how many copies to send.");
  const date = todayIST();
  const res = await db.transaction(async (tx) => {
    if (clientKey) {
      const [dup] = await tx.select({ id: schema.centralShipment.id }).from(schema.centralShipment)
        .where(and(eq(schema.centralShipment.sentBy, u.id), eq(schema.centralShipment.clientKey, clientKey)));
      if (dup) return { dup: dup.id };
    }
    await lockHolders(tx, [H.central]);
    const stock = await holderStock(H.central, tx);
    const short: Record<string, string> = {};
    for (const [b, q] of out) if (q > (stock.get(b) ?? 0)) short[`send_${b}`] = `Only ${num(stock.get(b) ?? 0)} in Central`;
    if (Object.keys(short).length) return { short };
    if (requestId) {
      const [r] = await tx.select().from(schema.centralRequest).where(eq(schema.centralRequest.id, requestId));
      if (!r || r.dhamId !== dhamId || !["requested", "partly_sent"].includes(r.status)) return { err: "This request is closed." };
    }
    const [s] = await tx.insert(schema.centralShipment).values({ requestId, dhamId, sentBy: u.id, clientKey, note }).returning({ id: schema.centralShipment.id });
    await tx.insert(schema.centralShipmentLine).values([...out].map(([bookId, q]) => ({ shipmentId: s.id, bookId, qtySent: q })));
    await insertMovements(tx, [...out].map(([bookId, q]) => ({
      kind: "transfer_out" as const, bookId, qty: q, fromHolder: H.central, toHolder: CT(s.id), dhamId: null,
      movementDate: date, reference: `central:${s.id}`, note: `${refC(s.id)} sent`, createdBy: u.id,
    })));
    if (requestId) {
      // Fully sent when every requested book has had at least its requested copies sent.
      const [{ open }] = (await tx.execute(sql`select count(*)::int as open from central_request_line l
        where l.request_id = ${requestId} and l.qty_requested > coalesce((select sum(sl.qty_sent) from central_shipment_line sl join central_shipment s on s.id = sl.shipment_id where s.request_id = ${requestId} and sl.book_id = l.book_id), 0)`)) as unknown as { open: number }[];
      await tx.update(schema.centralRequest).set(Number(open) ? { status: "partly_sent" } : { status: "sent", closedAt: new Date() }).where(eq(schema.centralRequest.id, requestId));
    }
    return { id: s.id };
  });
  if ("dup" in res) return ok("Already sent ✓");
  if ("short" in res) return fail("Not enough copies in Central.", undefined, res.short);
  if ("err" in res) return fail(res.err!);
  const total = [...out.values()].reduce((a, b) => a + b, 0);
  const [d] = await db.select({ name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  await logActivity(u.id, `${u.name} sent ${num(total)} books from Central to ${d?.name} (${refC(res.id)})`, { dhamId });
  await notify(await dhamManagers(dhamId), `Books on the way from Central — ${refC(res.id)} 🚚`, `${num(total)} books. Confirm when they arrive.`, "/central/request");
  refresh();
  return ok(`${num(total)} books sent to ${d?.name} ✓`, "They are on the way until the Dham confirms.");
}

/** The Dham's Sector Sevak confirms what arrived: received → Dham store, damaged → written off, short → back to Central. */
export async function receiveFromCentral(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("manager", "admin");
  const id = Number(fd.get("id"));
  const recv = qtys(fd, "recv_");
  const dmg = qtys(fd, "dmg_");
  if (Object.keys({ ...recv.errors, ...dmg.errors }).length) return fail("Some numbers are not valid.", undefined, { ...recv.errors, ...dmg.errors });
  const note = String(fd.get("note") || "").trim().slice(0, 300) || null;
  const date = todayIST();
  const res = await db.transaction(async (tx) => {
    await lockKey(tx, `central:${id}`);
    const [s] = await tx.select().from(schema.centralShipment).where(eq(schema.centralShipment.id, id));
    if (!s) return { err: "Not found." };
    if (u.role === "manager" && s.dhamId !== u.dhamId) return { err: "Only the receiving Dham's Sector Sevak can confirm." };
    if (s.status !== "on_the_way") return { err: "Already confirmed." };
    const lines = await tx.select().from(schema.centralShipmentLine).where(eq(schema.centralShipmentLine.shipmentId, id));
    const errs: Record<string, string> = {};
    const plan = lines.map((l) => {
      const r = recv.out.get(l.bookId) ?? 0, d = dmg.out.get(l.bookId) ?? 0;
      if (r + d > l.qtySent) errs[`recv_${l.bookId}`] = `Only ${l.qtySent} sent`;
      return { l, r, d, short: l.qtySent - r - d };
    });
    if (Object.keys(errs).length) return { errs };
    const issues = plan.some((p) => p.d || p.short);
    if (issues && !note) return { errs: { note: "Write what was short or damaged" } };
    await lockHolders(tx, [CT(id), H.dham(s.dhamId), H.central]);
    const base = { movementDate: date, reference: `central:${id}`, createdBy: u.id };
    await insertMovements(tx, plan.flatMap((p) => [
      ...(p.r ? [{ ...base, kind: "assign_dham" as const, bookId: p.l.bookId, qty: p.r, fromHolder: CT(id), toHolder: H.dham(s.dhamId), dhamId: s.dhamId, note: `${refC(id)} received` }] : []),
      ...(p.d ? [{ ...base, kind: "damaged" as const, bookId: p.l.bookId, qty: p.d, fromHolder: CT(id), toHolder: "damaged", dhamId: s.dhamId, note: `${refC(id)} damaged on arrival` }] : []),
      ...(p.short ? [{ ...base, kind: "transfer_return" as const, bookId: p.l.bookId, qty: p.short, fromHolder: CT(id), toHolder: H.central, dhamId: null, note: `${refC(id)} short — back to Central` }] : []),
    ]));
    for (const p of plan) await tx.update(schema.centralShipmentLine).set({ qtyReceived: p.r, qtyDamaged: p.d, qtyShort: p.short }).where(eq(schema.centralShipmentLine.id, p.l.id));
    await tx.update(schema.centralShipment).set({ status: issues ? "partly_received" : "received", receivedBy: u.id, receivedAt: new Date(), receiveNote: note }).where(eq(schema.centralShipment.id, id));
    return { s, got: plan.reduce((a, p) => a + p.r, 0), issues };
  });
  if ("err" in res) return fail(res.err!);
  if ("errs" in res) return fail("Please check the numbers.", "Received + damaged can't be more than sent. A note is needed for short or damaged copies.", res.errs);
  await logActivity(u.id, `${u.name} received ${num(res.got)} books from Central (${refC(id)})${res.issues ? " with differences" : ""}`, { dhamId: res.s.dhamId });
  await notify([res.s.sentBy], `${refC(id)} received${res.issues ? " with differences" : " ✓"}`, note ?? undefined, "/central");
  refresh();
  return ok(`${num(res.got)} books added to your Dham ✓`, res.issues ? "Short copies went back to Central; damaged copies were written off." : undefined);
}
