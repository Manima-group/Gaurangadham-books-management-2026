import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getUser } from "@/lib/session";
import { baseUrl, inviteLink, qrPreviewPng } from "@/lib/registration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The QR picture shown on Registration QR. Drawn only when a row is on screen (the page used to
 * draw every active QR before it could show anything). Same access rules as the PDF download.
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  if (!u) return err("Please log in again.", 401);
  if (u.approvalStatus !== "approved" || (u.role !== "manager" && u.role !== "admin")) return err("Only Sector Sevaks and Chakra Sevaks can see this.", 403);
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return err("Not found.", 404);
  const [inv] = await db.select().from(schema.registrationInvite).where(eq(schema.registrationInvite.id, id));
  if (!inv || (u.role !== "admin" && inv.dhamId !== u.dhamId)) return err("Not found.", 404);
  if (inv.revokedAt || inv.expiresAt < new Date()) return err("This QR is no longer active.", 410);
  const png = await qrPreviewPng(inviteLink(await baseUrl(), inv.token));
  // A QR never changes for the same link, so the phone may keep it for a while (private: it is a sign-up link).
  return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
}
