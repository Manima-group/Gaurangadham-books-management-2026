import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AppUser } from "@/lib/session";
import type { ReportSpec } from "@/lib/export/render";
import { refRet } from "@/lib/returns";
import { todayIST } from "@/lib/format";

/** Tiles on the all-Dhams End of Drive view. Each one filters the list below. */
export const RETURN_VIEWS = {
  central: "Returned to Central",
  temple: "Given back to Temple",
  way: "On the way to Central",
  damaged: "Damaged sent back",
} as const;
export type ReturnView = keyof typeof RETURN_VIEWS;
export const isView = (v: unknown): v is ReturnView => typeof v === "string" && v in RETURN_VIEWS;

export type ReturnLine = {
  returnId: number; dhamId: number; dham: string; target: "central" | "temple"; status: string; sentAt: string; reference: string | null;
  title: string; language: string | null; sent: number; sentDamaged: number; received: number; damaged: number; short: number;
};

/** Every return line across all Dhams (Chakra Sevak / Central Store view). */
export async function returnLines(): Promise<ReturnLine[]> {
  return (await db.execute(sql`
    select r.id "returnId", r.dham_id "dhamId", d.name dham, r.target, r.status, to_char(r.sent_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') "sentAt", r.reference,
      b.title, b.language, l.qty_sent sent, l.qty_sent_damaged "sentDamaged", l.qty_received received, l.qty_damaged damaged, l.qty_short short
    from dham_return r join dham d on d.id = r.dham_id join dham_return_line l on l.return_id = r.id join book b on b.id = l.book_id
    order by r.id desc, b.title limit 2000`)) as unknown as ReturnLine[];
}

/** Copies a line counts for, in each tile (0 = not in that tile). */
export function inView(l: ReturnLine, v: ReturnView): number {
  if (v === "temple") return l.target === "temple" ? Number(l.sent) : 0;
  if (v === "way") return l.target === "central" && l.status === "on_the_way" ? Number(l.sent) : 0;
  if (v === "central") return l.target === "central" && l.status !== "on_the_way" ? Number(l.received) : 0;
  // Damaged copies sent back on purpose + copies Central found damaged on arrival.
  return Number(l.sentDamaged) + (l.target === "central" ? Number(l.damaged) : 0);
}

export function filterLines(lines: ReturnLine[], view?: ReturnView | null, dhamId?: number | null) {
  return lines.filter((l) => (!dhamId || l.dhamId === dhamId) && (!view || inView(l, view) > 0));
}

const dmgNote = (l: ReturnLine) => (Number(l.sentDamaged) ? ` · +${l.sentDamaged} damaged` : "");
export const statusText = (l: ReturnLine) => baseStatus(l) + dmgNote(l);
const baseStatus = (l: ReturnLine) =>
  l.target === "temple" && l.status === "recorded" ? "Given back"
  : l.status === "on_the_way" ? (l.target === "temple" ? "On the way to Temple Store" : "On the way")
  : l.status === "partly_received" ? [`${l.received} ok`, l.damaged ? `${l.damaged} damaged` : "", l.short ? `${l.short} short` : ""].filter(Boolean).join(" · ")
  : "Received";

export async function returnsExport(u: AppUser, q: Record<string, string>): Promise<ReportSpec> {
  if (!(u.role === "admin" || u.isCentral)) throw new Error("not allowed");
  const view = isView(q.view) ? q.view : null;
  const dhamId = Number(q.d) || null;
  const lines = filterLines(await returnLines(), view, dhamId);
  return {
    title: "End of Drive Returns",
    filename: `end-of-drive-returns-${todayIST()}`,
    meta: [["Showing", `${view ? RETURN_VIEWS[view] : "All returns"}${dhamId && lines[0] ? ` · ${lines[0].dham}` : ""}`]],
    sections: [{
      name: "Returns",
      columns: [
        { header: "Date", key: "sentAt", kind: "date" }, { header: "Ref", key: "ref" }, { header: "Dham", key: "dham", width: 18 },
        { header: "Book", key: "book", width: 34 }, { header: "Source", key: "source", width: 16 }, { header: "Goes to", key: "to" },
        { header: "Copies sent", key: "sent", kind: "int" }, { header: "Damaged sent", key: "sentDamaged", kind: "int" }, { header: "Received", key: "received", kind: "int" },
        { header: "Damaged on arrival", key: "damaged", kind: "int" }, { header: "Short", key: "short", kind: "int" }, { header: "Status", key: "status", width: 26 },
      ],
      rows: lines.map((l) => ({
        ...l, ref: refRet(l.returnId), book: `${l.title}${l.language ? ` (${l.language})` : ""}`,
        source: l.target === "central" ? "External" : "Temple Store", to: l.target === "central" ? "Central" : "Temple", status: statusText(l),
        received: l.target === "temple" && l.status === "recorded" ? l.sent : l.received,
      })),
    }],
  };
}
