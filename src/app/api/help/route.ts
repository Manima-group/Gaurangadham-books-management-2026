import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getUser } from "@/lib/session";
import { liveAnswer, dhamSevaks } from "@/lib/help/live";
import { topicsFor } from "@/lib/help/topics";
import { logActivity, notify } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const roleTag = (u: { role: string; readOnly: boolean; isCentral: boolean }) => `${u.readOnly ? "viewer" : u.role}${u.isCentral && u.role !== "admin" ? "+central" : ""}`;
const KINDS = new Set(["open", "topic", "unmatched", "helpful", "unhelpful", "ask", "contact", "download", "voice"]);

/** Live "my numbers": GET /api/help?live=<key>. Only the signed-in person's own data. */
export async function GET(req: NextRequest) {
  const u = await getUser();
  if (!u) return json({ error: "Please log in again." }, 401);
  const key = req.nextUrl.searchParams.get("live") ?? "";
  try {
    const a = await liveAnswer(u, key);
    if (!a) return json({ error: "This answer is not available for your role." }, 403);
    return json(a);
  } catch (e) {
    console.error("[help] live", key, e);
    return json({ error: "Couldn't get your numbers just now. Please try again." }, 500);
  }
}

/** POST: { log: {kind, topic?, words?} } or { ask: "message" } */
export async function POST(req: NextRequest) {
  const u = await getUser();
  if (!u) return json({ error: "Please log in again." }, 401);
  const body = (await req.json().catch(() => ({}))) as { log?: { kind?: string; topic?: string; words?: string }; ask?: string };

  if (body.log) {
    const { kind = "", topic, words } = body.log;
    if (!KINDS.has(kind)) return json({ ok: false }, 400);
    const topicId = topic && topicsFor(u).some((t) => t.id === topic) ? topic : null;
    // Unmatched words only, digits removed: no amounts or phone numbers are kept.
    const w = kind === "unmatched" && words ? words.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 80) : null;
    after(async () => {
      try {
        await db.insert(schema.helpLog).values({ role: roleTag(u), kind: kind as "open", topicId, words: w });
        if (Math.random() < 0.02) await db.delete(schema.helpLog).where(lt(schema.helpLog.createdAt, sql`now() - interval '90 days'`));
      } catch {
        /* table not created yet: the chat still works */
      }
    });
    return json({ ok: true });
  }

  if (typeof body.ask === "string") {
    if (u.readOnly) return json({ error: "View-only access can't send messages." }, 403);
    if (!topicsFor(u).some((t) => t.special === "ask") || !u.dhamId) return json({ error: "Not available for your role." }, 403);
    const msg = body.ask.replace(/\s+/g, " ").trim().slice(0, 300);
    if (msg.length < 3) return json({ error: "Please write a few words." }, 400);
    const sevaks = await dhamSevaks(u.dhamId);
    if (!sevaks.length) return json({ error: "Your Dham has no Sector Sevak in the app yet." }, 404);
    const title = `Help request from ${u.name}`;
    // At most 5 requests an hour, so the Sector Sevak is never flooded.
    const recent = await db.$count(
      schema.notification,
      and(eq(schema.notification.userId, sevaks[0].id), eq(schema.notification.title, title), gte(schema.notification.createdAt, sql`now() - interval '1 hour'`)),
    );
    if (recent >= 5) return json({ error: "You've sent 5 requests this hour. Please wait for a reply or call your Sector Sevak." }, 429);
    await notify(sevaks.map((s) => s.id), title, msg, `/dham/${u.dhamId}/devotee/${u.id}`);
    await logActivity(u.id, `${u.name} asked the Sector Sevak for help from the help chat`, { dhamId: u.dhamId });
    after(async () => {
      try { await db.insert(schema.helpLog).values({ role: roleTag(u), kind: "ask" }); } catch { /* table not created yet */ }
    });
    return json({ ok: true, to: sevaks.filter((s) => !s.isCoSevak).map((s) => s.name)[0] ?? sevaks[0].name });
  }
  return json({ error: "Unknown request." }, 400);
}

