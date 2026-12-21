import { and, desc, eq, inArray, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";

/** Temple Store → Dham sends. Books join the Dham only when its Sector Sevak accepts. */
export const refTsd = (id: number) => `TSD-${String(id).padStart(5, "0")}`;

export const SEND_STATUS = {
  on_the_way: { label: "Waiting for the Dham to accept", tone: "amber" as const },
  received: { label: "Accepted by the Dham", tone: "green" as const },
  partly_received: { label: "Accepted with differences", tone: "red" as const },
  cancelled: { label: "Cancelled", tone: "gray" as const },
};

export type SendRow = Awaited<ReturnType<typeof templeSends>>[number];

/** Sends with their lines. dhamId null = every Dham. */
export async function templeSends(f: { dhamId?: number | null; status?: string; limit?: number } = {}) {
  const t = schema.templeSend;
  const c: SQL[] = [];
  if (f.dhamId != null) c.push(eq(t.dhamId, f.dhamId));
  if (f.status === "done") c.push(inArray(t.status, ["received", "partly_received"]));
  else if (f.status) c.push(eq(t.status, f.status as "on_the_way"));
  const rows = await db.select({ s: t, dham: schema.dham.name, by: schema.user.name }).from(t)
    .innerJoin(schema.dham, eq(schema.dham.id, t.dhamId))
    .leftJoin(schema.user, eq(schema.user.id, t.sentBy))
    .where(c.length ? and(...c) : undefined)
    .orderBy(desc(t.sendDate), desc(t.id))
    .limit(f.limit ?? 300);
  const ids = rows.map((r) => r.s.id);
  const lines = ids.length
    ? await db.select({ l: schema.templeSendLine, title: schema.book.title, language: schema.book.language })
        .from(schema.templeSendLine).innerJoin(schema.book, eq(schema.book.id, schema.templeSendLine.bookId))
        .where(inArray(schema.templeSendLine.sendId, ids)).orderBy(schema.book.title)
    : [];
  return rows.map(({ s, dham, by }) => {
    const ls = lines.filter((l) => l.l.sendId === s.id).map((l) => ({ ...l.l, title: l.title, language: l.language }));
    const sent = ls.reduce((a, l) => a + l.qtySent, 0);
    const received = ls.reduce((a, l) => a + l.qtyReceived, 0);
    return { ...s, dham, by, lines: ls, sent, received, value: ls.reduce((a, l) => a + l.qtySent * l.pricePaise, 0), acceptedValue: ls.reduce((a, l) => a + l.qtyReceived * l.pricePaise, 0) };
  });
}

export function sendTotals(ss: SendRow[]) {
  const live = ss.filter((s) => s.status !== "cancelled");
  const way = live.filter((s) => s.status === "on_the_way");
  const done = live.filter((s) => s.status !== "on_the_way");
  return {
    sends: live.length,
    wayCount: way.length,
    way: way.reduce((a, s) => a + s.sent, 0),
    accepted: done.reduce((a, s) => a + s.received, 0),
    value: done.reduce((a, s) => a + s.acceptedValue, 0),
    diffs: live.filter((s) => s.status === "partly_received").length,
  };
}
