import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { auth } from "./auth";
import { db, schema } from "@/db";
import type { Role } from "./terms";
import { todayIST } from "./format";
import { accessEnded as endedOn } from "./access";

export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  dhamId: number | null;
  phone: string | null;
  onboarded: boolean;
  dhamName: string | null;
  isCoSevak: boolean;
  /** Chakra Sevak always; others only when a Chakra Sevak gave access. */
  canSeeAvailability: boolean;
  /** pending / rejected self-registrations may only see their status page. */
  approvalStatus: "pending" | "approved" | "rejected";
  /** Devotees: book work (sales, books, money, transfers, shared stalls). Sevaks always. */
  canDistribute: boolean;
  /** Devotees: read-only sales summary of their own Dham. Sevaks always. */
  canViewDhamSales: boolean;
  /** Central Store Sevak (or Chakra Sevak): Central receive / send. */
  isCentral: boolean;
  /** Chakra Sevak or Temple Store Sevak: gives Temple Store books to people and settles them (books back + money). */
  isTempleStore: boolean;
  /** A devotee who is the Temple Store Sevak: sees only the Temple Store and contact collection. */
  templeStoreOnly: boolean;
  /** Temple sale master switch (organization) is ON. */
  templeOn: boolean;
  /** May record Temple sales: app switch + Dham switch + own switch all ON, and book work allowed. */
  templeSale: boolean;
  /** Sector Sevak / devotee: the app and their Dham have Temple sale ON (Sevak sees the Dham's visits). */
  templeDham: boolean;
  /** The main login, shown as "Admin". */
  isMainAdmin: boolean;
  /** Darshan Sevak: opens every screen a Chakra Sevak opens, but every save is refused on the server. */
  readOnly: boolean;
  /** Darshan Sevak: last day of access (IST), or null. */
  accessUntil: string | null;
  /** Darshan Sevak: which screens they see. null for everyone else. */
  viewAs: "admin" | "manager" | "devotee" | null;
  /** The real signed-in person. Differs from id/name only for a Darshan Sevak watching a devotee. Use for own notifications, tour, greeting. */
  selfId: string;
  selfName: string;
  selfPhone: string | null;
  /** Event Stalls switch: ON for this person's Dham (Chakra Sevak: ON for at least one Dham). */
  eventStalls: boolean;
};

export const READ_ONLY_MESSAGE = "You have view-only access (Darshan Sevak). Nothing can be changed.";

/** Darshan Sevak access has ended (after the access-until day, IST). */
export const accessEnded = (accessUntil: string | null | undefined) => endedOn(accessUntil, todayIST());

/** Per request: set only by the few actions that change the person's own things (password, notifications, tour). */
const selfOnly = cache(() => ({ on: false }));

/** Call inside an action that only changes the signed-in person's own notifications, password or onboarding. */
export function allowSelfWrite() {
  selfOnly().on = true;
}

/**
 * Server lock for Darshan Sevak: any save through a role guard is refused. Page views (GET) pass.
 * A save is any server action — sent with JavaScript (Next-Action header) or as a plain form POST.
 * The middleware stamps every request with its method (x-gb-method), overwriting anything the browser sent.
 */
