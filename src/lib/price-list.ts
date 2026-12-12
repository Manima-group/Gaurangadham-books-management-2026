import "server-only";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppUser } from "./session";
import { groupBooks, type PriceList } from "./price-list-shared";
import { dhamPrices, effectivePrice } from "./dham-prices";

/** Every active book with its official price, grouped by title, for the Book prices panel. */
export async function priceList(u: AppUser): Promise<PriceList> {
  const b = schema.book;
  // Only the person's own Dham sees its prices (the Chakra Sevak sees official prices only).
  const [books, [last], own] = await Promise.all([
    db.select({ id: b.id, sku: b.sku, title: b.title, language: b.language, pricePaise: b.pricePaise, size: b.size, coverUrl: b.coverUrl, nameTe: b.nameTe, nameHi: b.nameHi })
      .from(b).where(eq(b.isActive, true)),
    db.select({ at: schema.bookPriceHistory.changedAt }).from(schema.bookPriceHistory).orderBy(desc(schema.bookPriceHistory.changedAt)).limit(1),
    u.role !== "admin" ? dhamPrices(u.dhamId) : Promise.resolve(null),
  ]);
  const shown = new Map<number, number>();
  if (own?.allowed) for (const bk of books) { const p = effectivePrice(bk.pricePaise, own.map.get(bk.id)); if (p !== bk.pricePaise) shown.set(bk.id, p); }
  const dham = own?.allowed && shown.size && u.dhamId ? { id: u.dhamId, name: own.name ?? "Your Dham" } : null;
  return { groups: groupBooks(books, shown), dham, updatedAt: last?.at ? new Date(last.at).toISOString() : null };
}
