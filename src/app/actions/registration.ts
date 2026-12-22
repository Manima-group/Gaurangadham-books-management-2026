"use server";

import { plural } from "@/lib/format";
import { stallCollectedBy } from "@/lib/stalls";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { auth, hashPassword } from "@/lib/auth";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { requireApproved, requireUser } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { canManageAccess, clientIp, INVITE_DAYS, inviteContext, ipHash, newDevoteeDefaults, newToken, qrNeedsApproval, RATE } from "@/lib/registration";
import { newDevoteeAccess, qrJoinAccess } from "@/lib/qr-access";

/* ---------------- Invites (Sector Sevak / Chakra Sevak) ---------------- */

export async function createInvite(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  // A Sector Sevak's link is always for their own Dham — the Dham is never taken from the form for them.
  const dhamId = u.role === "admin" ? Number(fd.get("dhamId")) : u.dhamId;
  if (!dhamId) return fail("Please choose the Dham.", undefined, { dhamId: "Choose a Dham" });
  const [d] = await db.select().from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!d || !d.isActive) return fail("Please choose an active Dham.");
  const days = Number(fd.get("days") || 90);
  if (!(INVITE_DAYS as readonly number[]).includes(days)) return fail("Please choose how long the link works.");
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  // One active QR per Dham: an old one must be turned off before a new one is made.
  // The lock stops two quick presses (or two Sevaks at once) from both creating one.
  const existing = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('registration_invite'), ${dhamId})`);
    const [cur] = await tx.select({ expiresAt: schema.registrationInvite.expiresAt }).from(schema.registrationInvite)
      .where(and(eq(schema.registrationInvite.dhamId, dhamId), isNull(schema.registrationInvite.revokedAt), gt(schema.registrationInvite.expiresAt, new Date())))
      .limit(1);
    if (cur) return cur;
    await tx.insert(schema.registrationInvite).values({ token: newToken(), dhamId, createdBy: u.id, expiresAt });
    return null;
  });
  if (existing) {
    revalidatePath("/people/registration"); // a page opened earlier now shows the QR that already exists
    return fail(
      `${d.name} already has a registration QR.`,
      `Only one QR can be active for a Dham. Use the one under Active QR codes, or press "Turn off this QR" on it first and then create a new one.`,
      u.role === "admin" ? { dhamId: `${d.name} already has an active QR` } : undefined,
    );
  }
  await logActivity(u.id, `${u.name} created a registration QR / link for ${d.name} (valid ${days} days)`, { dhamId });
  revalidatePath("/people/registration");
  return ok("Registration link ready 🙏", "Download the QR as PDF and print it, or share the link.");
}

export async function revokeInvite(fd: FormData) {
  const u = await requireUser("manager", "admin");
  const id = Number(fd.get("id"));
  const [inv] = await db.select().from(schema.registrationInvite).where(eq(schema.registrationInvite.id, id));
  if (!inv || (u.role !== "admin" && inv.dhamId !== u.dhamId)) return;
  await db.update(schema.registrationInvite).set({ revokedAt: new Date(), revokedBy: u.id }).where(eq(schema.registrationInvite.id, id));
  await logActivity(u.id, `${u.name} turned off a registration QR / link`, { dhamId: inv.dhamId });
  revalidatePath("/people/registration");
}

/* ---------------- Self-registration (public) ---------------- */

const RegSchema = z
  .object({
    name: z.string().trim().min(2, "Please write your full name.").max(80, "Name is too long."),
    phone: z
      .string()
      .trim()
      .transform((v) => v.replace(/[^\d]/g, "").replace(/^(91|0)(?=\d{10}$)/, ""))
      .refine((v) => /^[6-9]\d{9}$/.test(v), "Please enter a valid 10-digit mobile number."),
    password: z.string().min(6, "Password must have at least 6 characters.").max(72, "Password is too long."),
    confirm: z.string(),
    consent: z.literal("on", { errorMap: () => ({ message: "Please agree to continue." }) }),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The two passwords are not the same." });

export async function registerDevotee(_: ActionState, fd: FormData): Promise<ActionState> {
  const token = String(fd.get("token") || "");
  const ctx = await inviteContext(token);
  if (ctx.state !== "ok")
    return fail("This registration link is not valid any more.", "Please ask your Sector Sevak for a new QR code or link.");
  const ip = ipHash(await clientIp());
  const [{ byIp }] = (await db.execute(
    sql`select count(*)::int as "byIp" from registration_attempt where ip_hash = ${ip} and created_at > now() - interval '1 hour'`,
  )) as unknown as { byIp: number }[];
  const [{ byInvite }] = (await db.execute(
    sql`select count(*)::int as "byInvite" from registration_attempt where invite_id = ${ctx.invite.id} and created_at > now() - interval '1 hour'`,
  )) as unknown as { byInvite: number }[];
  if (byIp >= RATE.perIpHour || byInvite >= RATE.perInviteHour)
    return fail("Too many sign-ups from here right now.", "Please wait an hour and try again, or ask your Sector Sevak to add you.");
  await db.insert(schema.registrationAttempt).values({ inviteId: ctx.invite.id, ipHash: ip });

  const p = RegSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const d = p.data;
  // One account per mobile number: never attach this sign-up to an existing account, never move someone's Dham.
  const [existing] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.phone, d.phone));
  if (existing)
    return fail(
      "This mobile number already has an account.",
      "Please log in with it. If you forgot the password, ask your Sector Sevak to reset it.",
      { phone: "Already registered — please log in" },
    );
  // Chakra Sevak switch, read on the server at sign-up time. OFF (default): access at once.
  const needsApproval = await qrNeedsApproval();
  const access = qrJoinAccess(needsApproval);
  const extra = newDevoteeAccess(!needsApproval, await newDevoteeDefaults());
  const id = randomUUID();
  const email = `m${d.phone}@users.gaurangadham.local`;
  const password = await hashPassword(d.password);
  try {
    await db.transaction(async (tx) => {
      await tx.insert(schema.user).values({
        id,
        name: d.name,
        email,
        emailVerified: false, // the mobile number is self-declared; Sevak approval is authorisation, not verification
        role: "devotee",
        dhamId: ctx.dham.id, // from the invite on the server — never from the form
        phone: d.phone,
        ...access,
        ...extra,
        registeredVia: ctx.invite.id,
        addedBy: ctx.invite.createdBy,
      });
      await tx.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password });
    });
  } catch {
    return fail("This mobile number already has an account.", "Please log in with it.", { phone: "Already registered" });
  }
  await db
    .update(schema.registrationAttempt)
    .set({ ok: true })
    .where(and(eq(schema.registrationAttempt.ipHash, ip), eq(schema.registrationAttempt.inviteId, ctx.invite.id), sql`${schema.registrationAttempt.createdAt} > now() - interval '1 hour'`));
  if (needsApproval) {
    await logActivity(id, `${d.name} registered with the ${ctx.dham.name} QR — awaiting Sector Sevak approval`, { dhamId: ctx.dham.id });
    await notify(await dhamManagers(ctx.dham.id, true), "New registration request", `${d.name} registered for ${ctx.dham.name}. Please review.`, "/people/requests");
  } else {
    await audit(id, id, "approval", "pending", "approved", "Joined by QR — approval switch OFF");
    await audit(id, id, "book_distribution", "off", "on", "Joined by QR — approval switch OFF");
    if (extra.canViewDhamSales) await audit(id, id, "dham_sales_view", "off", "on", "Joined by QR — new devotee default");
    await logActivity(id, `${d.name} joined ${ctx.dham.name} with the QR — Book Distribution and Contacts on`, { dhamId: ctx.dham.id });
    await notify(await dhamManagers(ctx.dham.id, true), "New devotee joined", `${d.name} joined ${ctx.dham.name} with the QR. Send books to start distribution.`, "/people");
  }
  try {
    await auth.api.signInEmail({ body: { email, password: d.password }, headers: await headers() });
  } catch {
    return ok("Registration done 🙏", "Please log in with your mobile number and password.", { label: "Log in", href: "/login" });
  }
  redirect("/dashboard");
}

/* ---------------- Review (approve / reject) ---------------- */

async function audit(userId: string, actorId: string, permission: "approval" | "book_distribution" | "dham_sales_view" | "central_store" | "temple_store" | "temple_sale", oldValue: string | null, newValue: string, reason?: string | null) {
  await db.insert(schema.accessAudit).values({ userId, actorId, permission, oldValue, newValue, reason: reason || null });
}

export async function reviewRegistrations(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const ids = fd.getAll("ids").map(String).filter(Boolean).slice(0, 200);
  const decision = fd.get("decision") === "reject" ? "rejected" : "approved";
  const reason = String(fd.get("reason") || "").trim() || null;
  const grantDistribute = fd.get("grantDistribute") === "on";
  const grantDhamSales = fd.get("grantDhamSales") === "on";
  const defaults = await newDevoteeDefaults(); // Book Availability is the Chakra Sevak's default, never the reviewer's choice
  if (!ids.length) return fail("Please choose at least one person.");
  if (decision === "rejected" && (!reason || reason.length < 3)) return fail("Please write the reason for not approving.", undefined, { reason: "Reason needed" });
  const people = await db.select().from(schema.user).where(inArray(schema.user.id, ids));
  const allowed = people.filter((p) => p.approvalStatus === "pending" && canManageAccess(u, p));
  if (!allowed.length) return fail("These requests were already reviewed, or are not in your Dham.");
  for (const p of allowed) {
    // Only rows still pending are changed: two Sevaks reviewing at once can't both decide.
    const done = await db
      .update(schema.user)
      .set({
        approvalStatus: decision,
        reviewedBy: u.id,
        reviewedAt: new Date(),
        reviewNote: reason,
        ...(decision === "approved" ? { canDistributeBooks: grantDistribute, canViewDhamSales: grantDhamSales, canSeeAvailability: defaults.availability } : {}),
      })
      .where(and(eq(schema.user.id, p.id), eq(schema.user.approvalStatus, "pending")))
      .returning({ id: schema.user.id });
    if (!done.length) continue;
    await audit(p.id, u.id, "approval", "pending", decision, reason);
    if (decision === "approved") {
      if (grantDistribute) await audit(p.id, u.id, "book_distribution", "off", "on", "Given at approval");
      if (grantDhamSales) await audit(p.id, u.id, "dham_sales_view", "off", "on", "Given at approval");
      await notify([p.id], "Your registration is approved 🙏", grantDistribute ? "You can now start book distribution." : "Your Sector Sevak will turn on what you need.", "/dashboard");
    } else {
      await notify([p.id], "Your registration was not approved", reason ?? undefined, "/dashboard");
    }
    await logActivity(u.id, `${u.name} ${decision === "approved" ? "approved" : "did not approve"} the registration of ${p.name}`, { dhamId: p.dhamId });
  }
  revalidatePath("/people/requests");
  revalidatePath("/people");
  const n = allowed.length;
  return ok(decision === "approved" ? `${n} ${n === 1 ? "person" : "people"} approved.` : `${n} ${n === 1 ? "request" : "requests"} not approved.`);
}

/* ---------------- Access toggles (after approval) ---------------- */

export async function setAccess(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const id = String(fd.get("id") || "");
  const permission = fd.get("permission") === "dham_sales_view" ? "dham_sales_view" : fd.get("permission") === "book_distribution" ? "book_distribution" : null;
  const value = fd.get("value") === "on";
  const reason = String(fd.get("reason") || "").trim() || null;
  if (!permission) return fail("Unknown access.");
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  if (!p || !canManageAccess(u, p)) return fail("You can change access only for devotees of your own Dham.");
  if (p.approvalStatus !== "approved") return fail("Approve the registration first.");
  const col = permission === "book_distribution" ? "canDistributeBooks" : "canViewDhamSales";
  const old = p[col];
  if (old === value) return ok("No change.");
  const changed = await db.update(schema.user).set({ [col]: value })
    .where(and(eq(schema.user.id, id), eq(schema.user[col], old))).returning({ id: schema.user.id });
  if (!changed.length) return fail("Someone else just changed this. Please refresh and try again.");
  // Turning Book Distribution off never removes stock or money: we record what they still hold so the Sevak can take it back.
  let still = "";
  if (permission === "book_distribution" && !value) {
    const [x] = (await db.execute(sql`
      select
        coalesce((select sum(case when m.to_holder = ${"devotee:" + id} then m.qty else -m.qty end) from stock_movement m where ${"devotee:" + id} in (m.to_holder, m.from_holder)), 0)::int as books,
        (coalesce((select sum(collected_paise) from daily_report where devotee_id = ${id} and status in ('submitted','approved','changes_required')), 0)
          + ${stallCollectedBy(sql`${id}`)}
          + coalesce((select sum(amount_paise) from lost_charge where devotee_id = ${id}), 0)
          - coalesce((select sum(amount_paise) from money_submission where devotee_id = ${id} and status <> 'disputed'), 0))::bigint as money,
        (select count(*) from dham_transfer t where t.status in ('requested','approved','accepted','sent','partially_received') and ${"devotee:" + id} in (coalesce(t.to_holder,''), coalesce(t.from_holder,'')))::int as transfers,
        (select count(distinct c.stall_id) from stall_contribution c join book_stall b on b.id = c.stall_id
          where c.user_id = ${id} and c.status = 'confirmed' and b.status in ('draft','active','closing','disputed','pending_approval'))::int as stalls`)) as unknown as { books: number; money: number; transfers: number; stalls: number }[];
    const parts = [
      Number(x.books) > 0 ? `${x.books} books in hand` : "",
      Number(x.money) > 0 ? `₹${(Number(x.money) / 100).toLocaleString("en-IN")} not handed over` : "",
      Number(x.transfers) > 0 ? plural(Number(x.transfers), "open transfer") : "",
      Number(x.stalls) > 0 ? `books on ${plural(Number(x.stalls), "open stall")}` : "",
    ].filter(Boolean);
    still = parts.join(", ");
  }
  await audit(id, u.id, permission, old ? "on" : "off", value ? "on" : "off", [reason, still ? `Still holds: ${still}` : ""].filter(Boolean).join(" · ") || null);
  const label = permission === "book_distribution" ? "Book Distribution" : "Dham Sales View";
  await logActivity(u.id, `${u.name} turned ${value ? "on" : "off"} ${label} for ${p.name}`, { dhamId: p.dhamId });
  await notify([id], `${label} ${value ? "turned on" : "turned off"}`, value ? "You can use it now." : undefined, "/dashboard");
  revalidatePath("/people");
  revalidatePath(`/people/requests`);
  return ok(
    `${label} ${value ? "enabled" : "disabled"} for ${p.name}.`,
    still ? `${p.name} still has ${still}. Nothing was removed — use Take Back Books for the books; they can still hand over money with Submit Money.` : undefined,
  );
}

/** Chakra Sevak gives / removes the Central Store Sevak permission (any approved person). */
export async function toggleCentral(fd: FormData) {
  const u = await requireApproved("admin");
  const id = String(fd.get("id"));
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  if (!p || p.approvalStatus !== "approved" || p.role === "admin" || p.role === "contact") return;
  const value = !p.isCentralStoreSevak;
  await db.update(schema.user).set({ isCentralStoreSevak: value }).where(eq(schema.user.id, id));
  await audit(id, u.id, "central_store", p.isCentralStoreSevak ? "on" : "off", value ? "on" : "off", null);
  await logActivity(u.id, `${u.name} ${value ? "made" : "removed"} ${p.name} ${value ? "a" : "as"} Central Store Sevak`, { dhamId: p.dhamId });
  revalidatePath("/people");
}

/** Chakra Sevak gives / removes the Temple Store Sevak permission: confirms Temple sales (books back + money settled). */
export async function toggleTempleStore(fd: FormData) {
  const u = await requireApproved("admin");
  const id = String(fd.get("id"));
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  // Temple Store Sevak is its own role now: this old switch can only be cleared, never turned on.
  if (!p || !p.isTempleStoreSevak) return;
  const value = false;
  await db.update(schema.user).set({ isTempleStoreSevak: value }).where(eq(schema.user.id, id));
  await audit(id, u.id, "temple_store", p.isTempleStoreSevak ? "on" : "off", value ? "on" : "off", null);
  await logActivity(u.id, `${u.name} ${value ? "made" : "removed"} ${p.name} ${value ? "a" : "as"} Temple Store Sevak`, { dhamId: p.dhamId });
  revalidatePath("/people");
}

/** Temple sale for one person (OFF by default). Chakra Sevak, or the Sector Sevak of that person's Dham. */
export async function toggleTempleSale(fd: FormData) {
  const u = await requireApproved("admin", "manager");
  if (u.readOnly) return;
  const id = String(fd.get("id"));
  const [p] = await db.select().from(schema.user).where(eq(schema.user.id, id));
  if (!p || p.approvalStatus !== "approved" || (p.role !== "devotee" && p.role !== "manager")) return;
  if (u.role === "manager" && p.dhamId !== u.dhamId) return;
  const value = !p.canTempleSale;
  await db.update(schema.user).set({ canTempleSale: value }).where(eq(schema.user.id, id));
  await audit(id, u.id, "temple_sale", p.canTempleSale ? "on" : "off", value ? "on" : "off", null);
  await logActivity(u.id, `${u.name} turned Temple sale ${value ? "ON" : "OFF"} for ${p.name}`, { dhamId: p.dhamId });
  revalidatePath("/people");
}

/* ---------------- Chakra Sevak switch: QR sign-ups need approval? ---------------- */

export async function setQrApproval(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const on = fd.get("value") === "on";
  const [org] = await db.select({ id: schema.organization.id }).from(schema.organization).limit(1);
  if (!org) return fail("Organisation not set up yet.", "Finish step 1 of Setup first.");
  await db.update(schema.organization).set({ qrNeedsApproval: on }).where(eq(schema.organization.id, org.id));
  await logActivity(u.id, `${u.name} turned QR sign-up approval ${on ? "ON (Sector Sevak approves each)" : "OFF (access at once)"}`, {});
  revalidatePath("/people/requests");
  revalidatePath("/people/registration");
  return ok(on
    ? "Approval ON — new QR sign-ups wait for the Sector Sevak."
    : "Approval OFF — new QR sign-ups get Contacts and Book Distribution at once.");
}

/* ---------------- Chakra Sevak setting: most Co-Sevaks per Dham ---------------- */

export async function setCoSevakLimit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const n = Number(fd.get("limit"));
  const dhamId = Number(fd.get("dhamId"));
  if (!Number.isInteger(n) || n < 0 || n > 10) return fail("Please choose a number from 0 to 10.", undefined, { limit: "0 to 10" });
  const [d] = await db.select({ id: schema.dham.id, name: schema.dham.name, v: schema.dham.maxCoSevaks }).from(schema.dham).where(eq(schema.dham.id, dhamId));
  if (!d) return fail("Dham not found.");
  await db.update(schema.dham).set({ maxCoSevaks: n }).where(eq(schema.dham.id, d.id));
  await logActivity(u.id, `${u.name} changed the Co-Sevak limit of ${d.name} from ${d.v} to ${n}`, { dhamId: d.id });
  revalidatePath("/people");
  return ok(`${d.name}: up to ${n} Co-Sevak${n === 1 ? "" : "s"}.`, "Co-Sevaks who already exist are not changed. You (Chakra Sevak) can still add more.");
}

/* ---------------- Chakra Sevak setting: access new devotees get once approved ---------------- */

export async function setNewDevoteeDefault(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("admin");
  const which = fd.get("which");
  if (which !== "dham_sales" && which !== "availability") return fail("Unknown setting.");
  const on = fd.get("value") === "on";
  const [org] = await db.select({ id: schema.organization.id }).from(schema.organization).limit(1);
  if (!org) return fail("Organisation not set up yet.", "Finish step 1 of Setup first.");
  await db.update(schema.organization)
    .set(which === "dham_sales" ? { newDevoteeDhamSales: on } : { newDevoteeAvailability: on })
    .where(eq(schema.organization.id, org.id));
  const label = which === "dham_sales" ? "Dham Sales View" : "Book Availability";
  await logActivity(u.id, `${u.name} set new devotees to get ${label}: ${on ? "ON" : "OFF"}`, {});
  revalidatePath("/people/requests");
  revalidatePath("/people");
  return ok(`New devotees will ${on ? "get" : "not get"} ${label} when they are approved.`, "People who already joined are not changed.");
}
