import "server-only";
import { and, count, desc, eq, gte, isNull, lte, notExists, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayIST } from "@/lib/format";
import { notify } from "@/lib/activity";
import type { GreetingView } from "@/components/greeting";

export type Greeting = typeof schema.greeting.$inferSelect;

export const toView = (g: Greeting): GreetingView => ({
  id: g.id, photo: g.photo, title: g.title, titleTe: g.titleTe, titleHi: g.titleHi, message: g.message, verse: g.verse, showPrabhupada: g.showPrabhupada,
});

/**
 * Today's greeting, if this person has not seen it yet. Never throws: if the tables are not
 * created yet, there is simply no greeting and the app opens as usual.
 */
export async function greetingFor(userId: string): Promise<GreetingView | null> {
  try {
    const today = todayIST();
    const g = schema.greeting;
    const s = schema.greetingSeen;
    const [row] = await db
      .select()
      .from(g)
      .where(and(
        eq(g.isOn, true), lte(g.fromDate, today), gte(g.toDate, today),
        notExists(db.select({ one: sql`1` }).from(s).where(and(eq(s.greetingId, g.id), eq(s.userId, userId)))),
      ))
      .orderBy(desc(g.fromDate), desc(g.id))
      .limit(1);
    return row ? toView(row) : null;
  } catch {
    return null;
  }
}

/** All greetings with how many people saw each, newest first. null when the SQL has not been run yet. */
export async function greetingsWithSeen(): Promise<(Greeting & { seen: number })[] | null> {
  try {
    const [rows, seen] = await Promise.all([
      db.select().from(schema.greeting).orderBy(desc(schema.greeting.fromDate), desc(schema.greeting.id)),
      db.select({ id: schema.greetingSeen.greetingId, n: count() }).from(schema.greetingSeen).groupBy(schema.greetingSeen.greetingId),
    ]);
    const by = new Map(seen.map((x) => [x.id, x.n]));
    return rows.map((g) => ({ ...g, seen: by.get(g.id) ?? 0 }));
  } catch {
    return null;
  }
}

/** Greeting ids whose notification goes by itself. null when the second SQL has not been run yet. */
export async function autoPushIds(): Promise<Set<number> | null> {
  try {
    return new Set((await db.select().from(schema.greetingAutoPush)).map((r) => r.greetingId));
  } catch {
    return null;
  }
}

/** Bell + phone notification to everyone. Once per greeting, ever: null = it was already sent. */
export async function sendGreetingNotification(g: Greeting): Promise<number | null> {
  // Marked first (atomic), so two taps, or a tap and the morning job, can never send it twice.
  const marked = await db.update(schema.greeting).set({ notifiedAt: new Date() }).where(and(eq(schema.greeting.id, g.id), isNull(schema.greeting.notifiedAt))).returning({ id: schema.greeting.id });
  if (!marked.length) return null;
  const people = await db.select({ id: schema.user.id }).from(schema.user).where(and(eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved")));
  await notify(people.map((p) => p.id), `${g.title} 🙏`, g.message, "/dashboard");
  return people.length;
}

/** Morning job: send the notification of every greeting that is showing today and asked for it. */
export async function sendDueGreetings(): Promise<{ name: string; people: number }[]> {
  const auto = await autoPushIds();
  if (!auto?.size) return [];
  const today = todayIST();
  const g = schema.greeting;
  const due = await db.select().from(g).where(and(eq(g.isOn, true), lte(g.fromDate, today), gte(g.toDate, today), isNull(g.notifiedAt)));
  const sent: { name: string; people: number }[] = [];
  for (const x of due.filter((d) => auto.has(d.id))) {
    const n = await sendGreetingNotification(x);
    if (n !== null) sent.push({ name: x.name, people: n });
  }
  return sent;
}
