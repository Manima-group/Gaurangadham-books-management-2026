import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { priceList } from "@/lib/price-list";

/** Book prices for the ₹ Book prices panel: any signed-in person. */
export async function GET() {
  const u = await getUser();
  if (!u) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  return NextResponse.json(await priceList(u), { headers: { "Cache-Control": "private, no-store" } });
}
