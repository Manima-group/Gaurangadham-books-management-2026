"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, schema } from "@/db";
import { coSevakCount, coSevakLimit, newDevoteeDefaults } from "@/lib/registration";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { allowSelfWrite, requireUser, requireSignedIn } from "@/lib/session";
import { logActivity, notify } from "@/lib/activity";
import { hashPassword } from "@/lib/auth";
import { inr, toPaise } from "@/lib/format";
import { APP_NAME } from "@/lib/brand";
import { normalizeMobile } from "@/lib/outreach";
import { todayIST } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/terms";
import { moneySummary } from "@/lib/stats";
import { holderStock } from "@/lib/stock";
import { roleChangeBlock } from "@/lib/role-change";

const s = (min = 1, msg = "This field is required.") => z.string().trim().min(min, msg);
const opt = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

/* ---------------- Organisation ---------------- */

export async function saveOrganization(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = z
    .object({
      name: s(2, "Please enter the organisation name."),
      city: opt,
      contactPhone: opt.refine((v) => !v || !!normalizeMobile(v), "Please enter a valid 10-digit mobile number or leave it empty.")
        .transform((v) => (v ? normalizeMobile(v) : v)),
    })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const [existing] = await db.select().from(schema.organization).limit(1);
  if (existing) await db.update(schema.organization).set(p.data).where(eq(schema.organization.id, existing.id));
  else await db.insert(schema.organization).values(p.data);
  await logActivity(u.id, `${u.name} updated the organisation details`);
  revalidatePath("/", "layout");
  return ok("Organisation details saved.", "Next, add the Dhams where books will be distributed.", { label: "Add Dhams", href: "/dhams" });
}

/* ---------------- Dhams ---------------- */

export async function addDham(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = z
    .object({ name: s(2, "Please enter the Dham name."), city: opt, address: opt })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const [d] = await db.insert(schema.dham).values(p.data).returning();
  await logActivity(u.id, `${u.name} added the Dham "${d.name}"`, { dhamId: d.id, entity: "dham", entityId: d.id });
  revalidatePath("/dhams");
  return ok(`"${d.name}" has been added.`, "You can now add a Sector Sevak for it and send books to it.", {
    label: "Add a Sector Sevak for this Dham",
    href: "/people?role=manager",
  });
}

export async function toggleDham(fd: FormData) {
  const u = await requireUser("admin");
  const id = Number(fd.get("id"));
  const [d] = await db.select().from(schema.dham).where(eq(schema.dham.id, id));
  if (!d) return;
  await db.update(schema.dham).set({ isActive: !d.isActive }).where(eq(schema.dham.id, id));
  await logActivity(u.id, `${u.name} marked "${d.name}" as ${d.isActive ? "inactive" : "active"}`, { dhamId: id });
  revalidatePath("/dhams");
}

export async function updateDham(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = z
    .object({ id: z.coerce.number().int().positive(), name: s(2, "Please enter the Dham name."), city: opt, address: opt })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const { id, ...rest } = p.data;
  await db.update(schema.dham).set(rest).where(eq(schema.dham.id, id));
  await logActivity(u.id, `${u.name} updated the Dham "${rest.name}"`, { dhamId: id });
  revalidatePath("/dhams");
  return ok("Changes saved.");
}

/* ---------------- Books & prices ---------------- */

const BookSchema = z.object({
  title: s(2, "Please enter the book name."),
  sku: z
    .string()
    .trim()
    .min(2, "Please enter a short Book Code, e.g. BG-EN.")
    .max(30, "Book Code is too long.")
    .transform((v) => v.toUpperCase()),
  language: s(2, "Please enter the language."),
  price: z
    .string()
    .trim()
    .min(1, "Please enter the price.")
    .refine((v) => toPaise(v) > 0, "Price must be more than ₹0."),
  coverUrl: opt,
  nameTe: opt,
  nameHi: opt,
  size: z.enum(["big", "small"], { errorMap: () => ({ message: "Please choose Big book or Small book." }) }),
});

