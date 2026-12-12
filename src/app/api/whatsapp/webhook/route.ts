import { NextResponse } from "next/server";
import { parsePayload, saveMessages, saveStatuses, signatureOk } from "@/lib/whatsapp-webhook";

export const dynamic = "force-dynamic";

/** Meta checks the webhook address once: echo the challenge only when the verify token matches. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token) {
    console.info("[whatsapp webhook] verified by Meta");
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Replies and delivery updates from Meta. Refused unless signed with our app secret. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!signatureOk(raw, req.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) {
    console.warn(process.env.WHATSAPP_APP_SECRET
      ? "[whatsapp webhook] refused: bad signature. Check WHATSAPP_APP_SECRET is this Meta app's App secret, then redeploy."
      : "[whatsapp webhook] refused: WHATSAPP_APP_SECRET is not set in Vercel.");
    return new Response("Bad signature", { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }
  const ourId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const { messages, statuses } = parsePayload(body as Parameters<typeof parsePayload>[0], ourId);
  const all = parsePayload(body as Parameters<typeof parsePayload>[0]);
  const skipped = all.messages.length + all.statuses.length - messages.length - statuses.length;
  console.info(`[whatsapp webhook] ok: ${messages.length} repl${messages.length === 1 ? "y" : "ies"}, ${statuses.length} status update(s)` +
    (skipped ? `; ${skipped} skipped (for another phone number id, ours is ${ourId ?? "not set"})` : ""));
  try {
    await saveStatuses(statuses);
    await saveMessages(messages);
  } catch (e) {
    console.error("whatsapp webhook", e);
    return new Response("Error", { status: 500 }); // Meta retries later
  }
  return NextResponse.json({ ok: true });
}
