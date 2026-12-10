"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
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

async function target(userId: string) {
  const [p] = await db.select({ id: schema.user.id, name: schema.user.name, role: schema.user.role, phone: schema.user.phone })
    .from(schema.user).where(eq(schema.user.id, userId));
  return p && (p.role === "admin" || p.role === "manager") ? p : null;
}

/** Add or remove a Sector / Chakra Sevak from the daily report. */
export async function setWhatsappRecipient(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const userId = String(fd.get("userId") ?? "");
  const on = fd.get("value") === "on";
  const p = await target(userId);
  if (!p) return fail("Only Sector Sevaks and Chakra Sevaks can get this report.");
  if (on && !p.phone) return fail(`${p.name} has no phone number saved.`, "Add it in Sevaks & Devotees first.");
  await db.insert(schema.whatsappRecipient).values({ userId, isActive: on, addedBy: u.id })
    .onConflictDoUpdate({ target: schema.whatsappRecipient.userId, set: { isActive: on } });
  await logActivity(u.id, `${u.name} turned ${on ? "ON" : "OFF"} the daily WhatsApp sales report for ${p.name}`);
  revalidatePath("/whatsapp-report");
  return ok(`Daily report ${on ? "ON" : "OFF"} for ${p.name}.`);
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