export async function addBook(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = BookSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const [dup] = await db.select().from(schema.book).where(eq(schema.book.sku, p.data.sku));
  if (dup) return fail("This Book Code is already used.", `"${dup.title}" already has the code ${dup.sku}. Please choose a different code.`, { sku: "Already used" });
  const pricePaise = toPaise(p.data.price);
  const [b] = await db
    .insert(schema.book)
    .values({ title: p.data.title, sku: p.data.sku, language: p.data.language, coverUrl: p.data.coverUrl, nameTe: p.data.nameTe, nameHi: p.data.nameHi, size: p.data.size, pricePaise })
    .onConflictDoNothing()
    .returning();
  if (!b) return fail("This Book Code is already used.", "Someone may have just added it. Please choose a different code.", { sku: "Already used" });
  await db.insert(schema.bookPriceHistory).values({ bookId: b.id, newPricePaise: pricePaise, changedBy: u.id });
  await logActivity(u.id, `${u.name} added the ${b.size === "big" ? "big" : "small"} book "${b.title}" at ${inr(pricePaise)}`, { entity: "book", entityId: b.id });
  revalidatePath("/books");
  return ok(`"${b.title}" has been added to the book list.`, "When copies arrive, use Receive Books to add them to stock.", {
    label: "Receive Books",
    href: "/stock/receive",
  });
}

export async function updateBook(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = BookSchema.omit({ price: true })
    .extend({ id: z.coerce.number().int().positive() })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const { id, ...rest } = p.data;
  const [dup] = await db
    .select()
    .from(schema.book)
    .where(and(eq(schema.book.sku, rest.sku), ne(schema.book.id, id)));
  if (dup) return fail("This Book Code is already used by another book.", undefined, { sku: "Already used" });
  await db.update(schema.book).set(rest).where(eq(schema.book.id, id));
  await logActivity(u.id, `${u.name} updated details of "${rest.title}"`, { entity: "book", entityId: id });
  revalidatePath("/books");
  return ok("Changes saved.");
}

export async function toggleBook(fd: FormData) {
  const u = await requireUser("admin");
  const id = Number(fd.get("id"));
  const [b] = await db.select().from(schema.book).where(eq(schema.book.id, id));
  if (!b) return;
  await db.update(schema.book).set({ isActive: !b.isActive }).where(eq(schema.book.id, id));
  await logActivity(u.id, `${u.name} marked "${b.title}" as ${b.isActive ? "inactive" : "active"}`);
  revalidatePath("/books");
}

/** Update many prices at once. Field names: price_<bookId>. */
export async function updatePrices(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const books = await db.select().from(schema.book);
  const changes: { id: number; title: string; old: number; next: number }[] = [];
  const errors: Record<string, string> = {};
  for (const b of books) {
    const raw = fd.get(`price_${b.id}`);
    if (raw == null || String(raw).trim() === "") continue;
    const next = toPaise(String(raw));
    if (!(next > 0)) {
      errors[`price_${b.id}`] = "Enter a price above ₹0";
      continue;
    }
    if (next !== b.pricePaise) changes.push({ id: b.id, title: b.title, old: b.pricePaise, next });
  }
  if (Object.keys(errors).length) return fail("Some prices are not valid.", "Please correct the highlighted prices.", errors);
  if (!changes.length) return fail("No prices were changed.", "Type a new price in a box, then press Save New Prices.");
  for (const c of changes) {
    await db.update(schema.book).set({ pricePaise: c.next }).where(eq(schema.book.id, c.id));
    await db.insert(schema.bookPriceHistory).values({ bookId: c.id, oldPricePaise: c.old, newPricePaise: c.next, changedBy: u.id });
    await logActivity(u.id, `${u.name} changed the price of "${c.title}" from ${inr(c.old)} to ${inr(c.next)}`, { entity: "book", entityId: c.id });
  }
  revalidatePath("/books");
  return ok(
    `${changes.length} price${changes.length > 1 ? "s" : ""} updated.`,
    "New prices apply to sales reports from now on. Reports already submitted keep the price at which the books were sold.",
  );
}

/* ---------------- People ---------------- */

