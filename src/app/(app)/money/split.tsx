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

/** Sector Sevak: every rupee of book money split into hand back (official), Dham extra, own books and donations. */
export function DhamMoneySplit({ split, books, donations, dhamName }: { split: Split; books: ByBook; donations: number; dhamName: string }) {
  const t = split.total;
  const d = split.byDham[0];
  const hasOwn = t.ownBooks > 0;
  const hasTemple = t.toTemple > 0;
  const hasExtra = t.dhamExtra !== 0 || !!d?.ownPrices;
  const others = d?.ownOfOthers ?? [];
  return (
    <Card
      id="split"
      className="mb-4"
      title="Where the money goes"
      subtitle={<>{hasOwn && hasExtra ? `${dhamName} sells its own books and uses its own prices` : hasOwn ? `${dhamName} sells some of its own books` : `${dhamName} sells at its own prices`}<HelpTip>Hand back = official price × temple copies sold, whatever price your Dham set. Dham extra = Dham price − official price on temple copies. Own books = the full price of your Dham&apos;s own copies sold: not owed to the temple. Own copies are counted as sold first. Donations = money collected above the price (from daily reports).</HelpTip></>}
    >
      <div className={`grid grid-cols-2 gap-3 ${hasOwn && hasTemple ? "lg:grid-cols-6" : hasOwn || hasTemple ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        <Tile label={hasExtra ? "Books sold (Dham prices)" : "Books sold"} value={inr(t.sales)} sub="Value of copies sold, from daily reports" tone="border-stone-200 bg-white" testId="split-sales" />
        <Tile label="🏛️ Hand back to Central Store" value={inr(t.handBack)} sub={hasOwn ? "Official price × temple copies sold" : "Official price × copies sold"} tone="border-brand-300 bg-brand-50 text-brand-800" testId="split-handback" />
        {hasTemple && <Tile label="🛕 To Temple Store" value={inr(t.toTemple)} sub={`${num(d?.templeCopies ?? 0)} copies from Temple Store sends · give to the Temple Store Sevak`} tone="border-orange-200 bg-orange-50 text-orange-900" testId="split-temple" />}
        {hasOwn && <Tile label="🏠 Own books money (keep)" value={inr(t.ownBooks)} sub={`${num(d?.ownCopies ?? 0)} own copies sold · not owed to the temple`} tone="border-teal-200 bg-teal-50 text-teal-900" testId="split-own" />}
        <Tile label="➕ Dham extra" value={inr(t.dhamExtra)} sub="Kept by the Sector Sevak" tone="border-amber-200 bg-amber-50 text-amber-900" testId="split-dham-extra" />
        <Tile label="🙏 Donations / other extra" value={inr(donations)} sub="Collected above the Dham price (separate)" tone="border-emerald-200 bg-emerald-50 text-emerald-900" />
      </div>
      <p className="mt-3 rounded-xl border border-dashed border-stone-300 px-3 py-2 text-center text-[13px] text-ink-600" data-testid="split-equation">
        Books sold {inr(t.sales)} = <b className="text-brand-700">{inr(t.handBack)} hand back to Central Store</b>{hasTemple && <> + <b className="text-orange-800">{inr(t.toTemple)} to Temple Store</b></>}{hasOwn && <> + <b className="text-teal-800">{inr(t.ownBooks)} own books</b></>} + <b className="text-amber-800">{inr(t.dhamExtra)} Dham extra</b>
      </p>
      {others.length > 0 && (
        <p className="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-[13px] text-teal-900 ring-1 ring-teal-200" data-testid="split-own-others">
          Own books money includes copies that belong to other Dhams: {others.map((o, i) => <span key={o.dhamId}>{i ? ", " : ""}<b>{inr(o.amount)}</b> of {o.dham}&apos;s own books</span>)}. Hand this to {others.length === 1 ? others[0].dham : "those Dhams"}.
        </p>
      )}
      {books.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-sm font-semibold text-ink-700">What each book owes back</p>
          <ul className="space-y-2 lg:hidden">
            {books.slice(0, 8).map((b) => (
              <li key={b.id} className="rounded-xl border border-stone-200 p-3">
                <p className="font-semibold leading-snug">{b.title} <span className="text-xs font-medium text-ink-500">({b.language})</span></p>
                <p className="text-xs text-ink-500">{num(b.sold)} sold{b.ownSold ? ` · ${num(b.ownSold)} own` : ""}{b.templeSold ? ` · ${num(b.templeSold)} from Temple Store (${inr(b.toTemple)})` : ""}</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-brand-50 px-2 py-1.5"><p className="text-[11px] text-ink-500">Hand back</p><b className="tabular-nums text-brand-700">{inr(b.handBack)}</b></div>
                  {hasOwn
                    ? <div className="rounded-lg bg-teal-50 px-2 py-1.5"><p className="text-[11px] text-ink-500">Own books (keep)</p><b className="tabular-nums text-teal-800">{b.ownBooks ? inr(b.ownBooks) : "—"}</b></div>
                    : <div className="rounded-lg bg-amber-50 px-2 py-1.5"><p className="text-[11px] text-ink-500">Dham extra</p><b className="tabular-nums text-amber-800">{b.dhamExtra ? inr(b.dhamExtra) : "—"}</b></div>}
                </div>
                {hasOwn && b.dhamExtra !== 0 && <p className="mt-1 text-xs text-amber-800">Dham extra {inr(b.dhamExtra)}</p>}
              </li>
            ))}
          </ul>
          <div className="hidden lg:block">
            <PagedTable tableClass="data-table" pageSize={10} label="books" testId="split-by-book"
              head={<tr><th>Book</th><th className="text-right">Sold</th><th className="text-right">Book money</th><th className="text-right">Hand back</th>{hasTemple && <th className="text-right">To Temple Store</th>}{hasOwn && <th className="text-right">Own books (keep)</th>}<th className="text-right">Dham extra</th></tr>}>
              {books.map((b) => (
                <tr key={b.id}>
                  <td className="font-medium">{b.title} <span className="text-ink-500">({b.language})</span></td>
                  <td className="text-right tabular-nums">{num(b.sold)}{b.ownSold ? <span className="block text-xs text-teal-700">{num(b.ownSold)} own</span> : null}</td>
                  <td className="text-right tabular-nums">{inr(b.sales)}</td>
                  <td className="text-right font-semibold tabular-nums text-brand-700">{inr(b.handBack)}</td>
                  {hasTemple && <td className="text-right tabular-nums text-orange-800">{b.toTemple ? inr(b.toTemple) : "—"}</td>}
                  {hasOwn && <td className="text-right tabular-nums text-teal-800">{b.ownBooks ? inr(b.ownBooks) : "—"}</td>}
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
  const hasOwn = t.ownBooks > 0;
  const hasTemple = t.toTemple > 0;
  return (
    <Card
      id="split"
      className="mb-4"
      title={hasOwn ? "Official amount owed, own books and Dham extra" : "Official amount owed and Dham extra"}
      subtitle={<>A Dham’s own prices{hasOwn ? " and own books" : ""} never change what it owes<HelpTip>Owed = official price × temple copies sold. Own books = money from a Dham&apos;s own copies (e.g. last year&apos;s stock): not owed to the temple. Dham extra = what a Dham collected above the official price because it uses its own prices. The Sector Sevak keeps it until it is moved to the Chakra Sevak or the temple fund.</HelpTip></>}
    >
      <div className={`mb-4 grid grid-cols-2 gap-3 ${hasOwn ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Tile label="Owed at official prices" value={inr(t.handBack)} sub={hasOwn ? "Official price × temple copies sold" : "Official price × copies sold"} tone="border-brand-300 bg-brand-50 text-brand-800" testId="all-owed" />
        {hasTemple && <Tile label="🛕 To Temple Store" value={inr(t.toTemple)} sub="Copies from Temple Store sends · paid to the Temple Store Sevak" tone="border-orange-200 bg-orange-50 text-orange-900" testId="all-temple" />}
        {hasOwn && <Tile label="🏠 Own books money (not owed)" value={inr(t.ownBooks)} sub="Kept by each Dham" tone="border-teal-200 bg-teal-50 text-teal-900" testId="all-own" />}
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
              {hasTemple && <div><p className="text-[11px] text-ink-500">To Temple Store</p><b className="tabular-nums text-orange-800">{d.toTemple ? inr(d.toTemple) : "—"}</b></div>}
              {hasOwn && <div><p className="text-[11px] text-ink-500">Own books (not owed)</p><b className="tabular-nums text-teal-800">{d.ownBooks ? inr(d.ownBooks) : "—"}</b></div>}
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden lg:block">
        <table className="data-table" data-testid="split-by-dham">
          <thead><tr><th>Dham</th><th>Prices used</th><th className="text-right">Book money</th><th className="text-right">Owed (official)</th>{hasTemple && <th className="text-right">To Temple Store</th>}{hasOwn && <th className="text-right">Own books (not owed)</th>}<th className="text-right">Dham extra</th></tr></thead>
          <tbody>
            {split.byDham.map((d) => (
              <tr key={d.dhamId}>
                <td className="font-medium"><Link href={`/money?dham=${d.dhamId}`} className="hover:underline">{d.dham}</Link></td>
                <td><Badge tone={d.ownPrices ? "amber" : "gray"}>{d.ownPrices ? "Dham has its own prices" : "Official prices"}</Badge></td>
                <td className="text-right tabular-nums">{inr(d.sales)}</td>
                <td className="text-right font-semibold tabular-nums text-brand-700">{inr(d.handBack)}</td>
                {hasTemple && <td className="text-right tabular-nums text-orange-800">{d.toTemple ? inr(d.toTemple) : "—"}</td>}
                {hasOwn && <td className="text-right tabular-nums text-teal-800">{d.ownBooks ? inr(d.ownBooks) : "—"}</td>}
                <td className="text-right tabular-nums text-amber-800">{d.dhamExtra ? inr(d.dhamExtra) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
