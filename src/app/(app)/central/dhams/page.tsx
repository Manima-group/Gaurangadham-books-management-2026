import Link from "next/link";
import { requireCentral } from "@/lib/session";
import { centralByDham, centralSummary } from "@/lib/central-summary";
import { inr, num } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";

/** Sent to Dhams / Returned to Central, Dham by Dham, with the books in each. */
export default async function CentralDhamsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await requireCentral();
  const kind = (await searchParams).kind === "returned" ? "returned" : "sent";
  const [rows, { list }] = await Promise.all([centralByDham(kind), centralSummary()]);
  const book = new Map(list.map((b) => [b.id, b]));
  const sum = (m: Map<number, number>) => [...m.values()].reduce((a, n) => a + n, 0);
  const val = (m: Map<number, number>) => [...m].reduce((a, [id, n]) => a + n * (book.get(id)?.pricePaise ?? 0), 0);
  const all = rows.reduce((a, r) => a + sum(r.books), 0);
  const allVal = rows.reduce((a, r) => a + val(r.books), 0);
  const title = kind === "sent" ? "Sent to Dhams" : "Returned to Central";
  return (
    <>
      <PageHeader title={title} crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Central Store", href: "/central" }, { label: title }]}
        doHere={kind === "sent" ? "Copies the Central Store sent to each Dham (copies that came back short are taken off)." : "Copies Dhams returned to the Central Store at the end of a drive."} />
      <p className="mb-3 text-sm text-ink-700" data-testid="dhams-total"><b>{num(all)} copies</b> · worth {inr(allVal)} at today&apos;s book prices</p>
      {rows.length === 0 ? <Card><EmptyState icon={kind === "sent" ? "🚚" : "↩️"} title={kind === "sent" ? "Nothing sent yet." : "Nothing returned yet."} /></Card> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((r) => (
            <Card key={r.dhamId} title={`🛕 ${r.dham}`} subtitle={`${num(sum(r.books))} copies · ${inr(val(r.books))}`}>
              <ul className="divide-y divide-stone-100 text-sm">
                {[...r.books].filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([id, n]) => (
                  <li key={id} className="flex justify-between gap-3 py-2">
                    <Link href={`/central/book/${id}`} className="hover:underline">{book.get(id) ? `${book.get(id)!.title} (${book.get(id)!.language})` : "Book"}</Link>
                    <b className="tabular-nums">{num(n)}</b>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
