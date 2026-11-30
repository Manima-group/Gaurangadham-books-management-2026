import "server-only";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { H, holderStock } from "./stock";

/** Central stock with titles (books that have copies). */
export async function centralBooks() {
  const stock = await holderStock(H.central);
  const ids = [...stock].filter(([, q]) => q > 0).map(([b]) => b);
  const books = ids.length ? await db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language }).from(schema.book).where(inArray(schema.book.id, ids)).orderBy(asc(schema.book.title)) : [];
  return books.map((b) => ({ id: b.id, title: `${b.title} (${b.language})`, inCentral: stock.get(b.id) ?? 0 }));
}

/** Requests with lines and titles. `dhamId` limits to one Dham. */
export async function requests(dhamId?: number) {
  const r = await db.select({ r: schema.centralRequest, dham: schema.dham.name, by: schema.user.name }).from(schema.centralRequest)
    .innerJoin(schema.dham, eq(schema.dham.id, schema.centralRequest.dhamId)).innerJoin(schema.user, eq(schema.user.id, schema.centralRequest.requestedBy))
    .where(dhamId ? eq(schema.centralRequest.dhamId, dhamId) : undefined).orderBy(desc(schema.centralRequest.id)).limit(50);
  const ids = r.map((x) => x.r.id);
  const lines = ids.length ? ((await db.execute(sql`select l.request_id, l.book_id, b.title, l.qty_requested,
      coalesce((select sum(sl.qty_sent) from central_shipment_line sl join central_shipment s on s.id = sl.shipment_id where s.request_id = l.request_id and sl.book_id = l.book_id),0)::int as sent
      from central_request_line l join book b on b.id = l.book_id where l.request_id in ${ids}`)) as unknown as { request_id: number; book_id: number; title: string; qty_requested: number; sent: number }[]) : [];
  return r.map((x) => ({ ...x, lines: lines.filter((l) => Number(l.request_id) === x.r.id) }));
}

export async function shipments(dhamId?: number) {
  const s = await db.select({ s: schema.centralShipment, dham: schema.dham.name, by: schema.user.name }).from(schema.centralShipment)
    .innerJoin(schema.dham, eq(schema.dham.id, schema.centralShipment.dhamId)).innerJoin(schema.user, eq(schema.user.id, schema.centralShipment.sentBy))
    .where(dhamId ? eq(schema.centralShipment.dhamId, dhamId) : undefined).orderBy(desc(schema.centralShipment.id)).limit(50);
  const ids = s.map((x) => x.s.id);
  const lines = ids.length ? await db.select({ l: schema.centralShipmentLine, title: schema.book.title }).from(schema.centralShipmentLine)
    .innerJoin(schema.book, eq(schema.book.id, schema.centralShipmentLine.bookId)).where(inArray(schema.centralShipmentLine.shipmentId, ids)) : [];
  return s.map((x) => ({ ...x, lines: lines.filter((l) => l.l.shipmentId === x.s.id) }));
}

export const refC = (id: number) => `CS-${String(id).padStart(5, "0")}`;
export const refR = (id: number) => `CR-${String(id).padStart(5, "0")}`;
