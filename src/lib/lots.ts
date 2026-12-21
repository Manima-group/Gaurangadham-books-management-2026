import "server-only";
import { sql } from "drizzle-orm";
import { schema } from "@/db";
import type { Exec } from "./stock";

/**
 * Stock source lots — External Central / Temple Store — carried on every ledger movement.
 *
 * Policy (deterministic FIFO, documented in docs/stock-source-lot-accounting.md):
 *  - A receipt creates a lot; its movement carries lot_id.
 *  - Any movement OUT of a real stock holder (central, dham:*, devotee:*, transit:*) is split across
 *    that holder's lots, oldest first. Stock from before lots existed (lot_id null = "Unknown / legacy")
 *    counts as the oldest. Totals per holder/book never change — only the lot labels are added.
 *  - Corrections copy the lot of the movement they reverse.
 *  - Exception: a Dham's own books (source dham_own) always go out first, before any temple copies
 *    (user rule 2026-12-13: old own stock is sold first; leftover temple copies go back at the end of a drive).
 * This is bookkeeping allocation of identical copies, not physical identification of a copy.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any;
export type MovementRow = typeof schema.stockMovement.$inferInsert;

export const SOURCE_LABEL = { external_central: "External", temple_store: "Temple Store", unknown: "Unknown / legacy", dham_own: "Dham's own" } as const;
export type Source = keyof typeof SOURCE_LABEL;
export const SOURCES = ["external_central", "temple_store"] as const;

// damaged:<dhamId> = damaged copies kept at a Dham (still counted in Balance, sent back at end of drive).
const LOT_HOLDER = /^(central|dham:\d+|devotee:.+|transit:[cr]?\d+|damaged:\d+)$/;

type LotBal = { lot: number | null; source: Source; qty: number };

/** Balance per lot (null = legacy) of one holder for some books, oldest lot first. */
export async function lotBalances(exec: Exec, holder: string, bookIds: number[]) {
  if (!bookIds.length) return new Map<number, LotBal[]>();
  const r = (await exec.execute(sql`
    select m.book_id, m.lot_id, coalesce(l.source, 'unknown') as source, sum(case when m.to_holder = ${holder} then m.qty else -m.qty end)::int as qty
    from stock_movement m left join stock_lot l on l.id = m.lot_id
    where (m.to_holder = ${holder} or m.from_holder = ${holder})
      and m.book_id in (${sql.join(bookIds.map((b) => sql`${b}`), sql`, `)})
    group by m.book_id, m.lot_id, l.source
    having sum(case when m.to_holder = ${holder} then m.qty else -m.qty end) <> 0
    order by m.book_id, m.lot_id nulls first`)) as unknown as { book_id: number; lot_id: number | null; source: Source; qty: number }[];
  const out = new Map<number, LotBal[]>();
  for (const x of r) {
    const k = Number(x.book_id);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push({ lot: x.lot_id == null ? null : Number(x.lot_id), source: x.source, qty: Number(x.qty) });
  }
  return out;
}

/**
 * Insert ledger movements, splitting each one that leaves a real stock holder across its source lots (FIFO).
 * Rows that already carry lotId (receipts, corrections) are kept as they are.
 * Callers must already hold the stock locks (lockHolders) and have checked quantities.
 * Returns the inserted ids in order.
 */
export async function insertMovements(tx: Tx, rows: MovementRow[], opts: { sources?: Source[] } = {}): Promise<number[]> {
  if (!rows.length) return [];
  // Remaining lot balances, per holder|book, consumed as we go (several rows can take from the same place).
  const cache = new Map<string, LotBal[]>();
  const need = new Map<string, Set<number>>();
  for (const r of rows) {
    if (r.lotId !== undefined && r.lotId !== null) continue;
    if (!LOT_HOLDER.test(r.fromHolder)) continue;
    if (!need.has(r.fromHolder)) need.set(r.fromHolder, new Set());
    need.get(r.fromHolder)!.add(r.bookId);
  }
  for (const [holder, books] of need) {
    const bal = await lotBalances(tx, holder, [...books]);
    // opts.sources: take only copies of these sources (still oldest first), e.g. End of Drive returns.
    for (const b of books) {
      const ls = (bal.get(b) ?? []).filter((x) => x.qty > 0 && (!opts.sources || opts.sources.includes(x.source)));
      // Own books first (stable: oldest first within each group).
      cache.set(`${holder}|${b}`, [...ls.filter((x) => x.source === "dham_own"), ...ls.filter((x) => x.source !== "dham_own")]);
    }
  }
  const out: MovementRow[] = [];
  for (const r of rows) {
    const key = `${r.fromHolder}|${r.bookId}`;
    const lots = r.lotId == null && LOT_HOLDER.test(r.fromHolder) ? cache.get(key) : undefined;
    if (!lots) {
      out.push(r);
      continue;
    }
    let left = r.qty;
    for (const l of lots) {
      if (!left) break;
      if (l.qty <= 0) continue;
      const take = Math.min(l.qty, left);
      out.push({ ...r, qty: take, lotId: l.lot });
      l.qty -= take;
      left -= take;
    }
    // Should not happen after the caller's stock check; keep the movement whole rather than lose copies.
    if (left > 0) out.push({ ...r, qty: left, lotId: null });
  }
  const ids = (await tx.insert(schema.stockMovement).values(out).returning({ id: schema.stockMovement.id })) as { id: number }[];
  return ids.map((x) => x.id);
}

/** Create a lot for a receipt. */
export async function createLot(tx: Tx, v: { bookId: number; source: Source; qty: number; into: string; reference?: string | null; by: string; ownerDhamId?: number | null; templeSendId?: number | null }) {
  const [l] = await tx
    .insert(schema.stockLot)
    .values({ bookId: v.bookId, source: v.source, qtyReceived: v.qty, receivedInto: v.into, reference: v.reference ?? null, createdBy: v.by, ownerDhamId: v.source === "dham_own" ? (v.ownerDhamId ?? null) : null, templeSendId: v.source === "temple_store" ? (v.templeSendId ?? null) : null })
    .returning({ id: schema.stockLot.id });
  return l.id as number;
}

export const lotCode = (id: number | null) => (id == null ? "Legacy" : `LOT-${String(id).padStart(5, "0")}`);

/**
 * Copies of Dhams' own books not yet sold, per Dham where they are now (store, damaged shelf, devotees, or sent from it).
 * dhamId = one Dham; null = every Dham. Used for the "Temple · Own" line under stock totals.
 */
export async function ownStock(exec: Exec, dhamId: number | null) {
  const r = (await exec.execute(sql`
    select coalesce(sum(case when m.to_holder = h.holder then m.qty else -m.qty end), 0)::int qty
    from stock_movement m
    join stock_lot l on l.id = m.lot_id and l.source = 'dham_own'
    cross join lateral (select unnest(array[m.to_holder, m.from_holder]) holder) h
    where h.holder ~ '^(central|dham:|devotee:|transit:)'
      ${dhamId == null ? sql`` : sql`and (h.holder = ${"dham:" + dhamId} or h.holder in (select 'devotee:' || id from "user" where dham_id = ${dhamId}))`}`)) as unknown as { qty: number }[];
  return Number(r[0]?.qty ?? 0);
}
