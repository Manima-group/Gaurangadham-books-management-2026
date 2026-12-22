import Link from "next/link";
import type { AppUser } from "@/lib/session";
import { templeSettings, templeSold, totals, visits } from "@/lib/temple";
import { sendTotals, templeAccounts, templeSends } from "@/lib/temple-send";
import { fmtDate, inr, num, todayIST } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/ui";

/**
 * Home card for Temple sale ("At the temple"). Shows nothing unless Temple sale is on for this person / Dham.
 * Person: their open visit (overdue in red) or a start link, and books they sold at the temple.
 * Sector Sevak / Chakra Sevak / Temple Store Sevak: books sold at the temple in scope and visits not settled.
 */
export async function TempleCard({ user }: { user: AppUser }) {
  const store = user.role === "admin" && user.isTempleStore && user.templeOn;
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

/**
 * Temple Store Sevak's own home: who has Temple Store books now, what is overdue, today's sales and money,
 * and a big "Give books" button. Shown at the top of Home for a Temple Store Sevak (not for the Chakra Sevak).
 */
export async function TempleStoreHome({ user }: { user: AppUser }) {
  const today = todayIST();
  const [s, open, todays, way, acc] = await Promise.all([templeSettings(), visits({ status: "open" }), visits({ from: today, to: today }), templeSends({ status: "on_the_way" }), templeAccounts()]);
  const w = sendTotals(way);
  const bal = acc.total.balance;
  const t = totals(todays);
  const overdue = open.filter((v) => v.overdue).length;
  return (
    <section className="mb-4" data-testid="temple-store-home">
      <PageHeader title={`🛕 Temple Store · Hare Krishna, ${user.name.split(" ")[0]} 🙏`} crumbs={[{ label: "Home" }]}
        doHere={s.on ? "Send books to Dhams and settle with them. Give books to people selling at the temple, then take back what is left and the money." : "Send books from the Temple Store to Dhams, take their returns and settle accounts with them."} />
      {/* Temple Store → Dhams always works. The Temple sale switch only controls giving books to people selling at the temple. */}
      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {s.on && (
          <>
            <StatCard label="Books with people now" value={num(open.reduce((a, v) => a + v.taken, 0))} tone={open.length ? "amber" : "gray"} href="/temple#with-people" hint={`${open.length} ${open.length === 1 ? "person" : "people"}`} />
            <StatCard label={s.sameDay ? "Overdue (not settled)" : "From earlier days"} value={num(overdue)} tone={overdue ? "red" : "gray"} href="/temple?status=open" hint={overdue ? "Settle these first" : "All up to date"} />
            <StatCard label="Sold today" value={num(t.sold)} tone="green" href={`/temple?status=done&from=${today}&to=${today}`} hint="At the temple" />
            <StatCard label="Money today" value={inr(t.money)} tone="purple" href={`/temple?status=done&from=${today}&to=${today}`} hint="Settled with you" />
          </>
        )}
        <StatCard label="Balance from Dhams" value={inr(bal)} tone={bal > 0 ? "red" : "green"} href="/temple/accounts?show=owing" hint="Money due − paid" />
        <StatCard label="Sent, Dham to accept" value={num(w.way)} tone={w.wayCount ? "amber" : "gray"} href="/temple/dhams?status=on_the_way" hint={`${w.wayCount} ${w.wayCount === 1 ? "send" : "sends"}`} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/temple/dhams#send" className={s.on ? "btn-secondary" : "btn-primary"} data-testid="send-to-dham">🚚 Send to a Dham</Link>
        {s.on && <Link href="/temple#give" className="btn-primary" data-testid="give-books">🛕 Give books</Link>}
        {s.on && <Link href="/temple#with-people" className="btn-secondary">Take back &amp; settle</Link>}
        <Link href="/temple/accounts" className="btn-secondary" data-testid="store-accounts">💰 Dham accounts</Link>
        <Link href="/temple/tally" className="btn-secondary" data-testid="store-tally">⚖️ Tally with Dhams</Link>
        <Link href="/temple/import" className="btn-secondary" data-testid="store-import">📥 Import past sends</Link>
      </div>
      {!s.on && <p className="mt-2 text-xs text-ink-500" data-testid="temple-sale-off-note">Giving books to people who sell at the temple is turned off. The Chakra Sevak can turn it on. Sending to Dhams works either way.</p>}
      {user.templeStoreOnly && (
        <div className="mt-4 flex flex-wrap gap-2" data-testid="store-contacts">
          <Link href="/contacts/new" className="btn-secondary">➕ Collect a contact</Link>
          <Link href="/contacts/mine" className="btn-secondary">📇 My contacts</Link>
        </div>
      )}
    </section>
  );
}

/** Sector Sevak's Home: Temple Store sends waiting for them to accept. Nothing when none. */
export async function TempleSendCard({ user }: { user: AppUser }) {
  if (user.role !== "manager" || !user.dhamId) return null;
  const w = sendTotals(await templeSends({ dhamId: user.dhamId, status: "on_the_way" }));
  if (!w.wayCount) return null;
  return (
    <Link href="/temple/from-store" data-testid="temple-send-card" className="flex items-center gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200 transition hover:brightness-[0.98]">
      <span aria-hidden className="text-2xl">🛕</span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-display font-bold text-ink-900">Books from the Temple Store to accept</span>
        <span className="block text-ink-700"><b>{num(w.way)}</b> books in {w.wayCount} {w.wayCount === 1 ? "send" : "sends"}. Count them and accept to add them to your Dham.</span>
      </span>
      <span className="text-sm font-semibold text-brand-700">Open ›</span>
    </Link>
  );
}
