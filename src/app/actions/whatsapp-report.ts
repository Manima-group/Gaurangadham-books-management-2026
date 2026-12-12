"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { requireUser } from "@/lib/session";
import { logActivity } from "@/lib/activity";
import { todayIST } from "@/lib/format";
import { getSettings, reportDateFor, sendDailyReports } from "@/lib/whatsapp-report";

const templateName = z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "Use the exact template name from WhatsApp Manager (small letters, numbers, _).");
const Settings = z.object({
  isEnabled: z.enum(["on", "off"]),
  appName: z.string().trim().min(2, "Enter the app name.").max(60).regex(/^[^\n\t]+$/),
  sendTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time."),
  reportDay: z.enum(["yesterday", "today"]),
  dhamTemplate: templateName,
  allTemplate: templateName,
  templateLang: z.string().trim().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "Language code like en or en_US."),
});

/** Chakra Sevak: on/off, send time, which day, template names. */
export async function saveWhatsappSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = Settings.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  await getSettings(); // makes sure the row exists
  const v = p.data;
  await db.update(schema.whatsappSettings).set({
    isEnabled: v.isEnabled === "on", appName: v.appName, sendTime: v.sendTime, reportDay: v.reportDay,
    dhamTemplate: v.dhamTemplate, allTemplate: v.allTemplate, templateLang: v.templateLang,
    updatedBy: u.id, updatedAt: new Date(),
  }).where(eq(schema.whatsappSettings.id, 1));
  await logActivity(u.id, `${u.name} set the daily WhatsApp report ${v.isEnabled === "on" ? "ON" : "OFF"}, at ${v.sendTime} IST, covering ${v.reportDay === "today" ? "the same day" : "the previous day"}`);
  revalidatePath("/whatsapp-report");
  return ok("WhatsApp report settings saved.", v.isEnabled === "on" ? `It will go out every day at about ${v.sendTime} IST.` : "Daily sending is OFF.");
}

async function person(userId: string) {
  const [p] = await db.select({ id: schema.user.id, name: schema.user.name, phone: schema.user.phone, isActive: schema.user.isActive, dhamId: schema.user.dhamId })
    .from(schema.user).where(eq(schema.user.id, userId));
  return p ?? null;
}

/** Reads template ("dham" | "all") and Dham from a form; a one-Dham report needs an active Dham. */
async function readChoice(fd: FormData): Promise<{ report: "dham" | "all"; dhamId: number | null; dhamName?: string } | string> {
  const report = fd.get("report") === "all" ? "all" : fd.get("report") === "dham" ? "dham" : null;
  if (!report) return "Choose which report this person gets.";
  if (report === "all") return { report, dhamId: null };
  const dhamId = Number(fd.get("dhamId"));
  if (!Number.isInteger(dhamId) || dhamId <= 0) return "Choose the Dham for the one-Dham report.";
  const [d] = await db.select({ name: schema.dham.name }).from(schema.dham).where(and(eq(schema.dham.id, dhamId), eq(schema.dham.isActive, true)));
  if (!d) return "That Dham is not active.";
  return { report, dhamId, dhamName: d.name };
}
const choiceText = (c: { report: string; dhamName?: string }) => (c.report === "all" ? "All Dhams report" : `${c.dhamName} report`);

/** Chakra Sevak / Admin: add any person from the people list, with the report they get. */
export async function addWhatsappRecipient(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = await person(String(fd.get("userId") ?? ""));
  if (!p || !p.isActive) return fail("Choose a person from the list.", undefined, { userId: "Choose a person." });
  if (!p.phone) return fail(`${p.name} has no phone number saved.`, "Add it in Sevaks & Devotees first.");
  const c = await readChoice(fd);
  if (typeof c === "string") return fail(c);
  const [exists] = await db.select({ id: schema.whatsappRecipient.id }).from(schema.whatsappRecipient).where(eq(schema.whatsappRecipient.userId, p.id));
  if (exists) return fail(`${p.name} is already in the list.`, "Change their report in the list below.");
  await db.insert(schema.whatsappRecipient).values({ userId: p.id, isActive: true, report: c.report, dhamId: c.dhamId, addedBy: u.id });
  await logActivity(u.id, `${u.name} added ${p.name} to the daily WhatsApp report (${choiceText(c)})`);
  revalidatePath("/whatsapp-report");
  return ok(`${p.name} will get the ${choiceText(c)} on WhatsApp.`, "Tap “Send test now” next to their name to check it reaches them.");
}

/** Change which report a person gets (template and Dham). */
export async function updateWhatsappRecipient(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = await person(String(fd.get("userId") ?? ""));
  if (!p) return fail("Person not found.");
  const c = await readChoice(fd);
  if (typeof c === "string") return fail(c);
  const [r] = await db.update(schema.whatsappRecipient).set({ report: c.report, dhamId: c.dhamId })
    .where(eq(schema.whatsappRecipient.userId, p.id)).returning({ id: schema.whatsappRecipient.id });
  if (!r) return fail(`${p.name} is not in the list.`);
  await logActivity(u.id, `${u.name} changed ${p.name}'s daily WhatsApp report to the ${choiceText(c)}`);
  revalidatePath("/whatsapp-report");
  return ok(`${p.name} now gets the ${choiceText(c)}.`);
}

