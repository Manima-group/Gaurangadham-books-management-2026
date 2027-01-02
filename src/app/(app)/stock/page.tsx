import { Paged, PagedTable } from "@/components/paged";
import { SearchPaged } from "@/components/search";
import { DownloadReport } from "@/components/download";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { H, devoteeStocksForDham, holderStock, scopeStock, total } from "@/lib/stock";
import { allBooks, allDhams, devoteesOf } from "@/lib/lookups";
import { onTheWayFor, transitByBook } from "@/lib/availability";
import { ownStock } from "@/lib/lots";
import { atEventStalls } from "@/lib/events";
import { db } from "@/db";
import { inr, num } from "@/lib/format";
import { BookCover, Card, EmptyState, HelpTip, LinkButton, PageHeader, StatCard } from "@/components/ui";

export default async function StockPage() {
  const u = await requireUser("admin", "manager");
  const books = await allBooks();
  if (u.role === "admin") return <AdminStock books={books} />;
  const dhamId = u.dhamId!;
  const [store, scope, devStocks, devotees, ways, own, atStalls] = await Promise.all([
    holderStock(H.dham(dhamId)),
    scopeStock(dhamId),
    devoteeStocksForDham(dhamId),
    devoteesOf(dhamId),
    onTheWayFor([dhamId], u),
    ownStock(db, dhamId),
    u.eventStalls ? atEventStalls(dhamId) : Promise.resolve(0),
  ]);
  const incoming = ways.filter((w) => w.toDhamId === dhamId);
  const incomingQty = incoming.reduce((a, w) => a + w.qty, 0);
  const rows = books.filter((b) => (scope.get(b.id) ?? 0) !== 0 || (store.get(b.id) ?? 0) !== 0);
  return (
    <>
      <PageHeader
        title="Book Stock"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Book Stock" }]}
        doHere={`See how many books ${u.dhamName} has — in the Dham store and with each devotee.`}
        next="Receive new books when they arrive, then assign them to devotees."
        actions={
          <>
            <LinkButton href="/stock/receive" variant="secondary">📥 Receive Books</LinkButton>
            <LinkButton href="/stock/assign-devotees">🤲 Assign Books</LinkButton>
          </>
        }
      />
      <div className={`mb-5 grid grid-cols-2 gap-3 ${incomingQty ? "lg:grid-cols-4" : "sm:grid-cols-3"}`}>
        <StatCard label="Total books in my Dham" value={num(total(scope))} tone="blue" href="/availability?view=book#books" hint="Tap: book names & counts" />
        <StatCard label="In the Dham store" value={num(total(store))} hint={atStalls ? `Not yet given to devotees · incl. ${num(atStalls)} at event stalls today` : "Not yet given to devotees"} href="/availability?view=book&show=shelf#books" />
        <StatCard label="With devotees" value={num(total(scope) - total(store))} tone="purple" href="/availability?view=book&show=devotees#books" hint="Tap: who has which book" />
        {incomingQty > 0 && (
          <StatCard label="On the way to my Dham" value={num(incomingQty)} tone="amber" icon="🚚" href="/availability/on-the-way" hint="Confirm when they arrive — not counted until then" />
        )}
      </div>
      <OwnLine total={total(scope)} own={own} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <DownloadReport kind="stock" />
        <Link href="/stock/by-date" className="btn-secondary btn-sm" data-testid="by-date-link">📅 Books by Date: who took what, and when</Link>
        <Link href="/stock/received" className="btn-secondary btn-sm" data-testid="received-link">📥 Books Received: each installment</Link>
      </div>
      <Card title="Books in my Dham" actions={<Link href="/stock/history" className="tap text-sm font-semibold text-brand-700 hover:underline">Book Movement History →</Link>}>
        {rows.length === 0 ? (
          <EmptyState title="Your Dham has no books yet." action={<LinkButton href="/stock/receive">Receive Books</LinkButton>}>
            When books arrive, record them with Receive Books. Books sent by the Chakra Sevak will also appear here automatically.
          </EmptyState>
        ) : (
          <>
          <Paged as="ul" className="divide-y divide-stone-100 md:hidden" pageSize={10} label="books">
            {rows.map((b) => {
              const s = store.get(b.id) ?? 0, t = scope.get(b.id) ?? 0;
              return (
                <li key={b.id} className="flex items-center gap-3 py-3">
                  <BookCover title={b.title} url={b.coverUrl} size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug">{b.title}</p>
                    <p className="text-xs text-ink-500">{b.language} · worth {inr(t * b.pricePaise)}</p>
                    <p className="mt-1 text-xs text-ink-700">In store <b>{num(s)}</b> · With devotees <b>{num(t - s)}</b></p>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-xl font-extrabold tabular-nums">{num(t)}</p>
                    <p className="text-[11px] text-ink-500">total</p>
                  </div>
                </li>
              );
            })}
          </Paged>
          <div className="hidden md:block">
            <PagedTable tableClass="data-table" head={<><tr><th>Book</th><th className="text-right">In store</th><th className="text-right">With devotees</th><th className="text-right">Total</th><th className="text-right">Value</th></tr></>} pageSize={15} label="books">
              {rows.map((b) => {
                    const s = store.get(b.id) ?? 0, t = scope.get(b.id) ?? 0;
                    return (
                      <tr key={b.id}>
                        <td><div className="flex items-center gap-2"><BookCover title={b.title} url={b.coverUrl} size={24} /><span>{b.title} <span className="text-ink-500">({b.language})</span></span></div></td>
                        <td className="text-right tabular-nums font-semibold">{num(s)}</td>
                        <td className="text-right tabular-nums">{num(t - s)}</td>
                        <td className="text-right tabular-nums font-bold">{num(t)}</td>
                        <td className="text-right tabular-nums text-ink-500">{inr(t * b.pricePaise)}</td>
                      </tr>
                    );
                  })}
            </PagedTable>
          </div>
          </>
        )}
      </Card>
      <Card id="devotees" title="Books with each devotee" className="mt-4" subtitle="Copies currently with the devotee (as per approved reports)">
        <div id="devotees" />
        {devotees.length === 0 ? (
          <p className="text-sm text-ink-500">No devotees yet. <Link href="/people" className="font-semibold underline">Add a devotee</Link>.</p>
        ) : (
          <SearchPaged as="ul" className="divide-y divide-stone-100" pageSize={10} label="devotees" what="devotee" testId="stock-devotees"
            placeholder="Search devotee by name or mobile" keys={devotees.map((d) => `${d.name} ${d.phone ?? ""}`)}>
            {devotees.map((d) => {
              const m = devStocks.get(d.id) ?? new Map();
              return (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-semibold">{d.name}{d.id === u.id ? " (me)" : d.role === "manager" ? " (Sector Sevak)" : ""}</p>
                    <p className="text-sm text-ink-500">{num(total(m))} books with them</p>
                  </div>
                  <div className="flex gap-2">
                    <Link href={`/stock/assign-devotees?devotee=${d.id}`} className="btn-secondary btn-sm">Assign Books</Link>
                    {total(m) > 0 && <Link href={`/stock/take-back?devotee=${d.id}`} className="btn-secondary btn-sm">Take Back</Link>}
                  </div>
                </li>
              );
            })}
          </SearchPaged>
        )}
      </Card>
    </>
  );
}

