"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { allowSelfWrite, requireSignedIn } from "@/lib/session";
import { pushPublicKey, sendPush } from "@/lib/push";

const Sub = z.object({
  endpoint: z.string().url().max(2000).refine((u) => u.startsWith("https://"), "https only"),
  keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(4).max(100) }),
});

type Result = { ok: true; sent?: number } | { ok: false; message: string };

/** Save this phone for pop-ups of the signed-in person. A phone used by someone else before moves to this person. */
export async function savePushSubscription(raw: unknown, device?: string): Promise<Result> {
  const u = await requireSignedIn();
  allowSelfWrite(); // own notifications only
  if (!pushPublicKey()) return { ok: false, message: "Pop-ups are not set up on the server yet." };
  const p = Sub.safeParse(raw);
  if (!p.success) return { ok: false, message: "This phone sent an unexpected answer. Please try again." };
  const row = { userId: u.selfId, endpoint: p.data.endpoint, p256dh: p.data.keys.p256dh, auth: p.data.keys.auth, device: device?.slice(0, 120) || null };
  try {
    await db
      .insert(schema.pushSubscription)
      .values(row)
      .onConflictDoUpdate({ target: schema.pushSubscription.endpoint, set: { userId: row.userId, p256dh: row.p256dh, auth: row.auth, device: row.device } });
    return { ok: true };
  } catch (e) {
    console.warn("[push] save failed", (e as Error).message);
    return { ok: false, message: "Pop-ups could not be turned on right now. Please try again later." };
  }
}

/** Stop pop-ups on this phone. */
export async function removePushSubscription(endpoint: string): Promise<Result> {
  const u = await requireSignedIn();
  allowSelfWrite();
  try {
    await db.delete(schema.pushSubscription).where(and(eq(schema.pushSubscription.endpoint, String(endpoint)), eq(schema.pushSubscription.userId, u.selfId)));
  } catch {}
  return { ok: true };
}

/** Send a test pop-up to the signed-in person's phones. */
export async function sendTestPush(): Promise<Result> {
  const u = await requireSignedIn();
  allowSelfWrite();
  const sent = await sendPush([u.selfId], { title: "Pop-ups are working ✓", body: "You'll get app notifications on this phone, even when the app is closed.", link: "/notifications" });
  return sent ? { ok: true, sent } : { ok: false, message: "The test could not reach this phone. Try turning pop-ups off and on again." };
}
