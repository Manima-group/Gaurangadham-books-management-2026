"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSignedIn, requireUser } from "@/lib/session";
import { logActivity, notify } from "@/lib/activity";
import { fail, ok, type ActionState } from "@/lib/action";
import { todayIST } from "@/lib/format";
import { greetingFor } from "@/lib/greeting";
import type { GreetingView } from "@/components/greeting";

/**
 * The greeting was shown to the signed-in person: never show it to them again, on any phone.
 * Only their own "seen" mark is written, so it is fine for a Darshan Sevak too. Never throws.
 * No revalidate: a layout refresh is not needed while the greeting is open.
 */
export async function markGreetingSeen(id: number): Promise<void> {
  try {
    if (!Number.isInteger(id)) return;
    const u = await requireSignedIn();
    await db.insert(schema.greetingSeen).values({ greetingId: id, userId: u.selfId, seenAt: new Date() }).onConflictDoNothing();
  } catch {
    /* a greeting must never break the app */
  }
}

/** The app was left open and is looked at again: is there a greeting this person has not seen? */
export async function myGreeting(): Promise<GreetingView | null> {
  try {
    return await greetingFor((await requireSignedIn()).selfId);
  } catch {
    return null; // logged out meanwhile, or offline
  }
}

/** Chakra Sevak: greeting on / off. */
export async function setGreetingOn(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const on = fd.get("value") === "on";
  const [g] = await db.update(schema.greeting).set({ isOn: on }).where(eq(schema.greeting.id, Number(fd.get("id")) || 0)).returning();
  if (!g) return fail("Greeting not found.");
  await logActivity(u.id, `${u.name} turned the ${g.name} greeting ${on ? "ON" : "OFF"}`, {});
  revalidatePath("/greetings");
  return ok(`${g.name} greeting: ${on ? "ON" : "OFF, nobody sees it now"}`);
}

/** Chakra Sevak: bell + phone notification to everyone, once per greeting. */
export async function notifyGreeting(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const id = Number(fd.get("id")) || 0;
  const today = todayIST();
  const [g] = await db.select().from(schema.greeting).where(eq(schema.greeting.id, id));
  if (!g) return fail("Greeting not found.");
  if (!g.isOn || g.fromDate > today || g.toDate < today) return fail("This greeting is not showing today, so no notification was sent.");
  // Marked first (atomic), so two taps can never send it twice.
  const marked = await db.update(schema.greeting).set({ notifiedAt: new Date() }).where(and(eq(schema.greeting.id, id), isNull(schema.greeting.notifiedAt))).returning({ id: schema.greeting.id });
  if (!marked.length) return fail("The notification was already sent.");
  const people = await db.select({ id: schema.user.id }).from(schema.user).where(and(eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved")));
  await notify(people.map((p) => p.id), `${g.title} 🙏`, g.message, "/dashboard");
  await logActivity(u.id, `${u.name} sent the ${g.name} greeting notification to ${people.length} people`, {});
  revalidatePath("/greetings");
  return ok(`Sent to ${people.length} people 🙏`);
}
