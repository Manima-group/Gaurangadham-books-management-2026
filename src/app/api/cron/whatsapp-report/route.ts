import { NextResponse, type NextRequest } from "next/server";
import { runScheduled, sendDailyReports } from "@/lib/whatsapp-report";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily WhatsApp sales report trigger. Needs "Authorization: Bearer <CRON_SECRET>".
 * - Plain call (cron-job.org every 15 min; Vercel Cron daily ~9:30-10:30 AM IST): sends once a day,
 *   at or after the time set in the app. Extra calls do nothing.
 * - ?dry=1&date=YYYY-MM-DD: returns that day's messages without sending (for checking).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  if (q.get("dry") === "1") {
    const date = q.get("date") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date=YYYY-MM-DD needed" }, { status: 400 });
    return NextResponse.json({ date, results: await sendDailyReports(date, { dryRun: true }) });
  }
  return NextResponse.json(await runScheduled());
}
