import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getUser } from "@/lib/session";
import { sendsWorkbook } from "@/lib/temple-import";

/** The sample Excel file for "Import past sends" (Temple Store Sevak), with the app's books and Dhams. */
export async function GET() {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  if (!u.isTempleStore) return NextResponse.json({ error: "Only the Temple Store Sevak can import sends." }, { status: 403 });
  const [books, dhams] = await Promise.all([
    db.select({ id: schema.book.id, sku: schema.book.sku, title: schema.book.title, language: schema.book.language, pricePaise: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true)).orderBy(asc(schema.book.title), asc(schema.book.language)),
    db.select({ name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.isActive, true)).orderBy(asc(schema.dham.name)),
  ]);
  const body = await sendsWorkbook(books, dhams);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="temple-store-sends-sample.xlsx"`,
      "Content-Length": String(body.length),
      "Cache-Control": "no-store",
    },
  });
}
