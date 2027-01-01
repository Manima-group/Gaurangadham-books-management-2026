"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSignedIn, requireUser } from "@/lib/session";
import { logActivity } from "@/lib/activity";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { GREETING_PHOTOS, UPLOADED_PHOTO } from "@/lib/greeting-presets";
import { todayIST } from "@/lib/format";
import { greetingFor, sendGreetingNotification } from "@/lib/greeting";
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
  const n = await sendGreetingNotification(g);
  if (n === null) return fail("The notification was already sent.");
  await logActivity(u.id, `${u.name} sent the ${g.name} greeting notification to ${n} people`, {});
  revalidatePath("/greetings");
  return ok(`Sent to ${n} people 🙏`);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Please pick a date.").refine((d) => !Number.isNaN(Date.parse(d)), "Please pick a date.");
const line = (max: number) => z.string().trim().max(max, `Please keep it under ${max} letters.`).transform((v) => v || null);
const GreetingForm = z
  .object({
    name: z.string().trim().min(1, "Please write the festival name.").max(40, "Please keep it under 40 letters."),
    title: z.string().trim().min(1, "Please write the greeting.").max(40, "Please keep it under 40 letters."),
    titleTe: line(50),
    titleHi: line(50),
    message: z.string().trim().min(1, "Please write a message.").max(180, "Please keep it under 180 letters, so it fits on a phone."),
    verse: line(120),
    fromDate: day,
    toDate: day,
  })
  .refine((v) => v.toDate >= v.fromDate, { path: ["toDate"], message: "“Until” can't be before “From”." });

const MAX_UPLOAD = 900_000; // bytes of picture; the browser already makes it about 300 KB

/** What the file really is, from its first bytes (never trust the name or the type the browser says). */
function pictureType(b: Buffer): string | null {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (b.length > 12 && b.toString("hex", 0, 8) === "89504e470d0a1a0a") return "image/png";
  return null;
}

const SQL_NEEDED = "Uploading pictures needs one small database step first.";
const sqlHint = "Run docs/festival-greetings-2-migration.sql once in the Neon SQL Editor, or choose one of the ready pictures.";

/** Chakra Sevak: add a greeting, or change one (when `id` is sent). */
export async function saveGreeting(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = GreetingForm.safeParse(Object.fromEntries(["name", "title", "titleTe", "titleHi", "message", "verse", "fromDate", "toDate"].map((k) => [k, String(fd.get(k) ?? "")])));
  if (!p.success) return fromZod(p.error);
  const id = Number(fd.get("id")) || 0;
  const [old] = id ? await db.select().from(schema.greeting).where(eq(schema.greeting.id, id)) : [];
  if (id && !old) return fail("This greeting was deleted.");

  let photo = String(fd.get("photo") ?? "");
  const upload = String(fd.get("upload") ?? "");
  if (upload) {
    const bytes = Buffer.from(upload.replace(/^data:[^,]*,/, ""), "base64");
    const mime = pictureType(bytes);
    if (!mime) return fail("That file is not a picture.", "Please choose a JPG, PNG or WebP photo.");
    if (bytes.length > MAX_UPLOAD) return fail("That picture is too big.", "Please choose a smaller one.");
    const pid = randomUUID();
    try {
      await db.insert(schema.greetingPhoto).values({ id: pid, mime, data: bytes.toString("base64") });
    } catch {
      return fail(SQL_NEEDED, sqlHint);
    }
    photo = `/api/greetings/photo/${pid}`;
  } else if (!GREETING_PHOTOS.some((x) => x.src === photo) && !UPLOADED_PHOTO.test(photo)) {
    return fail("Please choose a picture.");
  }

  const on = fd.get("isOn") === "on";
  const values = { ...p.data, photo, showPrabhupada: fd.get("showPrabhupada") === "on", isOn: on };
  let gid = id;
  if (old) await db.update(schema.greeting).set(values).where(eq(schema.greeting.id, id));
  else [{ id: gid }] = await db.insert(schema.greeting).values({ ...values, slug: randomUUID() }).returning({ id: schema.greeting.id });
  if (old && old.photo !== photo) await dropUnusedPhoto(old.photo);

  // Kept in its own table: until the SQL is run, only this choice is not saved.
  let autoSaved = true;
  try {
    if (fd.get("autoPush") === "on") await db.insert(schema.greetingAutoPush).values({ greetingId: gid }).onConflictDoNothing();
    else await db.delete(schema.greetingAutoPush).where(eq(schema.greetingAutoPush.greetingId, gid));
  } catch {
    autoSaved = fd.get("autoPush") !== "on";
  }
  await logActivity(u.id, `${u.name} ${old ? "changed" : "added"} the ${p.data.name} greeting`, {});
  revalidatePath("/greetings");
  const today = todayIST();
  const when = !on ? "It is OFF. Turn it ON when you are ready." : p.data.toDate < today ? "Its dates are over, so nobody sees it." : p.data.fromDate > today ? "It starts and stops by itself on its dates." : "It is showing now.";
  return ok(`${p.data.name} greeting saved 🙏`, autoSaved ? when : `${when} The automatic notification was not saved: ${sqlHint}`);
}

export async function deleteGreeting(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const [g] = await db.delete(schema.greeting).where(eq(schema.greeting.id, Number(fd.get("id")) || 0)).returning();
  if (!g) return fail("This greeting was already deleted.");
  await dropUnusedPhoto(g.photo);
  await logActivity(u.id, `${u.name} deleted the ${g.name} greeting`, {});
  revalidatePath("/greetings");
  return ok(`${g.name} greeting deleted.`);
}

/** An uploaded picture no greeting uses any more is removed, so the database stays small. */
async function dropUnusedPhoto(photo: string) {
  const pid = UPLOADED_PHOTO.exec(photo)?.[1];
  if (!pid) return;
  try {
    const used = await db.select({ id: schema.greeting.id }).from(schema.greeting).where(eq(schema.greeting.photo, photo)).limit(1);
    if (!used.length) await db.delete(schema.greetingPhoto).where(eq(schema.greetingPhoto.id, pid));
  } catch {
    /* only tidying up */
  }
}
