import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { H, type Exec } from "./stock";
import { lotBalances } from "./lots";
import { availableFor } from "./transfers";

export const TR = (id: number) => `transit:r${id}`;
export const refRet = (id: number) => `RT-${String(id).padStart(5, "0")}`;

export type ShelfRow = { bookId: number; title: string; language: string; free: number; central: number; temple: number };

/**
 * What a Dham can return at the end of a drive, per book, split by source (FIFO lots).
 * central = External + Unknown/legacy copies (they go back to Central); temple = Temple Store copies.
 * free = copies on the shelf not reserved for a transfer or stall. If reservations cut into a source, Central is trimmed first.
 */
export async function shelfForReturn(dhamId: number, exec: Exec = db): Promise<ShelfRow[]> {
  const holder = H.dham(dhamId);
  const free = await availableFor(holder, exec);
  const books = (await exec.execute(sql`select id, title, language from book order by title, language`)) as unknown as { id: number; title: string; language: string }[];
  const lots = await lotBalances(exec, holder, books.map((b) => Number(b.id)));
  const out: ShelfRow[] = [];
  for (const b of books) {
    const id = Number(b.id);
    const ls = lots.get(id) ?? [];
    let central = ls.filter((l) => l.source !== "temple_store").reduce((a, l) => a + Math.max(l.qty, 0), 0);
    let temple = ls.filter((l) => l.source === "temple_store").reduce((a, l) => a + Math.max(l.qty, 0), 0);
    const f = Math.max(free.get(id) ?? 0, 0);
    let over = central + temple - f;
    if (over > 0) { const c = Math.min(central, over); central -= c; over -= c; temple -= Math.min(temple, over); }
    if (central + temple > 0 || f > 0) out.push({ bookId: id, title: b.title, language: b.language, free: f, central, temple });
  }
  return out;
}

/** Copies still with the Dham's devotees (should be taken back before the end-of-drive return). */
export async function withDevotees(dhamId: number, exec: Exec = db) {
  const r = (await exec.execute(sql`
    select coalesce(sum(case when m.to_holder like 'devotee:%' then m.qty else -m.qty end), 0)::int qty
    from stock_movement m
    where (m.to_holder like 'devotee:%' or m.from_holder like 'devotee:%')
      and substring(case when m.to_holder like 'devotee:%' then m.to_holder else m.from_holder end from 9) in (select id from "user" where dham_id = ${dhamId})`)) as unknown as { qty: number }[];
  return Number(r[0]?.qty ?? 0);
}
