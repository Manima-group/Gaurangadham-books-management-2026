"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { requireApproved, requireUser } from "@/lib/session";
import { logActivity, notify, dhamManagers, admins } from "@/lib/activity";
import { H, holderStock, lockHolders, pendingReportedQty } from "@/lib/stock";
import { findCampaign } from "@/lib/campaign";
import { reverseMovements } from "@/lib/ledger";
import { CENTRAL_FIX } from "@/lib/central-fix";
import { availableFor } from "@/lib/transfers";
import { mayHoldBooks } from "@/lib/access";
import { createLot, insertMovements, SOURCE_LABEL } from "@/lib/lots";
import { fmtDate, inr, num, todayIST } from "@/lib/format";

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Please choose a date.")
  .refine((v) => v <= todayIST(), "The date cannot be in the future.");

/** Reads qty_<bookId> fields into a list of positive quantities. */
function readQtys(fd: FormData) {
  const out: { bookId: number; qty: number }[] = [];
  const errors: Record<string, string> = {};
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("qty_")) continue;
    const raw = String(v).trim();
    if (!raw) continue;
    const n = Number(raw);
    const bookId = Number(k.slice(4));
    if (!Number.isInteger(n) || n < 0) errors[k] = "Enter a whole number";
    else if (n > 0) out.push({ bookId, qty: n });
  }
  return { lines: out, errors };
}

function summary(lines: { title: string; qty: number }[]) {
  return lines.map((l) => `${num(l.qty)} × ${l.title}`).join(", ");
}

/* ---------------- STEP 2: Receive Books ---------------- */

export async function receiveBooks(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("admin", "manager", "devotee");
  if (u.role === "devotee" && !u.isCentral) return fail("You can't receive books into a store.");
  const p = z
    .object({
      bookId: z.coerce.number({ invalid_type_error: "Please choose a book." }).int().positive("Please choose a book."),
      qty: z.coerce.number({ invalid_type_error: "Enter how many copies arrived." }).int("Enter a whole number.").positive("Enter how many copies arrived."),
      date: dateField,
      destination: z.string().default("central"),
      source: z.enum(["external_central", "temple_store", "dham_own"], { errorMap: () => ({ message: "Please choose where these books came from." }) }),
      reference: z.string().trim().optional(),
      note: z.string().trim().optional(),
    })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const d = p.data;

  // Central: Chakra Sevak or Central Store Sevak. A Sector Sevak receives into their own Dham.
  let dhamId: number | null = null;
  if (d.destination === "central") {
    if (!u.isCentral) dhamId = u.dhamId;
  } else if (u.role === "admin") dhamId = Number(d.destination);
  else if (u.role === "manager") dhamId = u.dhamId;
  else return fail("You can receive only into the Central Store.");
  // External books come only through the Central Store.
  if (dhamId && d.source === "external_central")
    return fail("External books come only through the Central Store.", "Into a Dham, choose Temple Store — or request the books from Central.", { source: "Temple Store only" });
  // A Dham's own books (e.g. last year's stock) belong to that Dham, so they can only be received into a Dham.
  if (!dhamId && d.source === "dham_own")
    return fail("Dham's own books can only be received into a Dham.", "Choose the Dham these books belong to.", { source: "Choose a Dham" });

  const [b] = await db.select().from(schema.book).where(eq(schema.book.id, d.bookId));
  if (!b) return fail("Please choose a book from the list.");
  let placeName = "the Central Store";
  if (dhamId) {
    const [dh] = await db.select().from(schema.dham).where(eq(schema.dham.id, dhamId));
    if (!dh) return fail("Please choose where the books arrived.");
    placeName = dh.name;
  }
  const campaign = await findCampaign(dhamId, d.date);
  const into = dhamId ? H.dham(dhamId) : H.central;
  await db.transaction(async (tx) => {
    // Every receipt is its own source lot, so its origin follows the copies everywhere.
    const lotId = await createLot(tx, { bookId: b.id, source: d.source, qty: d.qty, into, reference: d.reference || null, by: u.id, ownerDhamId: dhamId });
    await insertMovements(tx, [
      {
        kind: "received",
        bookId: b.id,
        qty: d.qty,
        fromHolder: "external",
        toHolder: into,
        dhamId,
        campaignId: campaign?.id,
        movementDate: d.date,
        reference: d.reference || null,
        note: d.note || null,
        createdBy: u.id,
        lotId,
      },
    ]);
  });
  await logActivity(u.id, `${u.name} received ${num(d.qty)} copies of "${b.title}" at ${placeName} (${SOURCE_LABEL[d.source]})`, { dhamId });
  // Own books are recorded at once; the Chakra Sevak is told (user rule 2026-12-13: notification, no approval).
  if (d.source === "dham_own")
    await notify((await admins()).filter((id) => id !== u.id), `${placeName} added its own books`,
      `${num(d.qty)} × ${b.title} (${b.language}) — Dham's own copies: counted in stock and sales, money not owed to the temple.`, "/stock/sources?source=dham_own");
  revalidatePath("/stock");
  const stock = await holderStock(dhamId ? H.dham(dhamId) : H.central);
  return ok(
    `Successfully received ${num(d.qty)} copies of ${b.title}.`,
    `${placeName} now has ${num(stock.get(b.id) ?? 0)} copies of ${b.title} available.`,
    dhamId
      ? { label: "Assign these books to devotees", href: "/stock/assign-devotees" }
      : { label: "Send these books to a Dham", href: "/stock/assign-dham" },
  );
}