/** A Sector Sevak may look after the devotees of their own Dham and the Co-Sevaks they work with. */
function managerMayManage(u: { role: string; id: string; dhamId: number | null }, p: { id: string; role: string; dhamId: number | null; isCoSevak: boolean; isMainAdmin?: boolean }) {
  if (p.isMainAdmin && p.id !== u.id) return false; // only the Admin changes the Admin's own login
  if (u.role !== "manager") return true;
  return p.dhamId === u.dhamId && p.id !== u.id && (p.role === "devotee" || p.role === "contact" || (p.role === "manager" && p.isCoSevak));
}

/** A Sector Sevak can't make more Co-Sevaks than the Chakra Sevak's limit for one Dham. */
async function coSevakFull(dhamId: number, exceptId?: string) {
  const [limit, have] = await Promise.all([coSevakLimit(dhamId), coSevakCount(dhamId, exceptId)]);
  if (have < limit) return null;
  return {
    title: limit === 0 ? "Co-Sevaks are turned off." : `This Dham already has ${have} Co-Sevak${have === 1 ? "" : "s"} (limit ${limit}).`,
    detail: "Move a Co-Sevak back to Devotee first, or ask the Chakra Sevak to raise the limit.",
  };
}

const PersonSchema = z
  .object({
    name: s(2, "Please enter the full name."),
    role: z.enum(["manager", "devotee", "admin", "contact", "viewer", "temple_store"]),
    accessUntil: z.string().optional(),
    viewAs: z.enum(["admin", "manager", "devotee"]).optional(),
    viewUserId: z.string().optional(),
    phone: z
      .string()
      .trim()
      .transform((v) => normalizeMobile(v) ?? "")
      .refine((v) => v.length === 10, "Please enter a valid 10-digit mobile number (starts with 6, 7, 8 or 9)."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => !v || z.string().email().safeParse(v).success, "Please enter a valid email address or leave it empty."),
    dhamId: z.coerce.number().int().optional(),
    password: z.string().min(6, "Password must have at least 6 characters."),
  })
  .refine((v) => !needsDham(v.role, v.viewAs) || (v.dhamId && v.dhamId > 0), { path: ["dhamId"], message: "Please choose the Dham." })
  .refine((v) => v.role !== "viewer" || v.viewAs !== "devotee" || !!v.viewUserId, { path: ["viewUserId"], message: "Please choose the devotee to watch." })
  .refine((v) => v.role !== "viewer" || (!!v.accessUntil && /^\d{4}-\d{2}-\d{2}$/.test(v.accessUntil) && v.accessUntil >= todayIST()), { path: ["accessUntil"], message: "Please choose the last day of access (today or later)." });

/** What a person still holds: books in hand, money not handed over, open book transfers. */
async function holdingsOf(id: string) {
  const holder = `devotee:${id}` as const;
  const [stock, money, [t]] = await Promise.all([
    holderStock(holder),
    moneySummary({ devoteeId: id }),
    db.execute(sql`select count(*)::int as n from dham_transfer
      where status not in ('received','completed','declined','cancelled')
        and (from_holder = ${holder} or to_holder = ${holder} or sender_id = ${id})`) as unknown as Promise<{ n: number }[]>,
  ]);
  return { books: [...stock.values()].reduce((a, q) => a + Math.max(q, 0), 0), moneyPaise: money.pendingMoney, openTransfers: Number(t?.n ?? 0) };
}

/** No Dham for a Chakra Sevak or a Darshan Sevak — they see all Dhams. */
const allDhamRole = (r: string) => r === "admin" || r === "viewer" || r === "temple_store";
/** A Dham is chosen for everyone except a Chakra Sevak and a Darshan Sevak with Chakra or Devotee view. */
function needsDham(role: string, viewAs?: string | null) {
  if (role === "admin" || role === "temple_store") return false; // the Temple Store serves every Dham
  if (role === "viewer") return viewAs === "manager";
  return true;
}
/** Darshan Sevak fields to save: level, Dham (Sector view only), watched devotee (Devotee view only — must be an active devotee). */
async function viewerFields(role: string, viewAs: string | undefined, dhamId: number | null | undefined, viewUserId: string | undefined) {
  if (role !== "viewer") return { ok: true as const, set: { viewAs: null, viewUserId: null } };
  const level = (viewAs ?? "admin") as "admin" | "manager" | "devotee";
  if (level === "devotee") {
    const [w] = viewUserId ? await db.select({ role: schema.user.role, isActive: schema.user.isActive }).from(schema.user).where(eq(schema.user.id, viewUserId)) : [];
    if (!w || w.role !== "devotee" || !w.isActive) return { ok: false as const, error: "Please choose an active devotee to watch." };
    return { ok: true as const, set: { viewAs: level, viewUserId: viewUserId!, dhamId: null } };
  }
  if (level === "manager") return { ok: true as const, set: { viewAs: level, viewUserId: null, dhamId: dhamId ?? null } };
  return { ok: true as const, set: { viewAs: level, viewUserId: null, dhamId: null } };
}

