"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireUser } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { inr, toPaise } from "@/lib/format";

const KEYS = { sevak_checks_sales: "sevakChecksSales", transfers_need_approval: "transfersNeedApproval", own_prices_allowed: "ownPricesAllowed", event_stalls_enabled: "eventStallsEnabled", temple_sales_enabled: "templeSalesEnabled" } as const;
const LABEL = { sevak_checks_sales: "Sector Sevak checks daily sales", transfers_need_approval: "Transfers need Sector Sevak approval", own_prices_allowed: "Dham can set its own book prices", event_stalls_enabled: "Event Stalls", temple_sales_enabled: "Temple sale" } as const;
/** Switches only a Chakra Sevak may change. */
const ADMIN_ONLY = new Set<string>(["own_prices_allowed", "event_stalls_enabled", "temple_sales_enabled"]);

/** Per-Dham switches. That Dham's Sector Sevak or a Chakra Sevak. */
export async function setDhamSwitch(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const dhamId = Number(fd.get("dhamId"));
  const key = String(fd.get("key")) as keyof typeof KEYS;
  const on = fd.get("value") === "on";
  if (!(key in KEYS)) return fail("Unknown setting.");
  if (u.role === "manager" && ADMIN_ONLY.has(key)) return fail("Only the Chakra Sevak can change this.");
  if (u.role === "manager" && u.dhamId !== dhamId) return fail("You can change only your own Dham.");
  const [d] = await db.update(schema.dham).set({ [KEYS[key]]: on }).where(eq(schema.dham.id, dhamId)).returning({ name: schema.dham.name });
  if (!d) return fail("Dham not found.");
  await logActivity(u.id, `${u.name} turned ${on ? "ON" : "OFF"} "${LABEL[key]}" for ${d.name}`, { dhamId });
  revalidatePath("/dham-settings");
  if (key === "event_stalls_enabled") {
    revalidatePath("/", "layout");
    await notify(await dhamManagers(dhamId), on ? "Event Stalls is turned on for your Dham" : "Event Stalls is turned off for your Dham",
        on ? "Open Event Stalls in the menu to create an event, add stalls and put devotees on them." : "Events and their teams are kept; they show again if it is turned on.", on ? "/events" : "/dashboard");
  }
  if (key === "temple_sales_enabled") {
    revalidatePath("/", "layout");
    await notify(await dhamManagers(dhamId), on ? "Temple sale is turned on for your Dham" : "Temple sale is turned off for your Dham",
        on ? "Turn on Temple sale for each person who sells at the temple (Dhams & Devotees → the person)." : "Visits already recorded are kept.", on ? "/people" : "/dashboard");
  }
  if (key === "own_prices_allowed") {
    await notify(await dhamManagers(dhamId), on ? "You can now set your Dham's own book prices" : "Dham's own book prices are turned off",
        on ? "Open Dham Settings → Dham book prices. The official price still goes back to the Central Store." : "Everyone in your Dham now collects the official price.", "/dham-settings/prices");
  }
  return ok(`${LABEL[key]}: ${on ? "ON" : "OFF"}`);
}

/** Sector Sevak: the Dham's own selling price per book. Empty = official price. Never below the official price. */
export async function saveDhamPrices(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager");
  const dhamId = u.dhamId;
  if (!dhamId || Number(fd.get("dhamId")) !== dhamId) return fail("You can change only your own Dham.");
  const [d] = await db.select({ name: schema.dham.name, allowed: schema.dham.ownPricesAllowed }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!d?.allowed) return fail("Own Dham prices are turned off.", "Ask your Chakra Sevak to turn on “Dham can set its own book prices”.");
  const books = await db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language, price: schema.book.pricePaise }).from(schema.book);
  const current = new Map((await db.select().from(schema.dhamBookPrice).where(eq(schema.dhamBookPrice.dhamId, dhamId))).map((r) => [r.bookId, r.pricePaise]));
  const errors: Record<string, string> = {};
  const set: { bookId: number; price: number }[] = [];
  const clear: number[] = [];
  const changes: string[] = [];
  for (const b of books) {
    const raw = fd.get(`price_${b.id}`);
    if (raw === null) continue; // not on the form
    const v = String(raw).trim().replace(/[₹,\s]/g, "");
    const old = current.get(b.id);
    if (!v) { if (old != null) { clear.push(b.id); changes.push(`${b.title} (${b.language}): back to official ${inr(b.price)}`); } continue; }
    const p = toPaise(v);
    if (!Number.isFinite(p) || p <= 0) { errors[`price_${b.id}`] = "Enter an amount in ₹, or leave empty"; continue; }
    if (p < b.price) { errors[`price_${b.id}`] = `Can't be lower than the official ${inr(b.price)}`; continue; }
    if (p > b.price * 5) { errors[`price_${b.id}`] = "Looks too high — check the amount"; continue; }
    if (p === b.price) { if (old != null) { clear.push(b.id); changes.push(`${b.title} (${b.language}): back to official ${inr(b.price)}`); } continue; }
    if (old !== p) { set.push({ bookId: b.id, price: p }); changes.push(`${b.title} (${b.language}): ${inr(p)} (official ${inr(b.price)})`); }
  }
  if (Object.keys(errors).length) return fail("Please check the highlighted prices.", "A Dham price can't be lower than the official price.", errors);
  if (!set.length && !clear.length) return ok("No price changed.");
  await db.transaction(async (tx) => {
    if (clear.length) await tx.delete(schema.dhamBookPrice).where(and(eq(schema.dhamBookPrice.dhamId, dhamId), inArray(schema.dhamBookPrice.bookId, clear)));
    for (const r of set)
      await tx.insert(schema.dhamBookPrice).values({ dhamId, bookId: r.bookId, pricePaise: r.price, updatedBy: u.id })
        .onConflictDoUpdate({ target: [schema.dhamBookPrice.dhamId, schema.dhamBookPrice.bookId], set: { pricePaise: r.price, updatedBy: u.id, updatedAt: new Date() } });
  });
  await logActivity(u.id, `${u.name} changed ${d.name} book prices: ${changes.join("; ")}`.slice(0, 1900), { dhamId });
  revalidatePath("/dham-settings/prices");
  revalidatePath("/my/sales");
  return ok(`${changes.length} ${changes.length === 1 ? "price" : "prices"} saved for ${d.name}.`, "New sales in your Dham use these prices. Past sales keep their price.");
}