/* ---------------- STEP 3: Assign Books to Dham ---------------- */

export async function assignToDham(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const dhamId = Number(fd.get("dhamId"));
  const date = String(fd.get("date") || todayIST());
  const note = String(fd.get("note") || "").trim() || null;
  if (!dhamId) return fail("Please choose the Dham.", undefined, { dhamId: "Please choose the Dham." });
  const [dh] = await db.select().from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!dh) return fail("Please choose the Dham.");
  const { lines, errors } = readQtys(fd);
  if (Object.keys(errors).length) return fail("Some quantities are not valid.", "Please enter whole numbers only.", errors);
  if (!lines.length) return fail("Please enter how many copies to send.", "Type a quantity next to at least one book.");

  const books = await db.select().from(schema.book).where(inArray(schema.book.id, lines.map((l) => l.bookId)));
  const title = (id: number) => books.find((b) => b.id === id)?.title ?? "Book";
  const campaign = await findCampaign(dhamId, date);

  // Check-and-take inside one transaction, holding a lock on the Central Store,
  // so two people sending books at the same moment can never over-allocate.
  const short = await db.transaction(async (tx) => {
    await lockHolders(tx, [H.central]);
    const central = await holderStock(H.central, tx);
    const short: Record<string, string> = {};
    for (const l of lines) {
      const have = central.get(l.bookId) ?? 0;
      if (l.qty > have) short[`qty_${l.bookId}`] = `Only ${num(have)} available in the Central Store`;
    }
    if (Object.keys(short).length) return short;
    await insertMovements(tx, 
    lines.map((l) => ({
      kind: "assign_dham" as const,
      bookId: l.bookId,
      qty: l.qty,
      fromHolder: H.central,
      toHolder: H.dham(dhamId),
      dhamId,
      campaignId: campaign?.id,
      movementDate: date,
      note,
      createdBy: u.id,
    })),
    );
    return null;
  });
  if (short)
    return fail("You are sending more books than are available.", "Please reduce the highlighted quantities, or receive more books first.", short);
  const named = lines.map((l) => ({ title: title(l.bookId), qty: l.qty }));
  await logActivity(u.id, `${u.name} sent ${summary(named)} to ${dh.name}`, { dhamId });
  await notify(await dhamManagers(dhamId), `New books for ${dh.name}`, summary(named), "/stock");
  revalidatePath("/stock");
  const totalQty = lines.reduce((a, l) => a + l.qty, 0);
  return ok(
    `${num(totalQty)} books assigned to ${dh.name}.`,
    `${summary(named)}. The Sector Sevak has been notified and can now give these books to devotees.`,
    { label: "View Book Stock", href: "/stock" },
  );
}

/* ---------------- STEP 4: Assign Books to Devotees ---------------- */

