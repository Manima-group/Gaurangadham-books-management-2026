import "server-only";
import webpush from "web-push";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Phone pop-up notifications (Web Push).
 * Everything here is "best effort": if the keys are not set, the table does not exist yet,
 * or a phone can't be reached, nothing is thrown — the bell notification is already saved.
 */

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

let configured: boolean | null = null;
function ready(): boolean {
  if (configured !== null) return configured;
  const pub = pushPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return (configured = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || "mailto:support@manima.co.in", pub, priv);
    configured = true;
  } catch (e) {
    console.error("[push] bad VAPID keys", e);
    configured = false;
  }
  return configured;
}

export type PushMessage = { title: string; body?: string; link?: string };

/**
 * Send a pop-up to every phone of these people. Never throws. Returns how many phones got it.
 * linkFor: a different link per person (e.g. one that also marks their own notification as read).
 */
export async function sendPush(userIds: string[], msg: PushMessage, linkFor?: (userId: string) => string | undefined): Promise<number> {
  try {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!ids.length || !ready()) return 0;
    const subs = await db.select().from(schema.pushSubscription).where(inArray(schema.pushSubscription.userId, ids));
    if (!subs.length) return 0;
    const payload = (userId: string) => {
      const link = linkFor?.(userId) ?? msg.link;
      return JSON.stringify({
        title: msg.title.slice(0, 120),
        body: (msg.body ?? "").slice(0, 300),
        url: link && link.startsWith("/") ? link : "/notifications",
      });
    };
    let sent = 0;
    const gone: number[] = [];
    const used: number[] = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload(s.userId), { TTL: 60 * 60 * 24, urgency: "high", timeout: 8000 });
          sent++;
          used.push(s.id);
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) gone.push(s.id); // phone unsubscribed or app removed: forget it
          else console.warn("[push] send failed", code ?? (e as Error).message);
        }
      }),
    );
    if (gone.length) await db.delete(schema.pushSubscription).where(inArray(schema.pushSubscription.id, gone)).catch(() => {});
    if (used.length) await db.update(schema.pushSubscription).set({ lastUsedAt: new Date() }).where(inArray(schema.pushSubscription.id, used)).catch(() => {});
    return sent;
  } catch (e) {
    console.warn("[push] skipped", (e as Error).message);
    return 0;
  }
}

/** How many phones this person has pop-ups on for (0 if the table is missing). */
export async function pushDeviceCount(userId: string): Promise<number> {
  try {
    const rows = await db.select({ id: schema.pushSubscription.id }).from(schema.pushSubscription).where(eq(schema.pushSubscription.userId, userId));
    return rows.length;
  } catch {
    return 0;
  }
}