/** Turn a person's daily report ON or OFF (they stay in the list). */
export async function setWhatsappRecipient(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const on = fd.get("value") === "on";
  const p = await person(String(fd.get("userId") ?? ""));
  if (!p) return fail("Person not found.");
  if (on && !p.phone) return fail(`${p.name} has no phone number saved.`, "Add it in Sevaks & Devotees first.");
  const [r] = await db.update(schema.whatsappRecipient).set({ isActive: on })
    .where(eq(schema.whatsappRecipient.userId, p.id)).returning({ id: schema.whatsappRecipient.id });
  if (!r) return fail(`${p.name} is not in the list.`);
  await logActivity(u.id, `${u.name} turned ${on ? "ON" : "OFF"} the daily WhatsApp sales report for ${p.name}`);
  revalidatePath("/whatsapp-report");
  return ok(`Daily report ${on ? "ON" : "OFF"} for ${p.name}.`);
}

/** Take a person out of the list. */
export async function removeWhatsappRecipient(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = await person(String(fd.get("id") ?? ""));
  if (!p) return fail("Person not found.");
  await db.delete(schema.whatsappRecipient).where(eq(schema.whatsappRecipient.userId, p.id));
  await logActivity(u.id, `${u.name} removed ${p.name} from the daily WhatsApp report`);
  revalidatePath("/whatsapp-report");
  return ok(`${p.name} removed from the WhatsApp report.`);
}

/** Send the report to one person now (same day and template as the daily send), to check the setup. */
export async function sendWhatsappTest(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser("admin");
  const userId = String(fd.get("userId") ?? "");
  const s = await getSettings();
  const [res] = await sendDailyReports(reportDateFor(s, todayIST()), { onlyUserId: userId, settings: s });
  revalidatePath("/whatsapp-report");
  if (!res) return fail("This person's daily report is OFF.");
  return res.ok ? ok(`Sent to ${res.name}.`, "It should reach their WhatsApp within a minute.") : fail(`Could not send to ${res.name}.`, res.info);
}

/* ---------------- Replies inbox and auto-reply ---------------- */

const AutoReply = z.object({
  autoReplyOn: z.enum(["on", "off"]),
  autoReplyText: z.string().trim().min(5, "Write the reply text.").max(600, "Keep it under 600 letters."),
});

/** Chakra Sevak: auto-reply ON/OFF and its text. Sent at most once per number per 24 hours. */
export async function saveAutoReply(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = AutoReply.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  await getSettings();
  await db.update(schema.whatsappSettings)
    .set({ autoReplyOn: p.data.autoReplyOn === "on", autoReplyText: p.data.autoReplyText, updatedBy: u.id, updatedAt: new Date() })
    .where(eq(schema.whatsappSettings.id, 1));
  await logActivity(u.id, `${u.name} turned the WhatsApp auto-reply ${p.data.autoReplyOn === "on" ? "ON" : "OFF"}`);
  revalidatePath("/whatsapp-report");
  return ok(p.data.autoReplyOn === "on" ? "Auto-reply ON." : "Auto-reply OFF.", p.data.autoReplyOn === "on" ? "Each number gets it at most once a day." : undefined);
}

/** Chakra Sevak: mark every reply as seen. */
export async function markRepliesSeen(): Promise<ActionState> {
  await requireUser("admin");
  await db.update(schema.whatsappInbox).set({ seenAt: new Date() }).where(isNull(schema.whatsappInbox.seenAt));
  revalidatePath("/whatsapp-report");
  return ok("All replies marked as seen.");
}

/** Chakra Sevak: mute a number (no auto-reply, its replies don't count as new), or unmute. */
export async function setReplyMute(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const phone = String(fd.get("phone") ?? "").replace(/\D/g, "");
  if (phone.length < 10 || phone.length > 15) return fail("That number is not valid.");
  const mute = fd.get("mute") === "on";
  await db.insert(schema.whatsappContact).values({ phone, isMuted: mute, updatedBy: u.id })
    .onConflictDoUpdate({ target: schema.whatsappContact.phone, set: { isMuted: mute, updatedBy: u.id, updatedAt: new Date() } });
  if (mute) {
    await db.update(schema.whatsappInbox).set({ seenAt: new Date() })
      .where(and(eq(schema.whatsappInbox.fromPhone, phone), isNull(schema.whatsappInbox.seenAt)));
  }
  await logActivity(u.id, `${u.name} ${mute ? "muted" : "unmuted"} WhatsApp replies from +${phone}`);
  revalidatePath("/whatsapp-report");
  return ok(mute ? `+${phone} muted.` : `+${phone} unmuted.`, mute ? "No auto-reply to this number, and its replies are not counted as new." : undefined);
}