export async function assignToDevotee(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin", "manager");
  const devoteeId = String(fd.get("devoteeId") || "");
  const date = String(fd.get("date") || todayIST());
  const note = String(fd.get("note") || "").trim() || null;
  if (!devoteeId) return fail("Please choose the devotee.", undefined, { devoteeId: "Please choose the devotee." });
  const [dev] = await db
    .select()
    .from(schema.user)
    .where(and(eq(schema.user.id, devoteeId), inArray(schema.user.role, ["devotee", "manager"])));
  if (!dev || !dev.dhamId) return fail("Please choose the devotee.");
  if (u.role === "manager" && dev.dhamId !== u.dhamId) return fail("This devotee belongs to another Dham.");
  if (!mayHoldBooks(dev)) return fail(`Books can't be given to ${dev.name}.`, "Book Distribution is not turned on for them (or their registration is not approved).");
  const dhamId = dev.dhamId;

  const { lines, errors } = readQtys(fd);
  if (Object.keys(errors).length) return fail("Some quantities are not valid.", "Please enter whole numbers only.", errors);
  if (!lines.length) return fail("Please enter how many copies to give.", "Type a quantity next to at least one book.");

  const books = await db.select().from(schema.book).where(inArray(schema.book.id, lines.map((l) => l.bookId)));
  const title = (id: number) => books.find((b) => b.id === id)?.title ?? "Book";
  const campaign = await findCampaign(dhamId, date);

  // Lock the Dham store while checking and taking, so simultaneous assignments can't over-allocate.
  const short = await db.transaction(async (tx) => {
    await lockHolders(tx, [H.dham(dhamId)]);
    // Copies approved for a Books Transfer are reserved and can't be given out.
    const store = await availableFor(H.dham(dhamId), tx);
    const short: Record<string, string> = {};
    for (const l of lines) {
      const have = Math.max(store.get(l.bookId) ?? 0, 0);
      if (l.qty > have) short[`qty_${l.bookId}`] = `Only ${num(have)} available in the Dham`;
    }
    if (Object.keys(short).length) return short;
    await insertMovements(tx, 
    lines.map((l) => ({
      kind: "assign_devotee" as const,
      bookId: l.bookId,
      qty: l.qty,
      fromHolder: H.dham(dhamId),
      toHolder: H.devotee(devoteeId),
      dhamId,
      devoteeId,
      campaignId: campaign?.id,
      movementDate: date,
      note,
      createdBy: u.id,
    })),
    );
    return null;
  });
  if (short) return fail("You are giving more books than the Dham has.", "Please reduce the highlighted quantities.", short);
  const named = lines.map((l) => ({ title: title(l.bookId), qty: l.qty }));
  await logActivity(u.id, `${u.name} gave ${summary(named)} to ${dev.name}`, { dhamId });
  await notify([devoteeId], "New books given to you 📚", summary(named), "/my/books");
  revalidatePath("/stock");
  return ok(
    `Books assigned to ${dev.name}: ${summary(named)}.`,
    `${dev.name.split(" ")[0]} can see these books on their phone right away and record sales for them.`,
    { label: "Assign books to another devotee", href: "/stock/assign-devotees" },
  );
}

/* ---------------- Take books back from a devotee ---------------- */

export async function takeBack(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin", "manager");
  const devoteeId = String(fd.get("devoteeId") || "");
  const k = String(fd.get("kind") || "");
  // returned = good copies back to the Dham shelf; damaged = book kept at the Dham as damaged (counted in Balance,
  // sent back at end of drive); lost = book is gone, the devotee pays the book price.
  const kind: "damaged" | "returned" | "lost" = k === "damaged" ? "damaged" : k === "lost" ? "lost" : "returned";
  const note = String(fd.get("note") || "").trim();
  const [dev] = await db.select().from(schema.user).where(eq(schema.user.id, devoteeId));
  if (!dev || !dev.dhamId) return fail("Please choose the devotee.");
  if (u.role === "manager" && dev.dhamId !== u.dhamId) return fail("This devotee belongs to another Dham.");
  if (kind !== "returned" && !note) return fail("Please write what happened to the books.", undefined, { note: "Reason is required for damaged or lost books." });
  const { lines, errors } = readQtys(fd);
  if (Object.keys(errors).length) return fail("Some quantities are not valid.", undefined, errors);
  if (!lines.length) return fail("Please enter a quantity for at least one book.");
  const books = await db.select().from(schema.book).where(inArray(schema.book.id, lines.map((l) => l.bookId)));
  const priceOf = (id: number) => books.find((b) => b.id === id)?.pricePaise ?? 0;
  const date = todayIST();
  const short = await db.transaction(async (tx) => {
    await lockHolders(tx, [H.devotee(devoteeId)]);
    const hold = await availableFor(H.devotee(devoteeId), tx); // excludes copies reserved for a Books Transfer
    const pending = await pendingReportedQty(devoteeId, undefined, tx);
    const short: Record<string, string> = {};
    for (const l of lines) {
      const free = (hold.get(l.bookId) ?? 0) - (pending.get(l.bookId) ?? 0);
      if (l.qty > free) short[`qty_${l.bookId}`] = `Only ${num(Math.max(free, 0))} with the devotee`;
    }
    if (Object.keys(short).length) return short;
    const toHolder = kind === "damaged" ? `damaged:${dev.dhamId}` : kind === "lost" ? "lost" : H.dham(dev.dhamId!);
    await insertMovements(tx,
    lines.map((l) => ({
      kind,
      bookId: l.bookId,
      qty: l.qty,
      fromHolder: H.devotee(devoteeId),
      toHolder,
      dhamId: dev.dhamId,
      devoteeId,
      movementDate: date,
      note: note || null,
      createdBy: u.id,
    })),
    );
    if (kind === "lost")
      await tx.insert(schema.lostCharge).values(lines.map((l) => ({
        devoteeId, dhamId: dev.dhamId, bookId: l.bookId, qty: l.qty, amountPaise: l.qty * priceOf(l.bookId),
        note, createdBy: u.id,
      })));
    return null;
  });
  if (short) return fail("The devotee does not have that many copies.", "Some copies may be in a report that is still being reviewed.", short);
  const named = lines.map((l) => ({ title: books.find((b) => b.id === l.bookId)?.title ?? "Book", qty: l.qty }));
  const charge = lines.reduce((a, l) => a + l.qty * priceOf(l.bookId), 0);
  const verb = kind === "damaged" ? "kept at the Dham as damaged" : kind === "lost" ? `recorded as lost (${dev.name} pays ${inr(charge)})` : "returned to the Dham";
  await logActivity(u.id, `${u.name}: ${summary(named)} from ${dev.name} ${verb}`, { dhamId: dev.dhamId });
  await notify([devoteeId],
    kind === "damaged" ? "Books marked as damaged" : kind === "lost" ? `Lost books: please pay ${inr(charge)}` : "Books taken back by your Sector Sevak",
    kind === "lost" ? `${summary(named)} recorded as lost. ${inr(charge)} is added to the money you submit.` : summary(named),
    kind === "lost" ? "/money" : "/my/books");
  revalidatePath("/stock");
  return ok(`${summary(named)} ${verb}.`,
    kind === "lost" ? `${inr(charge)} is added to ${dev.name}'s money to submit, like a sale.` : kind === "damaged" ? "They stay counted in the Dham's Balance and can be sent back at the end of the drive." : "Stock has been updated for both the devotee and the Dham.");
}

