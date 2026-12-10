import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { after } from "next/server";
import { db, schema } from "@/db";
import { sendPush } from "@/lib/push";

/** Record a plain-language line in Activity History. */
export async function logActivity(
  userId: string | null,
  action: string,
  opts: { dhamId?: number | null; entity?: string; entityId?: string | number } = {},
) {
  await db.insert(schema.activityLog).values({
    userId,
    action,
    dhamId: opts.dhamId ?? null,
    entity: opts.entity,
    entityId: opts.entityId != null ? String(opts.entityId) : null,
  });
}

export async function notify(userIds: string[], title: string, body?: string, link?: string) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return;
  const rows = await db
    .insert(schema.notification)
    .values(ids.map((userId) => ({ userId, title, body, link })))
    .returning({ id: schema.notification.id, userId: schema.notification.userId });
  const own = new Map(rows.map((r) => [r.userId, r.id]));
  // Also pop up on their phones — after the response is sent, so it never slows or breaks the action.
  // Tapping the pop-up goes through /n/<id>: marks that notification read, then opens its page.
  const push = () => sendPush(ids, { title, body, link }, (userId) => (own.has(userId) ? `/n/${own.get(userId)}` : undefined)).then(() => {});
  try {
    after(push);
  } catch {
    void push(); // not inside a request (scripts): fire and forget, sendPush never throws
  }
}

/** Managers of a Dham (+ optionally all admins). */
export async function dhamManagers(dhamId: number, includeAdmins = false) {
  const roles = includeAdmins ? (["manager", "admin"] as const) : (["manager"] as const);
  const rows = await db
    .select({ id: schema.user.id, role: schema.user.role, dhamId: schema.user.dhamId })
    .from(schema.user)
    .where(and(eq(schema.user.isActive, true), inArray(schema.user.role, [...roles])));
  return rows.filter((r) => r.role === "admin" || r.dhamId === dhamId).map((r) => r.id);
}

export async function admins() {
  const rows = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(and(eq(schema.user.role, "admin"), eq(schema.user.isActive, true)));
  return rows.map((r) => r.id);
}
