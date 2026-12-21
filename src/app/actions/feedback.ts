"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSignedIn, requireUser } from "@/lib/session";
import { logActivity } from "@/lib/activity";
import { FEEDBACK_TAGS } from "@/lib/feedback";
import { fail, ok, type ActionState } from "@/lib/action";

const Schema = z.object({
  rating: z.coerce.number().int().min(1, "Please tap a star rating.").max(5),
  comment: z.string().trim().max(2000, "Please keep it under 2000 letters.").optional(),
  anonymous: z.boolean(),
  tags: z.array(z.enum(FEEDBACK_TAGS)).max(FEEDBACK_TAGS.length),
});

export type FeedbackResult = { ok: true } | { ok: false; error: string };

/** One feedback per user, ever. The user row is marked first (atomic), so a double tap cannot save twice. */
export async function submitFeedback(input: { rating: number; comment?: string; anonymous: boolean; tags: string[] }): Promise<FeedbackResult> {
  const u = await requireSignedIn();
  if (u.readOnly) return { ok: false, error: "View-only access — feedback is not asked from a Darshan Sevak." };
  const p = Schema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check the form." };
  const d = p.data;
  const done = await db.transaction(async (tx) => {
    const marked = await tx
      .update(schema.user)
      .set({ feedbackAt: new Date() })
      .where(and(eq(schema.user.id, u.id), isNull(schema.user.feedbackAt)))
      .returning({ id: schema.user.id });
    if (!marked.length) return false;
    await tx.insert(schema.appFeedback).values({
      userId: d.anonymous ? null : u.id,
      role: u.role,
      dhamId: d.anonymous ? null : u.dhamId ?? null,
      rating: d.rating,
      tags: d.tags.join(", "),
      comment: d.comment || null,
      anonymous: d.anonymous,
    });
    return true;
  });
  if (!done) return { ok: false, error: "You have already given your feedback. Thank you! 🙏" };
  // Outside the transaction: if the tracking table is not there yet, the feedback is still saved.
  await db.insert(schema.feedbackPopupEvent).values({ userId: u.id, kind: "given", createdAt: new Date() }).catch(() => {});
  await logActivity(d.anonymous ? null : u.id, d.anonymous ? "App feedback given (anonymous)" : `${u.name} gave app feedback (${d.rating}★)`, {});
  // No revalidate here: a layout refresh would close the thank-you screen. The admin page is always fresh.
  return { ok: true };
}

const POPUP_EVENTS = { shown: ["login", "logout"], dismissed: ["later", "close"], logout: [null], google: [null] } as const;
export type PopupEvent = { kind: "shown"; via: "login" | "logout" } | { kind: "dismissed"; via: "later" | "close" } | { kind: "logout" } | { kind: "google" };

/**
 * Feedback popup tracking (shown / skipped / logged out / Google link). Never throws and never
 * slows the popup: any failure (e.g. table not created yet) is ignored.
 */
export async function logPopupEvent(e: PopupEvent): Promise<void> {
  try {
    const u = await requireSignedIn();
    if (u.readOnly) return;
    const allowed = POPUP_EVENTS[e.kind as keyof typeof POPUP_EVENTS] as readonly (string | null)[] | undefined;
    const via = "via" in e ? e.via : null;
    if (!allowed || !allowed.includes(via)) return;
    await db.insert(schema.feedbackPopupEvent).values({ userId: u.id, kind: e.kind, via, createdAt: new Date() });
  } catch {
    /* tracking must never break the app */
  }
}

/** Chakra Sevak switch (off by default). */
export async function setFeedbackEnabled(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const on = fd.get("value") === "on";
  const [org] = await db.select({ id: schema.organization.id }).from(schema.organization).limit(1);
  if (!org) return fail("Organisation not set up yet.");
  await db.update(schema.organization).set({ feedbackEnabled: on }).where(eq(schema.organization.id, org.id));
  await logActivity(u.id, `${u.name} turned app feedback ${on ? "ON" : "OFF"}`, {});
  revalidatePath("/", "layout");
  return ok(`App feedback: ${on ? "ON — users will be asked from their 2nd login and at log out" : "OFF"}`);
}
