import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AppUser } from "@/lib/session";
import { REPORT_STATUS } from "@/lib/terms";
import { devoteeBooks } from "@/lib/devotee";
import { todayIST } from "@/lib/format";
import type { ReportSpec } from "./render";

/** A devotee's own downloads (from the help chat). Always the signed-in person's own records: nothing in the request can change whose. */

export async function mySalesExport(u: AppUser): Promise<ReportSpec> {
  const rows = (await db.execute(sql`
    select to_char(r.report_date,'YYYY-MM-DD') as date, r.status, r.total_sold as sold,
      r.sales_paise as sales, r.collected_paise as collected,
      coalesce((select string_agg(v.name, ', ' order by v.sort) from daily_report_venue v where v.report_id = r.id), '') as places,
      coalesce(r.review_note, '') as note
    from daily_report r where r.devotee_id = ${u.id} and r.status <> 'draft'
    order by r.report_date desc`)) as unknown as Record<string, unknown>[];
  for (const r of rows) r.status = REPORT_STATUS[String(r.status)]?.label ?? r.status;
  return {
    title: "My Sales",
    filename: `my-sales-${todayIST()}`,
    meta: [["Devotee", u.name], ["Dham", u.dhamName ?? "—"]],
    sections: [
      {
        name: "My sales",
        columns: [
          { header: "Date", key: "date", kind: "date" },
          { header: "Places", key: "places", width: 30 },
          { header: "Books", key: "sold", kind: "int" },
          { header: "Sales", key: "sales", kind: "money" },
          { header: "Collected", key: "collected", kind: "money" },
          { header: "Status", key: "status" },
          { header: "Sector Sevak's note", key: "note", width: 30 },
        ],
        rows,
        totals: ["sold", "sales", "collected"],
      },
    ],
  };
}

export async function myBooksExport(u: AppUser): Promise<ReportSpec> {
  const books = await devoteeBooks(u.id);
  const rows = books.map((b) => ({
    book: `${b.title} (${b.language})`,
    given: b.given + b.transferIn,
    sold: b.sold + b.pendingSold,
    out: b.transferOut + b.returned,
    holding: b.holding,
  }));
  return {
    title: "My Books",
    filename: `my-books-${todayIST()}`,
    meta: [["Devotee", u.name], ["Dham", u.dhamName ?? "—"]],
    sections: [
      {
        name: "My books",
        note: "Sold includes reports still being reviewed.",
        columns: [
          { header: "Book", key: "book", width: 40 },
          { header: "Received", key: "given", kind: "int" },
          { header: "Sold", key: "sold", kind: "int" },
          { header: "Sent or returned", key: "out", kind: "int" },
          { header: "With me now", key: "holding", kind: "int" },
        ],
        rows,
        totals: ["given", "sold", "out", "holding"],
      },
    ],
  };
}