/* ---------------- Undo a book movement ---------------- */

export async function undoMovement(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireApproved("admin", "manager", "devotee");
  const id = Number(fd.get("id"));
  const [m] = await db.select().from(schema.stockMovement).where(eq(schema.stockMovement.id, id));
  if (!m) return fail("This entry was not found.");
  // A Central Store Sevak may undo their own receipt at the Central Store; other undos stay with Sevaks.
  const ownCentral = u.isCentral && m.kind === "received" && m.toHolder === H.central && m.dhamId == null && m.createdBy === u.id;
  if (u.role === "devotee" && !ownCentral) return fail("Only your own Central Store entries can be undone.");
  if (m.reversedBy) return fail("This was already undone.");
  if (m.kind === "correction") return fail("An undo can't be undone. Record the books again instead.");
  if (m.kind === "lost") return fail("Lost books can't be undone here.", "The devotee was already charged for them. Ask the Chakra Sevak.");
  if (m.templeVisitId) return fail("This is part of a Temple sale.", "Undo or change it from the Temple sale page.");
  if (m.kind === "damaged_return") return fail("This is part of an End of Drive return.", "It can't be undone here.");
  if (m.kind.startsWith("transfer_")) return fail("This is part of a Dham transfer.", "Transfers can't be undone here. Ask the other Dham to send the books back with a new transfer.");
  if (m.reportId) return fail("This came from a daily report.", "Delete that report instead — its stock is reversed with it.");
  if (u.role === "manager" && m.dhamId !== u.dhamId && !ownCentral) return fail("This belongs to another Dham.");
  if (u.role === "manager" && m.kind === "assign_dham") return fail("Only the Chakra Sevak can undo books sent to a Dham.");
  if (m.reference?.startsWith("central:")) return fail("Central shipments can't be undone here.", "Use Books from Central (short copies go back to Central).");
  const err = await db.transaction((tx) => reverseMovements(tx, [id], u.id, `Undone by ${u.name}`));
  if (err) return fail("This can't be undone.", err);
  const [b] = await db.select({ title: schema.book.title }).from(schema.book).where(eq(schema.book.id, m.bookId));
  await logActivity(u.id, `${u.name} undid: ${num(m.qty)} × ${b?.title ?? "book"} (${m.kind.replace("_", " ")}, ${m.movementDate})`, { dhamId: m.dhamId });
  // Someone else's book receipt at the Central Store was wrong: caution them (notification + reminder on Receive Books).
  if (m.kind === "received" && m.toHolder === H.central && m.dhamId == null && m.createdBy !== u.id) {
    const [who] = await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(eq(schema.user.id, m.createdBy));
    const what = `${num(m.qty)} × ${b?.title ?? "book"} received on ${fmtDate(m.movementDate)}${m.reference ? ` (invoice ${m.reference})` : ""}`;
    await logActivity(u.id, `${u.name} undid a wrong Central Store entry by ${who?.name ?? "someone"} — ${what}`, { entity: CENTRAL_FIX, entityId: m.createdBy });
    if (who)
      await notify([who.id], "⚠️ Please be careful: your Central Store entry was undone",
        `${u.name} undid your entry of ${what} because it was wrong. Please enter it again correctly. Next time, check the book, the number of copies, the date and the invoice before you press Confirm.`,
        "/stock/receive");
  }
  revalidatePath("/stock");
  return ok("Undone.", `${num(m.qty)} × ${b?.title ?? "book"} moved back. Both entries stay in the history.`);
}
