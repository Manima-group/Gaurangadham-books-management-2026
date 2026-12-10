import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getUser } from "@/lib/session";

/** Tap on a phone pop-up: mark that notification read, then open its page. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const go = (path: string) => NextResponse.redirect(new URL(path, req.url));
  const u = await getUser().catch(() => null);
  if (!u) return go("/login");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return go("/notifications");
  try {
    const [row] = await db
      .update(schema.notification)
      .set({ isRead: true })
      .where(and(eq(schema.notification.id, id), eq(schema.notification.userId, u.selfId)))
      .returning({ link: schema.notification.link });
    const link = row?.link;
    return go(link && link.startsWith("/") && !link.startsWith("//") ? link : "/notifications");
  } catch {
    return go("/notifications");
  }
}