export async function addPerson(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin", "manager");
  const raw = Object.fromEntries(fd);
  if (u.role === "manager") {
    // a Sector Sevak may add devotees, a Co-Sevak or a Contact Collection Sevak — always for their own Dham
    raw.role = raw.role === "manager" || raw.role === "contact" ? raw.role : "devotee";
    raw.dhamId = String(u.dhamId);
  }
  const p = PersonSchema.safeParse(raw);
  if (!p.success) return fromZod(p.error);
  const d = p.data;
  const [phoneDup] = await db.select().from(schema.user).where(eq(schema.user.phone, d.phone));
  if (phoneDup) return fail("This mobile number is already registered.", `It belongs to ${phoneDup.name}.`, { phone: "Already registered" });
  const email = d.email ?? `m${d.phone}@users.gaurangadham.local`;
  const [emailDup] = await db.select().from(schema.user).where(eq(schema.user.email, email));
  if (emailDup) return fail("This email is already registered.", `It belongs to ${emailDup.name}.`, { email: "Already registered" });

  if (u.role === "manager" && d.role === "manager") {
    const full = await coSevakFull(u.dhamId!);
    if (full) return fail(full.title, full.detail);
  }
  const vf = await viewerFields(d.role, d.viewAs, d.dhamId, d.viewUserId);
  const defaults = await newDevoteeDefaults();
  if (!vf.ok) return fail(vf.error, undefined, { viewUserId: vf.error });
  const id = randomUUID();
  const password = await hashPassword(d.password);
  try {
    await db.transaction(async (tx) => {
      await tx.insert(schema.user).values({
        id,
        name: d.name,
        email,
        emailVerified: true,
        role: d.role,
        phone: d.phone,
        dhamId: allDhamRole(d.role) ? null : d.dhamId!,
        accessUntil: d.role === "viewer" ? d.accessUntil! : null,
        ...vf.set,
        // A Sector Sevak added by a Sector Sevak (or ticked) is a Co-Sevak. A Chakra Sevak is always just Chakra Sevak.
        isCoSevak: d.role === "manager" && (u.role === "manager" || fd.get("coSevak") === "on"),
        addedBy: u.id,
        canSeeAvailability: u.role === "admin"
          ? (d.role === "manager" || d.role === "devotee") && fd.get("canSeeAvailability") === "on"
          : d.role === "devotee" && defaults.availability, // a Sector Sevak's new devotee follows the Chakra Sevak's default
        ...(d.role === "devotee" ? { canViewDhamSales: defaults.dhamSales } : {}),
      });
      await tx.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password });
    });
  } catch (e) {
    if ((e as { cause?: { code?: string } })?.cause?.code === "23505" || (e as { code?: string })?.code === "23505")
      return fail("This mobile number or email is already registered.", "Someone may have just added this person.", { phone: "Already registered" });
    throw e;
  }
  const coSevak = d.role === "manager" && (u.role === "manager" || fd.get("coSevak") === "on");
  const roleWord = (d.role === "manager" ? "Sector Sevak" : d.role === "admin" ? "Chakra Sevak" : d.role === "contact" ? "Contact Collection Sevak" : d.role === "temple_store" ? "Temple Store Sevak" : d.role === "viewer" ? `Darshan Sevak (view only, until ${d.accessUntil})` : "Devotee") + (coSevak ? " (Co-Sevak)" : "");
  await logActivity(u.id, `${u.name} added ${d.name} as ${roleWord}`, { dhamId: d.dhamId ?? null, entity: "user", entityId: id });
  if (d.role !== "viewer") await notify([id], `Welcome to ${APP_NAME} 🙏`, "Your account is ready. Take the short tour to get started.", "/welcome"); // Darshan Sevak: no alerts
  revalidatePath("/people");
  return ok(
    `${d.name} has been added as ${roleWord}.`,
    `They can log in with mobile number ${d.phone} and the password you set. Please share it with them personally.`,
    d.role === "devotee" ? { label: `Assign books to ${d.name.split(" ")[0]}`, href: `/stock/assign-devotees?devotee=${id}` } : undefined,
  );
}

