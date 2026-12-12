import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getUser } from "@/lib/session";
import { currentBooksWorkbook } from "@/lib/book-import";
import { todayIST } from "@/lib/format";

/** "Download books for editing": every book as the import Excel, Book Codes filled in and locked (Chakra Sevak only). */
export async function GET() {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  if (u.role !== "admin") return NextResponse.json({ error: "Only a Chakra Sevak can import books." }, { status: 403 });
  const books = await db.select({ sku: schema.book.sku, title: schema.book.title, language: schema.book.language, pricePaise: schema.book.pricePaise, size: schema.book.size, coverUrl: schema.book.coverUrl, nameTe: schema.book.nameTe, nameHi: schema.book.nameHi }).from(schema.book);
  const body = await currentBooksWorkbook(books);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="books-${todayIST()}.xlsx"`,
      "Content-Length": String(body.length),
      "Cache-Control": "no-store",
    },
  });
}
