import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettings, sendText } from "@/lib/whatsapp-report";

/** True when Meta signed this exact body with our app secret (header "X-Hub-Signature-256: sha256=<hex>"). */
export function signatureOk(rawBody: string, header: string | null, secret: string | undefined) {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const want = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const got = Buffer.from(header.slice(7), "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export type Incoming = { id: string; from: string; name: string | null; kind: string; body: string | null; at: Date };
export type StatusUpdate = { id: string; status: "sent" | "delivered" | "read" | "failed"; error: string | null; at: Date };

type Payload = {
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: { id?: string; from?: string; timestamp?: string; type?: string; text?: { body?: string }; button?: { text?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } } }[];
        statuses?: { id?: string; status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] }[];
      };
    }[];
  }[];
};

const when = (ts?: string) => (ts && /^\d+$/.test(ts) ? new Date(Number(ts) * 1000) : new Date());

/** Pulls replies and delivery updates out of a Meta webhook body. Ignores other phone numbers on the same app. */
export function parsePayload(p: Payload, ourPhoneId?: string) {
  const messages: Incoming[] = [];
  const statuses: StatusUpdate[] = [];
  for (const e of p.entry ?? []) {
    for (const c of e.changes ?? []) {
      const v = c.value;
      if (c.field !== "messages" || !v) continue;
      if (ourPhoneId && v.metadata?.phone_number_id && v.metadata.phone_number_id !== ourPhoneId) continue;
      const names = new Map((v.contacts ?? []).map((k) => [k.wa_id ?? "", k.profile?.name ?? null]));
      for (const m of v.messages ?? []) {
        if (!m.id || !m.from) continue;
        const kind = m.type ?? "unknown";
        const body = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null;
        messages.push({ id: m.id, from: m.from.replace(/\D/g, ""), name: names.get(m.from) ?? null, kind, body: body ? body.slice(0, 2000) : null, at: when(m.timestamp) });
      }
      for (const s of v.statuses ?? []) {
        if (!s.id || !["sent", "delivered", "read", "failed"].includes(s.status ?? "")) continue;
        const err = s.errors?.[0];
        statuses.push({
          id: s.id,
          status: s.status as StatusUpdate["status"],
          error: err ? `Meta error ${err.code ?? ""}: ${err.error_data?.details || err.message || err.title || "failed"}`.slice(0, 300) : null,
          at: when(s.timestamp),
        });
      }
    }
  }
  return { messages, statuses };
}

const RANK = { sent: 1, delivered: 2, read: 3, failed: 4 } as const;
/** Updates can arrive out of order: never step back (read → delivered). Failed always wins. */
export function statusMoves(from: string | null, to: StatusUpdate["status"]) {
  if (!from) return true;
  return RANK[to] > (RANK[from as keyof typeof RANK] ?? 0);
}

/** Last 10 digits: matches app numbers saved as 10 digits. */
const last10 = (d: string) => d.replace(/\D/g, "").slice(-10);

export async function saveStatuses(list: StatusUpdate[]) {
  for (const s of list) {
    const [r] = await db.select({ id: schema.whatsappRecipient.id, lastStatus: schema.whatsappRecipient.lastStatus })
      .from(schema.whatsappRecipient).where(eq(schema.whatsappRecipient.lastMessageId, s.id));
    if (!r || !statusMoves(r.lastStatus, s.status)) continue;
    await db.update(schema.whatsappRecipient)
      .set({ lastStatus: s.status, lastStatusAt: s.at, ...(s.status === "failed" ? { lastResult: s.error ?? "Meta could not deliver it." } : {}) })
      .where(eq(schema.whatsappRecipient.id, r.id));
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Saves replies (each once) and sends the auto-reply: only if ON, number not muted, and not already in the last 24 h. */
export async function saveMessages(list: Incoming[]) {
  if (!list.length) return { saved: 0, autoReplied: 0 };
  const s = await getSettings();
  let saved = 0, autoReplied = 0;
  for (const m of list) {
    const [u] = await db.select({ id: schema.user.id }).from(schema.user)
      .where(sql`right(regexp_replace(coalesce(${schema.user.phone}, ''), '\\D', '', 'g'), 10) = ${last10(m.from)}`).limit(1);
    const ins = await db.insert(schema.whatsappInbox)
      .values({ waMessageId: m.id, fromPhone: m.from, userId: u?.id ?? null, profileName: m.name, kind: m.kind, body: m.body, receivedAt: m.at })
      .onConflictDoNothing().returning({ id: schema.whatsappInbox.id });
    if (!ins.length) continue; // Meta sent the same message again
    saved++;
    await db.insert(schema.whatsappContact).values({ phone: m.from }).onConflictDoNothing();
    if (!s.autoReplyOn) continue;
    // Claim the auto-reply in one statement, so two replies arriving together get one answer.
    const claimed = await db.update(schema.whatsappContact)
      .set({ lastAutoReplyAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.whatsappContact.phone, m.from), eq(schema.whatsappContact.isMuted, false),
        or(isNull(schema.whatsappContact.lastAutoReplyAt), lt(schema.whatsappContact.lastAutoReplyAt, new Date(Date.now() - DAY_MS)))))
      .returning({ phone: schema.whatsappContact.phone });
    if (!claimed.length) continue;
    const res = await sendText(m.from, s.autoReplyText);
    if (res.ok) autoReplied++;
  }
  return { saved, autoReplied };
}
