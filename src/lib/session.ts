import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { auth } from "./auth";
import { db, schema } from "@/db";
import type { Role } from "./terms";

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
  /** The main login, shown as "Admin". */
  isMainAdmin: boolean;
};

export const getUser = cache(async (): Promise<AppUser | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  const [u] = await db.select().from(schema.user).where(eq(schema.user.id, s.user.id));
  if (!u || !u.isActive) return null;
  let dhamName: string | null = null;
  if (u.dhamId) {
    const [d] = await db.select().from(schema.dham).where(eq(schema.dham.id, u.dhamId));
    dhamName = d?.name ?? null;
  }
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    dhamId: u.dhamId,
    phone: u.phone,
    onboarded: u.onboarded,
    dhamName,
    isCoSevak: u.isCoSevak,
    // Book Availability stays its own grant (Chakra Sevak gives it). For a devotee it works only while Book Distribution is on too.
    canSeeAvailability: u.approvalStatus === "approved" && (u.role === "admin" || (u.role === "manager" && u.canSeeAvailability) || (u.role === "devotee" && u.canSeeAvailability && u.canDistributeBooks)),
    approvalStatus: u.approvalStatus,
    canDistribute: u.approvalStatus === "approved" && (u.role !== "devotee" || u.canDistributeBooks),
    canViewDhamSales: u.approvalStatus === "approved" && (u.role === "admin" || u.role === "manager" || (u.role === "devotee" && u.canViewDhamSales)),
    isCentral: u.approvalStatus === "approved" && (u.role === "admin" || u.isCentralStoreSevak),
    isMainAdmin: u.role === "admin" && u.isMainAdmin,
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
  if (roles.length ? !roles.includes(u.role) : u.role === "contact") redirect("/dashboard?denied=1");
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
  return u;
}

/** Central Store work: a Chakra Sevak, or anyone given the Central Store Sevak permission. */
export async function requireCentral(): Promise<AppUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (!u.isCentral) redirect("/dashboard?denied=1");
  return u;
}