async function assertWritable(u: AppUser) {
  if (!u.readOnly || selfOnly().on) return;
  const h = await headers();
  const method = h.get("x-gb-method");
  const ct = h.get("content-type") ?? "";
  const isSave =
    !!h.get("next-action") ||
    (method != null ? method !== "GET" && method !== "HEAD" : ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded"));
  if (isSave) throw new Error(READ_ONLY_MESSAGE);
}

export const getUser = cache(async (): Promise<AppUser | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  const [me] = await db.select().from(schema.user).where(eq(schema.user.id, s.user.id));
  if (!me || !me.isActive) return null;
  const viewer = me.role === "viewer";
  if (viewer && (me.approvalStatus !== "approved" || accessEnded(me.accessUntil))) return null; // access ended → treated as logged out
  const viewAs = viewer ? (me.viewAs ?? "admin") : null;
  // Devotee view: the screens are the watched devotee's. Their record is only read, never written.
  let u = me;
  if (viewAs === "devotee") {
    const [w] = me.viewUserId ? await db.select().from(schema.user).where(eq(schema.user.id, me.viewUserId)) : [];
    if (!w || w.role !== "devotee" || !w.isActive) return null; // watched devotee gone or inactive → no access
    u = w;
  }
  const role: Role = viewAs ?? u.role; // a Darshan Sevak sees the screens of the level they were given
  const dhamId = viewAs === "admin" ? null : u.dhamId;
  let dhamName: string | null = null;
  let eventStalls = false;
  if (dhamId) {
    const [d] = await db.select().from(schema.dham).where(eq(schema.dham.id, dhamId));
    dhamName = d?.name ?? null;
    eventStalls = !!d?.eventStallsEnabled;
  } else if (role === "admin") {
    const [d] = await db.select({ id: schema.dham.id }).from(schema.dham).where(eq(schema.dham.eventStallsEnabled, true)).limit(1);
    eventStalls = !!d;
  }
  const approved = u.approvalStatus === "approved";
  const [org] = await db.select({ on: schema.organization.templeSalesEnabled }).from(schema.organization).limit(1);
  const templeOn = !!org?.on;
  let templeDham = false;
  if (templeOn && dhamId && (role === "devotee" || role === "manager")) {
    const [d] = await db.select({ on: schema.dham.templeSalesEnabled }).from(schema.dham).where(eq(schema.dham.id, dhamId));
    templeDham = !!d?.on;
  }
  // Temple Store Sevak is its own role: Temple Store + contact collection, nothing else, in its own screens.
  const storeOnly = approved && role === "temple_store" && !viewer;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role,
    dhamId,
    phone: u.phone,
    onboarded: me.onboarded,
    dhamName,
    isCoSevak: viewer ? false : u.isCoSevak,
    // Book Availability stays its own grant (Chakra Sevak gives it). For a devotee it works only while Book Distribution is on too.
    canSeeAvailability: approved && (role === "admin" || (role === "manager" && !viewer && u.canSeeAvailability) || (role === "devotee" && !storeOnly && u.canSeeAvailability && u.canDistributeBooks)),
    approvalStatus: u.approvalStatus,
    canDistribute: approved && role !== "temple_store" && (role !== "devotee" || u.canDistributeBooks),
    canViewDhamSales: approved && (role === "admin" || role === "manager" || (role === "devotee" && !storeOnly && u.canViewDhamSales)),
    isCentral: approved && (role === "admin" || (!viewer && !storeOnly && u.isCentralStoreSevak)),
    isTempleStore: approved && (role === "admin" || storeOnly), // only the Temple Store Sevak role (and the Chakra Sevak)
    templeOn: approved && templeOn,
    templeDham: approved && templeOn && templeDham,
    templeSale: approved && templeOn && templeDham && u.canTempleSale && (role === "manager" || (role === "devotee" && !storeOnly && u.canDistributeBooks)),
    isMainAdmin: !viewer && u.role === "admin" && u.isMainAdmin,
    readOnly: viewer,
    accessUntil: me.accessUntil ?? null,
    viewAs,
    selfId: me.id,
    selfName: me.name,
    selfPhone: me.phone,
    eventStalls: approved && eventStalls && !storeOnly,
    templeStoreOnly: storeOnly,
  };
});

/**
 * Signed-in user with one of `roles`. With no roles: any book-work role — a Contact Collection
 * Sevak is never let in by default; pages open to them call requireSignedIn() instead.
 */
export async function requireUser(...roles: Role[]): Promise<AppUser> {
  const u = await requireApproved(...roles);
  // Book work: a devotee needs the Book Distribution access their Sector Sevak turns on.
  if (u.role === "devotee" && !u.canDistribute) redirect("/dashboard?denied=1");
  return u;
}

/**
 * Approved (not pending / rejected) user with one of `roles` — without the Book Distribution check.
 * For work that is not book distribution: outreach contacts, Dham Sales View.
 */
export async function requireApproved(...roles: Role[]): Promise<AppUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (u.approvalStatus !== "approved") redirect("/dashboard");
  if (roles.length ? !roles.includes(u.role) : u.role === "contact" || u.role === "temple_store") redirect("/dashboard?denied=1");
  await assertWritable(u);
  return u;
}

/** Any signed-in user, Contact Collection Sevaks included (home, account, notifications). */
export async function requireSignedIn(): Promise<AppUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  return u;
}

/** Dham the user is allowed to see. Admin: optional filter. Manager/devotee: their own Dham, always. */
export function scopeDham(u: AppUser, requested?: number | null) {
  if (u.role === "admin") return requested ?? null;
  return u.dhamId ?? -1;
}

/**
 * Outreach (contact collection): approved users of `roles`, and also a devotee whose QR registration is
 * still pending — they may collect contacts before approval. Rejected registrations may not.
 */
export async function requireOutreach(...roles: Role[]): Promise<AppUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  const pendingDevotee = u.approvalStatus === "pending" && u.role === "devotee";
  if (u.approvalStatus !== "approved" && !pendingDevotee) redirect("/dashboard");
  if (!roles.includes(u.role)) redirect("/dashboard?denied=1");
  await assertWritable(u);
  return u;
}

/** Central Store work: a Chakra Sevak, or anyone given the Central Store Sevak permission. */
export async function requireCentral(): Promise<AppUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (!u.isCentral) redirect("/dashboard?denied=1");
  await assertWritable(u);
  return u;
}