async function AdminStock({ books }: { books: Awaited<ReturnType<typeof allBooks>> }) {
  const dhams = await allDhams();
  const [own, central, org, transit, ...perDham] = await Promise.all([ownStock(db, null), holderStock(H.central), scopeStock(null), transitByBook(), ...dhams.map((d) => scopeStock(d.id))]);
  const rows = books.filter((b) => (org.get(b.id) ?? 0) !== 0);
  const inDhams = perDham.reduce((a, m) => a + total(m), 0);
  const sumOf = (m: Map<number, number>) => rows.reduce((a, b) => a + (m.get(b.id) ?? 0), 0);
  return (
    <>
      <PageHeader
        title="Book Stock"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Book Stock" }]}
        doHere="See where every book is: in the Central Store, at each Dham, or with devotees."
        next="Receive books when they arrive, then send them to Dhams. Sector Sevaks give them to devotees."
        actions={
          <>
            <LinkButton href="/stock/receive" variant="secondary">📥 Receive Books</LinkButton>
            <LinkButton href="/stock/assign-dham">🛕 Assign Books to Dham</LinkButton>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="All books not yet sold" value={num(total(org))} tone="blue" hint="= Central + Dhams + on the way" href="#central" />
        <StatCard label="In Central Store" value={num(total(central))} hint="Tap: send to a Dham" href="/central" />
        <StatCard label="In all Dhams" value={num(inDhams)} tone="purple" hint="Dham stores + with devotees" href="/availability?view=dham" />
        <StatCard label="On the way" value={num(total(transit))} tone="amber" icon="🚚" hint="Tap: which books, to which Dham" href="/availability/on-the-way" />
      </div>
      <OwnLine total={total(org)} own={own} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <DownloadReport kind="stock" />
        <Link href="/stock/by-date" className="btn-secondary btn-sm" data-testid="by-date-link">📅 Books by Date: who took what, and when</Link>
        <Link href="/stock/received" className="btn-secondary btn-sm" data-testid="received-link">📥 Books Received: each installment</Link>
      </div>
      <Card
        id="central"
        title="Where are the books?"
        subtitle={<>Each Dham column includes books in the Dham store and books with its devotees. “On the way” is sent but not yet confirmed by the receiver.<HelpTip>Total = Central Store + every Dham + On the way. Books leave this table only when a sale, return or damage is approved by a Sector Sevak.</HelpTip></>}
        actions={<Link href="/stock/history" className="tap text-sm font-semibold text-brand-700 hover:underline">Book Movement History →</Link>}
      >
        {rows.length === 0 ? (
          <EmptyState title="No books in stock yet." action={<LinkButton href="/stock/receive">Receive Books</LinkButton>}>
            When books arrive, record them with Receive Books. They will then appear here.
          </EmptyState>
        ) : (
          <>
          <Paged as="ul" className="space-y-3 md:hidden" pageSize={10} label="books">
            {rows.map((b) => (
              <li key={b.id} className="rounded-xl border border-stone-200/80 p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold leading-snug">{b.title} <span className="font-normal text-ink-500">({b.language})</span></p>
                  <p className="text-right"><span className="font-display text-xl font-extrabold tabular-nums">{num(org.get(b.id) ?? 0)}</span><span className="block text-[11px] text-ink-500">total</span></p>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  <div className="flex justify-between"><dt className="text-ink-500">Central Store</dt><dd className="font-semibold tabular-nums">{num(central.get(b.id) ?? 0)}</dd></div>
                  {dhams.map((d, i) => (
                    <div key={d.id} className="flex justify-between gap-2"><dt className="[overflow-wrap:anywhere] text-ink-500">{d.name}</dt><dd className="font-semibold tabular-nums">{num(perDham[i].get(b.id) ?? 0)}</dd></div>
                  ))}
                  {(transit.get(b.id) ?? 0) > 0 && (
                    <Link href={`/availability/on-the-way?book=${b.id}`} className="col-span-2 flex justify-between gap-2 rounded bg-amber-50 px-1"><dt className="text-amber-700">🚚 On the way — details</dt><dd className="font-semibold tabular-nums text-amber-700">{num(transit.get(b.id) ?? 0)}</dd></Link>
                  )}
                </dl>
              </li>
            ))}
          </Paged>
          <div className="hidden md:block">
            <PagedTable tableClass="data-table" head={<><tr>
                    <th>Book</th>
                    <th className="text-right">Central Store</th>
                    {dhams.map((d) => <th key={d.id} className="text-right">{d.name}</th>)}
                    <th className="text-right"><Link href="/availability/on-the-way" className="text-amber-700 hover:underline">On the way</Link></th>
                    <th className="text-right">Total</th>
                  </tr></>}
              foot={<tr className="border-t-2 border-stone-200 font-bold">
                  <td>Total</td>
                  <td className="text-right tabular-nums">{num(sumOf(central))}</td>
                  {dhams.map((d, i) => <td key={d.id} className="text-right tabular-nums">{num(sumOf(perDham[i]))}</td>)}
                  <td className="text-right tabular-nums text-amber-700"><Link href="/availability/on-the-way" className="hover:underline">{num(sumOf(transit))}</Link></td>
                  <td className="text-right tabular-nums">{num(sumOf(org))}</td>
                </tr>}
              pageSize={15} label="books">
              {rows.map((b) => (
                    <tr key={b.id}>
                      <td>{b.title} <span className="text-ink-500">({b.language})</span></td>
                      <td className="text-right tabular-nums">{num(central.get(b.id) ?? 0)}</td>
                      {dhams.map((d, i) => <td key={d.id} className="text-right tabular-nums">{num(perDham[i].get(b.id) ?? 0)}</td>)}
                      <td className="text-right tabular-nums text-amber-700">
                        {(transit.get(b.id) ?? 0) > 0 ? <Link href={`/availability/on-the-way?book=${b.id}`} className="font-semibold underline-offset-2 hover:underline">{num(transit.get(b.id) ?? 0)}</Link> : 0}
                      </td>
                      <td className="text-right font-bold tabular-nums">{num(org.get(b.id) ?? 0)}</td>
                    </tr>
                  ))}
            </PagedTable>
          </div>
          </>
        )}
      </Card>
    </>
  );
}

/** "Temple books · Dham's own books" split under the stock totals (only when a Dham has own books). */
function OwnLine({ total: all, own }: { total: number; own: number }) {
  if (!own) return null;
  return (
    <Link href="/stock/sources?source=dham_own" className="mb-4 -mt-2 block rounded-xl bg-teal-50 px-4 py-2.5 text-sm text-teal-900 ring-1 ring-teal-200 hover:underline" data-testid="own-line">
      🏠 Of these {num(all)} books: <b>{num(all - own)} temple books</b> · <b>{num(own)} Dham&apos;s own books</b> (their money is not owed to the temple) →
    </Link>
  );
}