export async function togglePerson(fd: FormData) {
  const u = await requireUser("admin", "manager");
  const id = String(fd.get("id"));
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  if (!p || p.id === u.id) return;
  if (!managerMayManage(u, p)) return;
  await db.update(schema.user).set({ isActive: !p.isActive }).where(eq(schema.user.id, id));
  if (p.isActive) await db.delete(schema.session).where(eq(schema.session.userId, id));
  await logActivity(u.id, `${u.name} marked ${p.name} as ${p.isActive ? "inactive" : "active"}`, { dhamId: p.dhamId });
  revalidatePath("/people");
}

export async function resetPassword(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin", "manager");
  const p = z
    .object({ id: z.string().min(1), password: z.string().min(6, "Password must have at least 6 characters.") })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const [target] = await db.select().from(schema.user).where(eq(schema.user.id, p.data.id));
  if (!target) return fail("Person not found.");
  if (!managerMayManage(u, target)) return fail("You can only reset passwords for devotees and Co-Sevaks of your own Dham.");
  await db
    .update(schema.account)
    .set({ password: await hashPassword(p.data.password) })
    .where(and(eq(schema.account.userId, target.id), eq(schema.account.providerId, "credential")));
  await logActivity(u.id, `${u.name} reset the password of ${target.name}`, { dhamId: target.dhamId });
  return ok(`Password for ${target.name} has been reset.`, "Please share the new password with them personally.");
}

/* ---------------- Distribution Drives ---------------- */

export async function addDrive(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = z
    .object({
      name: s(2, "Please give the drive a name, e.g. Kartik Marathon 2026."),
      description: opt,
      dhamId: z.coerce.number().int().optional().transform((v) => (v ? v : null)),
      startDate: s(10, "Please choose the start date."),
      endDate: opt,
    })
    .refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ["endDate"], message: "End date must be after the start date." })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const [c] = await db.insert(schema.campaign).values(p.data).returning();
  await logActivity(u.id, `${u.name} created the distribution drive "${c.name}"`, { dhamId: c.dhamId });
  revalidatePath("/drives");
  return ok(`Distribution drive "${c.name}" created.`, "Daily reports during these dates will be counted under this drive.");
}

export async function toggleDrive(fd: FormData) {
  const u = await requireUser("admin");
  const id = Number(fd.get("id"));
  const [c] = await db.select().from(schema.campaign).where(eq(schema.campaign.id, id));
  if (!c) return;
  await db.update(schema.campaign).set({ isActive: !c.isActive }).where(eq(schema.campaign.id, id));
  await logActivity(u.id, `${u.name} marked drive "${c.name}" as ${c.isActive ? "inactive" : "active"}`);
  revalidatePath("/drives");
}

/* ---------------- Notifications ---------------- */

export async function markAllRead() {
  const u = await requireSignedIn();
  allowSelfWrite(); // own notifications / password / tour only
  await db.update(schema.notification).set({ isRead: true }).where(eq(schema.notification.userId, u.selfId));
  revalidatePath("/", "layout");
}

/* ================================================================== */
/* Delete & edit                                                       */
/* A record that already has history (sales, stock, money) can't be     */
/* deleted — it would break the books. Mark it inactive instead.        */
/* ================================================================== */

const cnt = async (q: ReturnType<typeof sql>) => Number(((await db.execute(q)) as unknown as { n: number }[])[0]?.n ?? 0);

