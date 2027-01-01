import { NextResponse, type NextRequest } from "next/server";
import { sendDueGreetings } from "@/lib/greeting";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every morning (about 7 AM IST): phone notification of a greeting that starts today. Needs "Authorization: Bearer <CRON_SECRET>". */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  return NextResponse.json({ sent: await sendDueGreetings() });
}
