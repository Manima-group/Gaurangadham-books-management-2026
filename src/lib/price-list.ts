import "server-only";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppUser } from "./session";
import { groupBooks, type PriceList } from "./price-list-shared";

/** Every active book with its official price, grouped by title, for the Book prices panel. */
export async function priceList(_u: AppUser): Promise<PriceList> {
  const b = schema.book;
  const [books, [last]] = await Promise.all([
    db.select({ id: b.id, sku: b.sku, title: b.title, language: b.language, pricePaise: b.pricePaise, size: b.size, coverUrl: b.coverUrl, nameTe: b.nameTe, nameHi: b.nameHi })
      .from(b).where(eq(b.isActive, true)),
    db.select({ at: schema.bookPriceHistory.changedAt }).from(schema.bookPriceHistory).orderBy(desc(schema.bookPriceHistory.changedAt)).limit(1),
  ]);
  return { groups: groupBooks(books), dham: null, updatedAt: last?.at ? new Date(last.at).toISOString() : null };
}