export async function deleteDham(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const id = Number(fd.get("id"));
  const [d] = await db.select().from(schema.dham).where(eq(schema.dham.id, id));
  if (!d) return fail("This Dham was already deleted.");
  const used =
    (await cnt(sql`select count(*)::int n from "user" where dham_id = ${id}`)) +
    (await cnt(sql`select count(*)::int n from stock_movement where dham_id = ${id}`)) +
    (await cnt(sql`select count(*)::int n from daily_report where dham_id = ${id}`));
  if (used) return fail(`"${d.name}" has people or history, so it can't be deleted.`, "Use “Mark as Inactive” instead — its history stays safe.");
  await db.update(schema.campaign).set({ dhamId: null }).where(eq(schema.campaign.dhamId, id));
  await db.delete(schema.dham).where(eq(schema.dham.id, id));
  await logActivity(u.id, `${u.name} deleted the Dham "${d.name}"`);
  revalidatePath("/dhams");
  return ok(`"${d.name}" deleted.`);
}

export async function deleteBook(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const id = Number(fd.get("id"));
  const [b] = await db.select().from(schema.book).where(eq(schema.book.id, id));
  if (!b) return fail("This book was already deleted.");
  const used =
    (await cnt(sql`select count(*)::int n from stock_movement where book_id = ${id}`)) +
    (await cnt(sql`select count(*)::int n from daily_report_line where book_id = ${id}`));
  if (used) return fail(`"${b.title}" has stock or sales history, so it can't be deleted.`, "Use “Mark as Inactive” to hide it from new receipts and sales.");
  await db.delete(schema.bookPriceHistory).where(eq(schema.bookPriceHistory.bookId, id));
  await db.delete(schema.book).where(eq(schema.book.id, id));
  await logActivity(u.id, `${u.name} deleted the book "${b.title}" (${b.language})`);
  revalidatePath("/books");
  return ok(`"${b.title}" deleted.`);
}

export async function deletePerson(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin", "manager");
  const id = String(fd.get("id"));
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  if (!p) return fail("This person was already deleted.");
  if (p.id === u.id) return fail("You can't delete your own account.");
  if (!managerMayManage(u, p)) return fail("You can only delete devotees and Co-Sevaks of your own Dham.");
  const used =
    (await cnt(sql`select count(*)::int n from daily_report where devotee_id = ${id}`)) +
    (await cnt(sql`select count(*)::int n from stock_movement where devotee_id = ${id} or created_by = ${id}`)) +
    (await cnt(sql`select count(*)::int n from money_submission where devotee_id = ${id}`));
  if (used) return fail(`${p.name} has books, sales or money history, so the account can't be deleted.`, "Use “Mark as Inactive” — they can't log in, and their history stays correct.");
  await db.delete(schema.notification).where(eq(schema.notification.userId, id));
  await db.delete(schema.user).where(eq(schema.user.id, id)); // sessions & login cascade
  await logActivity(u.id, `${u.name} deleted the account of ${p.name}`, { dhamId: p.dhamId });
  revalidatePath("/people");
  return ok(`${p.name}'s account deleted.`);
}

const EditPerson = z.object({
  id: z.string().min(1),
  name: s(2, "Please enter the full name."),
  phone: z
    .string()
    .trim()
    .transform((v) => normalizeMobile(v) ?? "")
    .refine((v) => v.length === 10, "Please enter a valid 10-digit mobile number (starts with 6, 7, 8 or 9)."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => !v || z.string().email().safeParse(v).success, "Please enter a valid email or leave it empty."),
  dhamId: z.coerce.number().int().optional(),
  role: z.enum(["manager", "devotee", "admin", "contact", "viewer", "temple_store"]).optional(),
  accessUntil: z.string().optional(),
  viewAs: z.enum(["admin", "manager", "devotee"]).optional(),
  viewUserId: z.string().optional(),
  team: z.enum(["devotee", "cosevak"]).optional(),
});

