import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { allDhams } from "@/lib/lookups";
import { accountRows, booksByDate, byDateDham, SHOW, type ByDateSP, type Show } from "@/lib/books-by-date";
import { PRESET_LABEL, type Preset } from "@/lib/hierarchy";
import { fmtDate, inr, num } from "@/lib/format";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { ChipLinks } from "@/components/chips";
import { PagedTable } from "@/components/paged";
import { DownloadReport } from "@/components/download";
import { withQuery } from "@/components/tabs";

const BASE = "/stock/by-date";
/** The Total comes right after the date, so it is seen on a phone without sliding. The first column stays in place while the devotees scroll sideways. */
const STICKY = "sticky left-0 z-[1] whitespace-nowrap border-r border-stone-200";

/** Books by Date: dates down the left, devotees across the top. The same table can be downloaded as Excel or PDF. */
export default async function BooksByDatePage({ searchParams }: { searchParams: Promise<ByDateSP> }) {
  const u = await requireUser("admin", "manager");
  const sp = await searchParams;
  const dhamId = await byDateDham(u, sp);
  if (!dhamId) redirect("/dashboard");
  const [g, dhams] = await Promise.all([booksByDate(dhamId, sp), u.role === "admin" ? allDhams() : []]);
  const { range, show } = g;
  const money = SHOW[show].money;
  const val = (v: number, m = money) => (m ? inr(v) : num(v));
  const devName = g.devId ? g.devLabel.get(g.devId)! : null;

  // Everything is in the address, so Back and the download always match what is on the screen.
  const keep: Record<string, string | undefined> = {
    dham: u.role === "admin" ? String(dhamId) : undefined,
    preset: range.preset === "all" ? undefined : range.preset,
    from: range.preset === "custom" ? range.from : undefined,
    to: range.preset === "custom" ? range.to : undefined,
    devotee: g.devId ?? undefined,
    book: g.bookId ? String(g.bookId) : undefined,
    show: show === "taken" ? undefined : show,
  };
  const total = g.account(g.devId);
  const accounts = new Map(g.cols.map((c) => [c.id, g.devId ? (show === "money" ? null : g.account(g.devId, c.id)) : g.account(c.id)]));
  const field = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink-500", input = "field-input min-w-0 py-2.5 text-sm font-normal";

  return (
    <>
      <PageHeader
        title={devName ? `Books by Date — ${devName}` : "Books by Date"}
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Book Stock", href: "/stock" }, ...(devName ? [{ label: "Books by Date", href: withQuery(BASE, { ...keep, devotee: undefined }) }, { label: devName }] : [{ label: "Books by Date" }])]}
        doHere="Dates are on the left and devotees are across the top. Choose what to show, then download the same table as Excel or PDF."
        next="Tap a devotee's name to see that person's books by date."
        actions={devName ? <Link href={withQuery(BASE, { ...keep, devotee: undefined })} className="btn-secondary btn-sm">← All devotees</Link> : undefined}
      />

      <Card className="mb-4">
        <div className="space-y-3">
          <ChipLinks label="Show" items={(Object.keys(SHOW) as Show[]).map((k) => ({ href: withQuery(BASE, { ...keep, show: k === "taken" ? undefined : k }), label: SHOW[k].label, active: show === k }))} />
          <ChipLinks
            label="Dates"
            items={(Object.keys(PRESET_LABEL) as Exclude<Preset, "custom">[]).map((p) => ({ href: withQuery(BASE, { ...keep, from: undefined, to: undefined, preset: p === "all" ? undefined : p }), label: PRESET_LABEL[p], active: range.preset === p }))}
          />
          <form key={JSON.stringify(keep)} action={BASE} className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {show !== "taken" && <input type="hidden" name="show" value={show} />}
            {dhams.length > 0 && (
              <label className={`${field} col-span-2 lg:col-span-1`}>Dham
                <select name="dham" defaultValue={dhamId} className={input}>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
              </label>
            )}
            <label className={`${field} col-span-2 lg:col-span-1`}>Devotee
              <select name="devotee" defaultValue={g.devId ?? ""} className={input}>
                <option value="">All devotees</option>
                {g.people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            {!g.devId && show !== "money" && (
              <label className={`${field} col-span-2 lg:col-span-1`}>Book
                <select name="book" defaultValue={g.bookId ?? ""} className={input}>
                  <option value="">All books</option>
                  {g.books.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </select>
              </label>
            )}
            <label className={field}>From<input type="date" name="from" defaultValue={range.from} className={input} /></label>
            <label className={field}>To<input type="date" name="to" defaultValue={range.to} className={input} /></label>
            <div className="col-span-2 flex items-end gap-2 lg:col-span-1">
              <button className="btn-primary btn-sm flex-1">Apply</button>
              <Link href={withQuery(BASE, { dham: keep.dham })} className="btn-secondary btn-sm">Clear</Link>
            </div>
          </form>
        </div>
      </Card>

      <div className="mb-4"><DownloadReport kind="books-by-date" params={keep} label="Download this table" /></div>

      <Card title={`${SHOW[show].label}, by date`} subtitle={`${g.dhamName} · ${g.rangeLabel}${g.bookId ? ` · ${g.bookLabel.get(String(g.bookId))}` : ""}`}>
        {g.cols.length === 0 || g.dates.length === 0 ? (
          <EmptyState icon="📅" title={`${SHOW[show].label}: nothing in these dates.`} action={u.role === "manager" && !g.people.length ? <LinkButton href="/stock/assign-devotees">Assign Books</LinkButton> : undefined}>
            Try “All time”, or clear the filters.
          </EmptyState>
        ) : (
          <>
            {g.cols.length > 2 && <p className="mb-2 text-xs text-ink-500 lg:hidden">Slide the table sideways to see everyone. The dates stay in place.</p>}
            <PagedTable
              tableClass="w-full border-separate border-spacing-0 text-sm"
              pageSize={15}
              label="dates"
              testId="by-date"
              head={
                <tr>
                  <th className={`${STICKY} bg-stone-100 px-3 py-2.5 text-left text-xs font-semibold text-ink-700`}>Date</th>
                  <th className="min-w-20 bg-stone-100 px-3 py-2.5 text-center text-xs font-bold text-ink-900">Total</th>
                  {g.cols.map((c) => (
                    <th key={c.id} className="min-w-24 max-w-40 bg-stone-100 px-2 py-2.5 text-center align-middle text-xs font-semibold leading-snug text-ink-700" data-testid="by-date-col">
                      {g.devId ? c.label : <Link href={withQuery(BASE, { ...keep, devotee: c.id, book: undefined })} className="text-brand-700 hover:underline">{c.label}</Link>}
                    </th>
                  ))}
                </tr>
              }
              foot={
                <>
                  <tr className="font-bold" data-testid="by-date-total">
                    <td className={`${STICKY} bg-brand-50 px-3 py-2.5`}>Total</td>
                    <td className="bg-brand-50 px-3 py-2.5 text-center tabular-nums">{val(g.cell(null, null))}</td>
                    {g.cols.map((c) => <td key={c.id} className="bg-brand-50 px-2 py-2.5 text-center tabular-nums">{val(g.cell(null, c.id))}</td>)}
                  </tr>
                  <tr>
                    <td colSpan={g.cols.length + 2} className="px-3 pb-2 pt-5"><span className="sticky left-3 font-display text-sm font-bold text-ink-900">Account till today</span></td>
                  </tr>
                  {accountRows(total).map((r) => {
                    const bg = r.strong ? "bg-brand-50 font-bold" : "bg-white";
                    return (
                      <tr key={r.key} data-testid={`acc-${r.key}`}>
                        <td className={`${STICKY} ${bg} border-t border-t-stone-100 px-3 py-2`}>{r.label}</td>
                        <td className={`${bg} border-t border-stone-100 px-3 py-2 text-center font-bold tabular-nums`}>{val(total[r.key], !!r.money)}</td>
                        {g.cols.map((c) => {
                          const a = accounts.get(c.id);
                          return <td key={c.id} className={`${bg} border-t border-stone-100 px-2 py-2 text-center tabular-nums`}>{a && (!g.devId || r.perBook) ? val(a[r.key], !!r.money) : ""}</td>;
                        })}
                      </tr>
                    );
                  })}
                </>
              }
            >
              {g.dates.map((d) => (
                <tr key={d} className="group">
                  <td className={`${STICKY} border-t border-t-stone-100 bg-white px-3 py-2.5 font-medium group-hover:bg-stone-50`}>{fmtDate(d)}</td>
                  <td className="border-t border-stone-100 px-3 py-2.5 text-center font-bold tabular-nums group-hover:bg-stone-50">{val(g.cell(d, null))}</td>
                  {g.cols.map((c) => {
                    const v = g.cell(d, c.id);
                    return <td key={c.id} className="border-t border-stone-100 px-2 py-2.5 text-center tabular-nums group-hover:bg-stone-50">{v ? val(v) : <span className="text-stone-300">·</span>}</td>;
                  })}
                </tr>
              ))}
            </PagedTable>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-ink-500">
              <li>The account counts all books and all dates, whatever you choose above. Books sold include sales still waiting for approval.</li>
              {g.leftOut > 0 && <li>{num(g.leftOut)} {g.leftOut === 1 ? "devotee has" : "devotees have"} no entries in these dates and {g.leftOut === 1 ? "is" : "are"} not shown.</li>}
              <li>Undone entries are not counted. The Excel file lists them in the “All entries” sheet.</li>
              {g.stallSales && <li>Copies sold at a stall count as sold for the devotee who owned them. The stall&apos;s money counts under Money collected of the person who received it.</li>}
            </ul>
          </>
        )}
      </Card>
    </>
  );
}
