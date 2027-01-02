import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { allDhams } from "@/lib/lookups";
import { booksReceived, copies, FROM, qtyOf, receivedDham, type ReceivedSP } from "@/lib/books-received";
import { PRESET_LABEL, type Preset } from "@/lib/hierarchy";
import { fmtDate, num, plural } from "@/lib/format";
import { Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { ChipLinks } from "@/components/chips";
import { PagedTable } from "@/components/paged";
import { DownloadReport } from "@/components/download";
import { withQuery } from "@/components/tabs";

const BASE = "/stock/received";
/** The date column stays in place while the books scroll sideways. */
const STICKY = "sticky left-0 z-[1] border-r border-stone-200";

/** Books Received: each installment that came into the Dham, where it came from and its books. Same list as Excel or PDF. */
export default async function BooksReceivedPage({ searchParams }: { searchParams: Promise<ReceivedSP> }) {
  const u = await requireUser("admin", "manager");
  const sp = await searchParams;
  const dhamId = await receivedDham(u, sp);
  if (!dhamId) redirect("/dashboard");
  const [g, dhams] = await Promise.all([booksReceived(dhamId, sp), u.role === "admin" ? allDhams() : []]);
  const { range } = g;

  // Everything is in the address, so Back and the download always match what is on the screen.
  const keep: Record<string, string | undefined> = {
    dham: u.role === "admin" ? String(dhamId) : undefined,
    preset: range.preset === "all" ? undefined : range.preset,
    from: range.preset === "custom" ? range.from : undefined,
    to: range.preset === "custom" ? range.to : undefined,
    book: g.bookId ? String(g.bookId) : undefined,
    source: g.source ?? undefined,
  };
  const field = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink-500", input = "field-input min-w-0 py-2.5 text-sm font-normal";
  const earlier = g.source && g.source !== "temple" ? 0 : g.earlier;
  const waiting = g.waiting.temple + g.waiting.central;

  return (
    <>
      <PageHeader
        title="Books Received"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Book Stock", href: "/stock" }, { label: "Books Received" }]}
        doHere={`Every installment of books that came to ${u.role === "admin" ? "a Dham" : "your Dham"}: dates are on the left and books are across the top.`}
        next="Tap a box to see one source only, then download the same list as Excel or PDF."
      />

      <div className={`mb-4 grid grid-cols-2 gap-3 ${g.tiles.length > 3 ? "lg:grid-cols-5" : g.tiles.length === 3 ? "lg:grid-cols-4" : "sm:grid-cols-3"}`} data-testid="received-tiles">
        <StatCard label="All books received" value={num(g.totalAll.qty)} tone="blue" hint={plural(g.totalAll.n, "installment")} href={withQuery(BASE, { ...keep, source: undefined })} active={!g.source} />
        {g.tiles.map((t) => (
          <StatCard key={t.from} label={`From ${t.from === "own" ? "our own books" : t.from === "other" ? "places not recorded" : t.from === "dham" ? "other Dhams" : FROM[t.from].label}`} icon={FROM[t.from].icon} value={num(t.qty)} hint={plural(t.n, "installment")} href={withQuery(BASE, { ...keep, source: t.from })} active={g.source === t.from} />
        ))}
      </div>

      <Card className="mb-4">
        <div className="space-y-3">
          <ChipLinks
            label="Dates"
            items={(Object.keys(PRESET_LABEL) as Exclude<Preset, "custom">[]).map((p) => ({ href: withQuery(BASE, { ...keep, from: undefined, to: undefined, preset: p === "all" ? undefined : p }), label: PRESET_LABEL[p], active: range.preset === p }))}
          />
          <form key={JSON.stringify(keep)} action={BASE} className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {g.source && <input type="hidden" name="source" value={g.source} />}
            {dhams.length > 0 && (
              <label className={`${field} col-span-2 lg:col-span-1`}>Dham
                <select name="dham" defaultValue={dhamId} className={input}>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
              </label>
            )}
            <label className={`${field} col-span-2 lg:col-span-1`}>Book
              <select name="book" defaultValue={g.bookId ?? ""} className={input}>
                <option value="">All books</option>
                {g.bookChoices.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            </label>
            <label className={field}>From<input type="date" name="from" defaultValue={range.from} className={input} /></label>
            <label className={field}>To<input type="date" name="to" defaultValue={range.to} className={input} /></label>
            <div className="col-span-2 flex items-end gap-2 lg:col-span-1">
              <button className="btn-primary btn-sm flex-1">Apply</button>
              <Link href={withQuery(BASE, { dham: keep.dham })} className="btn-secondary btn-sm">Clear</Link>
            </div>
          </form>
        </div>
      </Card>

      <div className="mb-4"><DownloadReport kind="books-received" params={keep} label="Download this list" /></div>

      {waiting > 0 && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="received-waiting">
          🚚 {copies(waiting)} sent to {u.role === "admin" ? "this Dham" : "your Dham"} {waiting === 1 ? "is" : "are"} not accepted yet, so not counted here.
          {u.role === "manager" && g.waiting.temple > 0 && <> <Link href="/temple/from-store" className="font-semibold underline">Accept from Temple Store</Link></>}
          {u.role === "manager" && g.waiting.central > 0 && <> <Link href="/central/request" className="font-semibold underline">Confirm from Central</Link></>}
        </p>
      )}

      <div className="grid gap-4">
        <Card title="Installments" subtitle={`${g.dhamName} · ${g.source ? FROM[g.source].label : "All places"} · ${g.rangeLabel}${g.bookLabel ? ` · ${g.bookLabel}` : ""}`}>
          {g.list.length === 0 ? (
            <EmptyState icon="📥" title="No books received for these filters.">Try “All time”, or clear the filters.</EmptyState>
          ) : (
            <>
              <p className="mb-2 text-sm text-ink-500" data-testid="received-total"><span className="font-semibold text-ink-800">{copies(g.total.qty)}</span> in {plural(g.total.n, "installment")}</p>
              {g.books.length > 1 && <p className="mb-2 text-xs text-ink-500 lg:hidden">Slide the table sideways to see every book. The dates stay in place.</p>}
              <PagedTable
                tableClass="w-full border-separate border-spacing-0 text-sm"
                pageSize={15}
                label="installments"
                testId="received"
                head={
                  <tr>
                    <th className={`${STICKY} bg-stone-100 px-3 py-2.5 text-left text-xs font-semibold text-ink-700`}>Date and place</th>
                    <th className="min-w-20 bg-stone-100 px-3 py-2.5 text-center text-xs font-bold text-ink-900">Total</th>
                    {g.books.map((b) => <th key={b.bookId} className="min-w-28 max-w-44 bg-stone-100 px-2 py-2.5 text-center align-middle text-xs font-semibold leading-snug text-ink-700" data-testid="received-col">{b.book}</th>)}
                  </tr>
                }
                foot={
                  <tr className="font-bold" data-testid="received-sum">
                    <td className={`${STICKY} bg-brand-50 px-3 py-2.5`}>Total received</td>
                    <td className="bg-brand-50 px-3 py-2.5 text-center tabular-nums">{num(g.total.qty)}</td>
                    {g.books.map((b) => <td key={b.bookId} className="bg-brand-50 px-2 py-2.5 text-center tabular-nums">{num(b.qty)}</td>)}
                  </tr>
                }
              >
                {g.list.map((x) => (
                  <tr key={x.key} className="group" data-testid="installment">
                    <td className={`${STICKY} border-t border-t-stone-100 bg-white px-3 py-2.5 group-hover:bg-stone-50`}>
                      <span className="block whitespace-nowrap font-medium">{fmtDate(x.date)}</span>
                      <span className="block w-36 text-xs text-ink-500 sm:w-56">{FROM[x.from].icon} {x.place}{x.ref ? ` · ${x.ref}` : ""}</span>
                    </td>
                    <td className="border-t border-stone-100 px-3 py-2.5 text-center font-bold tabular-nums group-hover:bg-stone-50">{num(x.qty)}</td>
                    {g.books.map((b) => {
                      const v = qtyOf(x, b.bookId);
                      return <td key={b.bookId} className="border-t border-stone-100 px-2 py-2.5 text-center tabular-nums group-hover:bg-stone-50">{v ? num(v) : <span className="text-stone-300">·</span>}</td>;
                    })}
                  </tr>
                ))}
              </PagedTable>
            </>
          )}
        </Card>

        <ul className="list-disc space-y-1 pl-5 text-xs text-ink-500">
          <li>Books entered for the same date, from the same place and with the same reference are one installment.</li>
          {earlier > 0 && <li>{copies(earlier)} accepted from the Temple Store had already been entered earlier, so {earlier === 1 ? "it is" : "they are"} counted once, on the earlier date.</li>}
          <li>Undone entries, and books moving between devotees of the same Dham, are not counted.</li>
        </ul>
      </div>
    </>
  );
}