export async function updatePerson(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin", "manager");
  const p = EditPerson.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const d = p.data;
  const [cur] = await db.select().from(schema.user).where(eq(schema.user.id, d.id));
  if (!cur) return fail("Person not found.");
  if (!managerMayManage(u, cur)) return fail("You can only edit devotees and Co-Sevaks of your own Dham.");
  const [dup] = await db.select().from(schema.user).where(and(eq(schema.user.phone, d.phone), ne(schema.user.id, d.id)));
  if (dup) return fail("This mobile number belongs to someone else.", `It is ${dup.name}'s number.`, { phone: "Already registered" });
  const email = d.email ?? (cur.email.endsWith("@users.gaurangadham.local") ? `m${d.phone}@users.gaurangadham.local` : cur.email);
  const [dupE] = await db.select().from(schema.user).where(and(eq(schema.user.email, email), ne(schema.user.id, d.id)));
  if (dupE) return fail("This email belongs to someone else.", undefined, { email: "Already registered" });
  // A Sector Sevak may move a devotee of their own Dham to Co-Sevak, or a Co-Sevak back to devotee.
  const teamOk = u.role === "manager" && d.team && (cur.role === "devotee" || (cur.role === "manager" && cur.isCoSevak));
  if (teamOk && d.team === "cosevak" && cur.role === "devotee" && cur.approvalStatus !== "approved")
    return fail("Please approve this devotee first.", "Only an approved devotee can become a Co-Sevak.");
  const role = u.role === "admin" && d.role ? d.role : teamOk ? (d.team === "cosevak" ? "manager" : "devotee") : cur.role;
  const isCoSevak = role !== "manager" ? false : u.role === "admin" ? fd.get("coSevak") === "on" : teamOk ? true : cur.isCoSevak;
  if (u.role === "manager" && isCoSevak && !(cur.role === "manager" && cur.isCoSevak)) {
    const full = await coSevakFull(cur.dhamId!, cur.id);
    if (full) return fail(full.title, full.detail, { team: "Limit reached" });
  }
  const level = role === "viewer" ? (u.role === "admin" && d.viewAs ? d.viewAs : (cur.viewAs ?? "admin")) : null;
  const dhamId = !needsDham(role, level) ? null : u.role === "admin" && d.dhamId ? d.dhamId : cur.dhamId;
  if (needsDham(role, level) && !dhamId) return fail("Please choose the Dham.", undefined, { dhamId: "Please choose the Dham." });
  const vf = await viewerFields(role, level ?? undefined, dhamId, d.viewUserId || cur.viewUserId || undefined);
  if (!vf.ok) return fail(vf.error, undefined, { viewUserId: vf.error });
  if (cur.id === u.id && role !== cur.role) return fail("You can't change your own role.");
  // Safety: someone who still holds books, money or an open transfer can't move to a role that can't hold them.
  if (role !== cur.role) {
    const block = roleChangeBlock(cur.name, cur.role, role, await holdingsOf(cur.id));
    if (block) return fail(block.title, block.detail, { role: "Clear books and money first" });
  }
  const accessUntil = role === "viewer" ? (d.accessUntil || cur.accessUntil) : null;
  if (role === "viewer" && (!accessUntil || !/^\d{4}-\d{2}-\d{2}$/.test(accessUntil)))
    return fail("Please choose the last day of access.", undefined, { accessUntil: "Choose a date" });
  await db.update(schema.user).set({ name: d.name, phone: d.phone, email, role, dhamId, accessUntil, ...vf.set, isCoSevak, ...(role === "viewer" ? { isCentralStoreSevak: false, canSeeAvailability: false } : {}), updatedAt: new Date() }).where(eq(schema.user.id, d.id));
  if (role !== cur.role || isCoSevak !== cur.isCoSevak) {
    const key = (r: string, co: boolean) => (r === "manager" && co ? "cosevak" : r);
    const label = (r: string, co: boolean) => ROLE_LABEL[r as keyof typeof ROLE_LABEL] + (r === "manager" && co ? " (Co-Sevak)" : "");
    await db.insert(schema.accessAudit).values({ userId: d.id, actorId: u.id, permission: "role", oldValue: key(cur.role, cur.isCoSevak), newValue: key(role, isCoSevak), reason: null });
    await logActivity(u.id, `${u.name} changed the role of ${d.name} from ${label(cur.role, cur.isCoSevak)} to ${label(role, isCoSevak)}`, { dhamId, entity: "user", entityId: d.id });
  }
  await logActivity(u.id, `${u.name} updated the details of ${d.name}`, { dhamId });
  revalidatePath("/people");
  return ok("Changes saved.", d.phone !== cur.phone ? `${d.name} now logs in with ${d.phone}.` : undefined);
}

