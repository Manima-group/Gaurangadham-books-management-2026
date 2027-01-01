import "server-only";
import { and, count, desc, eq, gte, lte, notExists, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayIST } from "@/lib/format";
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
