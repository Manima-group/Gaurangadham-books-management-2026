import Link from "next/link";
import { requireCentral } from "@/lib/session";
import { centralSummary } from "@/lib/central-summary";
import { inr, num } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { SearchPaged } from "@/components/search";

/** Left in Central: copies in hand now, book by book, and how each number adds up. */
export default async function CentralStockPage() {
  await requireCentral();
  const { list, total } = await centralSummary();
  const other = total.other !== 0;
  const sign = (n: number) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : "0");
  return (
    <>
      <PageHeader title="Left in Central" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Central Store", href: "/central" }, { label: "Left in Central" }]}
        doHere="Copies the Central Store has in hand now, book by book. Tap a book for its full story." />
      <Card title={`${num(total.left)} copies in hand · worth ${inr(total.leftValue)}`} subtitle="Received − Sent to Dhams + Returned = Left in Central (value at today's book prices)">
        {list.length === 0 ? <EmptyState icon="📦" title="The Central Store has no books yet." /> : (
          <>
            <div className="md:hidden">
            <SearchPaged as="ul" className="divide-y divide-stone-100" keys={list.map((b) => `${b.title} ${b.language}`)} placeholder="Search a book" what="book" label="books" pageSize={25}>
              {list.map((b) => (
                <li key={b.id}>
                  <Link href={`/central/book/${b.id}`} className="block py-3">
                    <div className="flex items-start justify-between gap-3"><p className="font-semibold leading-snug">{b.title} ({b.language})</p><p className="font-display text-xl font-extrabold tabular-nums text-emerald-700">{num(b.left)} ›</p></div>
                    <p className="text-xs text-ink-500">Received {num(b.received)} · sent {num(b.sent)}{b.returned ? ` · returned ${num(b.returned)}` : ""}{b.other ? ` · other ${sign(b.other)}` : ""} · {inr(b.pricePaise)} each = {inr(b.left * b.pricePaise)}</p>
                  </Link>
                </li>
              ))}
            </SearchPaged>
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="data-table w-full" data-testid="central-stock-table">
                <thead><tr><th>Book</th><th className="text-right">Price</th><th className="text-right">Received</th><th className="text-right">Sent to Dhams</th><th className="text-right">Returned</th>{other && <th className="text-right">Other</th>}<th className="text-right">Left in Central</th><th className="text-right">Value</th></tr></thead>
                <tbody>
                  {list.map((b) => (
                    <tr key={b.id}>
                      <td><Link href={`/central/book/${b.id}`} className="font-medium hover:underline">{b.title} ({b.language})</Link></td>
                      <td className="text-right tabular-nums">{inr(b.pricePaise)}</td>
                      <td className="text-right tabular-nums">{num(b.received)}</td>
                      <td className="text-right tabular-nums">−{num(b.sent)}</td>
                      <td className="text-right tabular-nums">+{num(b.returned)}</td>
                      {other && <td className="text-right tabular-nums">{sign(b.other)}</td>}
                      <td className="text-right font-display text-lg font-extrabold tabular-nums text-emerald-700">{num(b.left)}</td>
                      <td className="text-right tabular-nums">{inr(b.left * b.pricePaise)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="font-bold"><td>Total</td><td /><td className="text-right">{num(total.received)}</td><td className="text-right">−{num(total.sent)}</td><td className="text-right">+{num(total.returned)}</td>{other && <td className="text-right">{sign(total.other)}</td>}<td className="text-right text-emerald-700" data-testid="central-left-total">{num(total.left)}</td><td className="text-right">{inr(total.leftValue)}</td></tr></tfoot>
              </table>
            </div>
            <p className="mt-2 border-t border-stone-200 pt-2 text-right font-bold md:hidden">Total left {num(total.left)} · {inr(total.leftValue)}</p>
          </>
        )}
      </Card>
    </>
  );
}
