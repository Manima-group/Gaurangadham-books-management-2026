import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/session";
import { toPdf, toXlsx, type ReportSpec } from "@/lib/export/render";
import { closingExport, distributionExport, moneyExport, reportsExport, stockExport } from "@/lib/export/builders";
import { transfersExport } from "@/lib/transfer-report";
import { contactsExport } from "@/lib/outreach";
import { feedbackExport } from "@/lib/feedback-report";
import { popupExport } from "@/lib/feedback-popup";
import { returnsExport } from "@/lib/returns-overview";
import { logActivity } from "@/lib/activity";
import { booksByDateFile } from "@/lib/export/books-by-date";
import { receivedExport } from "@/lib/books-received";
import { myBooksExport, mySalesExport } from "@/lib/export/mine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUILDERS = {
  reports: reportsExport,
  distribution: distributionExport,
  closing: closingExport,
  money: moneyExport,
  stock: (u: Parameters<typeof stockExport>[0]) => stockExport(u),
  transfers: transfersExport,
  contacts: contactsExport,
  feedback: (u: Parameters<typeof feedbackExport>[0]) => feedbackExport(u),
  "feedback-popup": popupExport,
  returns: returnsExport,
  "books-received": receivedExport,
  // A devotee's own sales and books (help chat downloads): always the signed-in person's own records.
  "my-sales": (u: Parameters<typeof mySalesExport>[0]) => mySalesExport(u),
  "my-books": (u: Parameters<typeof myBooksExport>[0]) => myBooksExport(u),
} as const;

const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
/** Plain ASCII file name (no quotes or path characters), so every browser saves it with the right extension. */
const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "report";

export async function GET(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const u = await getUser();
  if (!u) return err("Please log in again.", 401);
  const { kind } = await params;
  const byDate = kind === "books-by-date"; // a grid with its own layout, not a list report
  const build = BUILDERS[kind as keyof typeof BUILDERS];
  if (!build && !byDate) return err("Unknown report.", 404);
  // Contact Collection Sevaks never download anything; outreach contacts are for Chakra / Sector Sevaks only.
  // Central Store Sevaks may be devotees by role; they can download the End of Drive returns list only.
  const own = kind === "my-sales" || kind === "my-books";
  if (own && !(u.role === "devotee" && u.canDistribute)) return err("This download is for devotees who distribute books.", 403);
  if (!own && (u.role === "devotee" || u.role === "contact") && !(kind === "returns" && u.isCentral)) return err("Reports are available to Sector Sevaks and Chakra Sevaks.", 403);
  const q = Object.fromEntries(req.nextUrl.searchParams.entries());
  const format = q.format === "pdf" ? "pdf" : "xlsx";
  try {
    let spec: Pick<ReportSpec, "title" | "filename">, body: Buffer;
    if (byDate) ({ body, ...spec } = await booksByDateFile(u, q, format));
    else {
      const full: ReportSpec = await build(u, q);
      spec = full;
      body = format === "pdf" ? await toPdf(full) : await toXlsx(full);
    }
    if (format === "pdf" && body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("PDF output is not a PDF");
    await logActivity(u.id, `${u.name} downloaded "${spec.title}" (${format === "pdf" ? "PDF" : "Excel"})`, { dhamId: u.dhamId });
    const name = `${safeName(spec.filename)}.${format}`;
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Content-Length": String(body.length),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    console.error(`[export] ${kind}.${format} failed:`, e);
    return err(`The ${format === "pdf" ? "PDF" : "Excel file"} could not be made. Please try again; if it keeps failing, tell the app administrator.`, 500);
  }
}