export async function deleteDrive(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const id = Number(fd.get("id"));
  const [c] = await db.select().from(schema.campaign).where(eq(schema.campaign.id, id));
  if (!c) return fail("This drive was already deleted.");
  // Reports and stock stay; they simply stop being tagged with this drive.
  await db.update(schema.dailyReport).set({ campaignId: null }).where(eq(schema.dailyReport.campaignId, id));
  await db.update(schema.stockMovement).set({ campaignId: null }).where(eq(schema.stockMovement.campaignId, id));
  await db.delete(schema.campaign).where(eq(schema.campaign.id, id));
  await logActivity(u.id, `${u.name} deleted the distribution drive "${c.name}"`);
  revalidatePath("/drives");
  return ok(`Drive "${c.name}" deleted.`, "Its reports and stock are kept, just no longer tagged with this drive.");
}

export async function updateDrive(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const p = z
    .object({
      id: z.coerce.number().int().positive(),
      name: s(2, "Please give the drive a name."),
      description: opt,
      dhamId: z.coerce.number().int().optional().transform((v) => (v ? v : null)),
      startDate: s(10, "Please choose the start date."),
      endDate: opt,
    })
    .refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ["endDate"], message: "End date must be after the start date." })
    .safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const { id, ...rest } = p.data;
  await db.update(schema.campaign).set(rest).where(eq(schema.campaign.id, id));
  await logActivity(u.id, `${u.name} updated the drive "${rest.name}"`);
  revalidatePath("/drives");
  return ok("Changes saved.");
}

/* ---------------- Notifications ---------------- */

/** Open one notification: mark it read (the bell count drops at once) and give back where it points. */
export async function openNotification(id: number): Promise<{ link: string | null }> {
  const u = await requireSignedIn();
  allowSelfWrite(); // own notifications only
  const [row] = await db
    .update(schema.notification)
    .set({ isRead: true })
    .where(and(eq(schema.notification.id, Number(id)), eq(schema.notification.userId, u.selfId)))
    .returning({ link: schema.notification.link });
  revalidatePath("/", "layout");
  return { link: row?.link ?? null };
}

export async function deleteNotification(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireSignedIn();
  allowSelfWrite(); // own notifications / password / tour only
  await db.delete(schema.notification).where(and(eq(schema.notification.id, Number(fd.get("id"))), eq(schema.notification.userId, u.selfId)));
  revalidatePath("/", "layout");
  return ok("Deleted.");
}

export async function clearNotifications(_: ActionState): Promise<ActionState> {
  const u = await requireSignedIn();
  allowSelfWrite(); // own notifications / password / tour only
  await db.delete(schema.notification).where(eq(schema.notification.userId, u.selfId));
  revalidatePath("/", "layout");
  return ok("All notifications cleared.");
}


/** Chakra Sevak only: let a Sector Sevak or devotee see Book Availability across all Dhams. */
export async function toggleAvailability(fd: FormData) {
  const u = await requireUser("admin");
  const id = String(fd.get("id"));
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  if (!p || (p.role !== "manager" && p.role !== "devotee")) return;
  await db.update(schema.user).set({ canSeeAvailability: !p.canSeeAvailability }).where(eq(schema.user.id, id));
  await logActivity(u.id, `${u.name} ${p.canSeeAvailability ? "removed" : "gave"} Book Availability access ${p.canSeeAvailability ? "from" : "to"} ${p.name}`, { dhamId: p.dhamId, entity: "user", entityId: id });
  revalidatePath("/people");
}

/** Chakra Sevak only: give or remove Book Availability access for everyone in a role at once. */
export async function setAvailabilityForRole(fd: FormData) {
  const u = await requireUser("admin");
  const role = String(fd.get("role"));
  if (role !== "manager" && role !== "devotee") return;
  const on = fd.get("on") === "1";
  await db.update(schema.user).set({ canSeeAvailability: on }).where(eq(schema.user.role, role));
  await logActivity(u.id, `${u.name} ${on ? "gave" : "removed"} Book Availability access ${on ? "to" : "from"} all ${role === "manager" ? "Sector Sevaks" : "devotees"}`);
  revalidatePath("/people");
}
