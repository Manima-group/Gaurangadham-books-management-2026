import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const none = (status: number) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

/** A picture the Chakra Sevak uploaded for a greeting. Anyone signed in may see it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getUser())) return none(401);
  try {
    const [p] = await db.select().from(schema.greetingPhoto).where(eq(schema.greetingPhoto.id, (await params).id));
    if (!p) return none(404);
    // A new upload gets a new address, so the phone may keep this one.
    return new NextResponse(new Uint8Array(Buffer.from(p.data, "base64")), {
      headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return none(404);
  }
}
