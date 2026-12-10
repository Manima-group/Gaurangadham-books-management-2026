/** Role-change safety rule (pure, unit-tested). */

/** Roles that can hold books and hand over money themselves. */
export const HOLDS_BOOKS = ["devotee", "manager"] as const;
const holds = (r: string) => (HOLDS_BOOKS as readonly string[]).includes(r);

export type Holdings = { books: number; moneyPaise: number; openTransfers: number };

/**
 * A person who still has books, money to hand over or an open book transfer can't be moved to a role
 * that can't hold books (Chakra Sevak, Darshan Sevak, Contact Collection Sevak) — their books and money would be stuck.
 * Returns the reason to show, or null when the change is safe.
 */
export function roleChangeBlock(name: string, from: string, to: string, h: Holdings): { title: string; detail: string } | null {
  if (from === to || !holds(from) || holds(to)) return null;
  const parts: string[] = [];
  if (h.books > 0) parts.push(`${h.books} ${h.books === 1 ? "book" : "books"} in hand`);
  if (h.moneyPaise > 0) parts.push(`₹${(h.moneyPaise / 100).toLocaleString("en-IN")} not yet handed over`);
  if (h.openTransfers > 0) parts.push(`${h.openTransfers} open book ${h.openTransfers === 1 ? "transfer" : "transfers"}`);
  if (!parts.length) return null;
  return {
    title: `${name} still has ${parts.join(", ")}.`,
    detail: "First take back the books, confirm the money and finish the transfers. Then change the role.",
  };
}
