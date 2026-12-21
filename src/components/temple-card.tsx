import Link from "next/link";
import type { AppUser } from "@/lib/session";
import { templeSettings, templeSold, totals, visits } from "@/lib/temple";
import { fmtDate, inr, num } from "@/lib/format";

/**
 * Home card for Temple sale ("At the temple"). Shows nothing unless Temple sale is on for this person / Dham.
 * Person: their open visit (overdue in red) or a start link, and books they sold at the temple.
 * Sector Sevak / Chakra Sevak / Temple Store Sevak: books sold at the temple in scope and visits not settled.
 */
export async function TempleCard({ user }: { user: AppUser }) {
  const store = user.isTempleStore && user.templeOn;
  const dham = user.role === "manager" && user.templeDham;
  if (!user.templeSale && !store && !dham) return null;
  const scope = store ? {} : dham ? { dhamId: user.dhamId } : { devoteeId: user.id };
  const [s, vs, sold] = await Promise.all([templeSettings(), visits({ ...scope, status: "unsettled" }), templeSold(scope)]);
  const t = totals(vs);
  const mine = user.templeSale ? vs.find((v) => v.devoteeId === user.id && v.status === "open") : undefined;
  const late = mine?.overdue;
  return (
    <Link href="/temple" data-testid="temple-card"
      className={`flex items-center gap-3 rounded-2xl p-4 ring-1 transition hover:brightness-[0.98] ${late ? "bg-red-50 ring-red-200" : mine || t.toConfirm || t.overdue ? "bg-amber-50 ring-amber-200" : "bg-white shadow-card ring-stone-200/70"}`}>
      <span aria-hidden className="text-2xl">🛕</span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-display font-bold text-ink-900">
          {mine ? (late ? `Temple sale overdue — settle it now` : `Temple sale open: ${num(mine.taken)} books taken`) : "Temple sale"}
        </span>
        <span className="block text-ink-700">
          At the temple: <b>{num(sold.qty)}</b> books sold ({inr(sold.amount)})
          {!user.templeSale || store || dham ? (t.open + t.toConfirm ? ` · ${num(t.open + t.toConfirm)} not settled yet${t.overdue ? ` (${t.overdue} overdue)` : ""}` : "") : ""}
          {mine && !late && s.sameDay ? ` · settle by tonight (${fmtDate(mine.visitDate)})` : ""}
        </span>
      </span>
      <span className="text-sm font-semibold text-brand-700">Open ›</span>
    </Link>
  );
}
