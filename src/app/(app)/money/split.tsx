import Link from "next/link";
import { inr, num } from "@/lib/format";
import { Badge, Card, HelpTip } from "@/components/ui";
import { PagedTable } from "@/components/paged";
import type { moneySplit, moneySplitByBook } from "@/lib/dham-prices";

type Split = Awaited<ReturnType<typeof moneySplit>>;
type ByBook = Awaited<ReturnType<typeof moneySplitByBook>>;

function Tile({ label, value, sub, tone, testId }: { label: string; value: string; sub: string; tone: string; testId?: string }) {
  return (
    <div className={`rounded-2xl border p-3 ${tone}`} data-testid={testId}>
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="font-display text-xl font-extrabold tabular-nums sm:text-2xl">{value}</p>
      <p className="text-[11px] leading-snug text-ink-500">{sub}</p>
    </div>
  );
}

/** Sector Sevak: every rupee of book money split into hand back (official), Dham extra and donations. */
export function DhamMoneySplit({ split, books, donations, dhamName }: { split: Split; books: ByBook; donations: number; dhamName: string }) {
  const t = split.total;
  return (
    <Card
      id="split"
      className="mb-4"
      title="Where the money goes"
      subtitle={<>{dhamName} sells at its own prices<HelpTip>Hand back = official price × copies sold, whatever price your Dham set. Dham extra = Dham price − official price. Donations = money collected above the price (from daily reports).</HelpTip></>}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Books sold (Dham prices)" value={inr(t.sales)} sub="Value of copies sold, from daily reports" tone="border-stone-200 bg-white" testId="split-sales" />
        <Tile label="🏛️ Hand back to Central Store" value={inr(t.handBack)} sub="Official price × copies sold" tone="border-brand-300 bg-brand-50 text-brand-800" testId="split-handback" />
        <Tile label="➕ Dham extra" value={inr(t.dhamExtra)} sub="Kept by the Sector Sevak" tone="border-amber-200 bg-amber-50 text-amber-900" testId="split-dham-extra" />
        <Tile label="🙏 Donations / other extra" value={inr(donations)} sub="Collected above the Dham price (separate)" tone="border-emerald-200 bg-emerald-50 text-emerald-900" />
      </div>
      <p className="mt-3 rounded-xl border border-dashed border-stone-300 px-3 py-2 text-center text-[13px] text-ink-600" data-testid="split-equation">
        Books sold {inr(t.sales)} = <b className="text-brand-700">{inr(t.handBack)} hand back to Central Store</b> + <b className="text-amber-800">{inr(t.dhamExtra)} Dham extra</b>
      </p>
      {books.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-sm font-semibold text-ink-700">What each book owes back</p>
          <ul className="space-y-2 lg:hidden">
            {books.slice(0, 8).map((b) => (
              <li key={b.id} className="rounded-xl border border-stone-200 p-3">
                <p className="font-semibold leading-snug">{b.title} <span className="text-xs font-medium text-ink-500">({b.language})</span></p>
                <p className="text-xs text-ink-500">{num(b.sold)} sold</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-brand-50 px-2 py-1.5"><p className="text-[11px] text-ink-500">Hand back</p><b className="tabular-nums text-brand-700">{inr(b.handBack)}</b></div>
                  <div className="rounded-lg bg-amber-50 px-2 py-1.5"><p className="text-[11px] text-ink-500">Dham extra</p><b className="tabular-nums text-amber-800">{b.dhamExtra ? inr(b.dhamExtra) : "—"}</b></div>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden lg:block">
            <PagedTable tableClass="data-table" pageSize={10} label="books" testId="split-by-book"
              head={<tr><th>Book</th><th className="text-right">Sold</th><th className="text-right">Book money</th><th className="text-right">Hand back</th><th className="text-right">Dham extra</th></tr>}>
              {books.map((b) => (
                <tr key={b.id}>
                  <td className="font-medium">{b.title} <span className="text-ink-500">({b.language})</span></td>
                  <td className="text-right tabular-nums">{num(b.sold)}</td>
                  <td className="text-right tabular-nums">{inr(b.sales)}</td>
                  <td className="text-right font-semibold tabular-nums text-brand-700">{inr(b.handBack)}</td>
                  <td className="text-right tabular-nums text-amber-800">{b.dhamExtra ? inr(b.dhamExtra) : "—"}</td>
                </tr>
              ))}
            </PagedTable>
          </div>
          {books.length > 8 && <p className="mt-2 text-xs text-ink-500 lg:hidden">Top 8 books shown. Open on a computer for the full list.</p>}
        </div>
      )}
    </Card>
  );
}

/** Chakra Sevak: what each Dham owes at official prices, and how much Dham extra each Dham holds. */
export function AllDhamsSplit({ split }: { split: Split }) {
  const t = split.total;
  return (
    <Card
      id="split"
      className="mb-4"
      title="Official amount owed and Dham extra"
      subtitle={<>A Dham’s own prices never change what it owes<HelpTip>Owed = official price × copies sold. Dham extra = what a Dham collected above the official price because it uses its own prices. The Sector Sevak keeps it until it is moved to the Chakra Sevak or the temple fund.</HelpTip></>}
    >
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Owed at official prices" value={inr(t.handBack)} sub="Official price × copies sold" tone="border-brand-300 bg-brand-50 text-brand-800" testId="all-owed" />
        <Tile label="➕ Dham extra (all Dhams)" value={inr(t.dhamExtra)} sub="Kept by Sector Sevaks" tone="border-amber-200 bg-amber-50 text-amber-900" testId="all-dham-extra" />
        <Tile label="Book money collected" value={inr(t.sales)} sub="At the prices each Dham used" tone="border-stone-200 bg-white" />
      </div>
      <ul className="space-y-2 lg:hidden">
        {split.byDham.map((d) => (
          <li key={d.dhamId} className="rounded-xl border border-stone-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <Link href={`/money?dham=${d.dhamId}`} className="font-semibold hover:underline">{d.dham}</Link>
              <Badge tone={d.ownPrices ? "amber" : "gray"}>{d.ownPrices ? "Dham has its own prices" : "Official prices"}</Badge>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
              <div><p className="text-[11px] text-ink-500">Owed (official)</p><b className="tabular-nums text-brand-700">{inr(d.handBack)}</b></div>
              <div className="text-right"><p className="text-[11px] text-ink-500">Dham extra</p><b className="tabular-nums text-amber-800">{d.dhamExtra ? inr(d.dhamExtra) : "—"}</b></div>
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden lg:block">
        <table className="data-table" data-testid="split-by-dham">
          <thead><tr><th>Dham</th><th>Prices used</th><th className="text-right">Book money</th><th className="text-right">Owed (official)</th><th className="text-right">Dham extra</th></tr></thead>
          <tbody>
            {split.byDham.map((d) => (
              <tr key={d.dhamId}>
                <td className="font-medium"><Link href={`/money?dham=${d.dhamId}`} className="hover:underline">{d.dham}</Link></td>
                <td><Badge tone={d.ownPrices ? "amber" : "gray"}>{d.ownPrices ? "Dham has its own prices" : "Official prices"}</Badge></td>
                <td className="text-right tabular-nums">{inr(d.sales)}</td>
                <td className="text-right font-semibold tabular-nums text-brand-700">{inr(d.handBack)}</td>
                <td className="text-right tabular-nums text-amber-800">{d.dhamExtra ? inr(d.dhamExtra) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
