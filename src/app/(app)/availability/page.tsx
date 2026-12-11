import { Paged } from "@/components/paged";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { availability, availabilityScope, onTheWayFor } from "@/lib/availability";
import { num } from "@/lib/format";
import { OnTheWayList } from "./on-the-way-list";
import { SIZE_LABEL } from "@/lib/terms";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { TabLinks, withQuery } from "@/components/tabs";

type SP = { view?: string; dham?: string; q?: string; show?: string };

/** Book Availability — which Dham shelf and which devotee holds each book right now. */
export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireUser();
  const scope = availabilityScope(u);
  if (!scope.allowed) redirect("/dashboard?denied=1");
  const sp = await searchParams;
  const all = scope.dhamIds == null;
  const dhamFilter = all && sp.dham ? Number(sp.dham) : null;
  const { books, dhams, allDhams, dhamName } = await availability(dhamFilter ? [dhamFilter] : scope.dhamIds);
  const view = sp.view === "dham" ? "dham" : "book";
  const show = sp.show === "shelf" || sp.show === "devotees" || sp.show === "titles" ? sp.show : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  // The number every card, chip and Dham line shows follows the chosen tile:
  // "On Dham shelves" → shelf copies only, "With devotees" → devotee copies only, otherwise both.
  const count = (v: { shelf: number; withDevotees: number }) =>
    show === "shelf" ? v.shelf : show === "devotees" ? v.withDevotees : v.shelf + v.withDevotees;
  const countLabel = show === "shelf" ? "on shelves" : show === "devotees" ? "with devotees" : "available";
  const list = books.filter(
    (b) =>
      (!q || `${b.title} ${b.language}`.toLowerCase().includes(q)) &&
      (show === "all" || (show === "shelf" ? b.shelf > 0 : show === "devotees" ? b.withDevotees > 0 : b.shelf + b.withDevotees > 0)),
  );
  const shelf = books.reduce((a, b) => a + b.shelf, 0);
  const withDev = books.reduce((a, b) => a + b.withDevotees, 0);
  const transit = books.reduce((a, b) => a + b.inTransit, 0);
  const tk = (k: "dham" | "central" | "returns") => books.reduce((a, b) => a + b.transit[k], 0);
  const transitHint = [
    tk("central") && `${num(tk("central"))} from Central`,
    tk("dham") && `${num(tk("dham"))} between Dhams`,
    tk("returns") && `${num(tk("returns"))} back to Central`,
  ].filter(Boolean).join(" · ") || "Sent, not yet received";
  const showTransit = all && !dhamFilter;
  const ways = await onTheWayFor(dhamFilter ? [dhamFilter] : scope.dhamIds, u);
  const waysQty = ways.reduce((a, w) => a + w.qty, 0);
  const base = "/availability";
  const titles = books.filter((b) => b.shelf + b.withDevotees > 0).length;
  const onlyComing = books.length - titles;
  const incomingTo = new Map<number, number>();
  for (const w of ways) if (w.toDhamId != null) incomingTo.set(w.toDhamId, (incomingTo.get(w.toDhamId) ?? 0) + w.qty);
  const SHOWING: Record<string, string> = {
    shelf: "only copies on Dham shelves (copies with devotees are not counted)",
    devotees: "only copies with devotees (shelf copies are not counted)",
    titles: "only book titles that have copies now (shelf + devotees)",
  };
  const otw = (book?: number) => withQuery("/availability/on-the-way", { book: book ? String(book) : undefined, dham: dhamFilter ? String(dhamFilter) : undefined });
  const state = { view, dham: sp.dham, q: sp.q, show: sp.show };
  const scopeName = dhamFilter ? dhamName.get(dhamFilter) : all ? "all Dhams" : u.dhamName;

  return (
    <>
      <PageHeader
        title="Book Availability"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Book Availability" }]}
        doHere={`Books available right now in ${scopeName}: on the Dham shelf and with devotees. Tap a book to see who has it, with mobile numbers.`}
        next="Need books someone else has? Request them with Books Transfer."
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="On Dham shelves" value={num(shelf)} tone="blue" icon="📦" active={show === "shelf"} href={`${withQuery(base, { ...state, view: "book", show: show === "shelf" ? undefined : "shelf" })}#books`} hint={show === "shelf" ? "Showing shelf copies · tap for all" : "Ready at the Dham · tap to see"} />
        <StatCard label="With devotees" value={num(withDev)} tone="purple" icon="🙋" active={show === "devotees"} href={`${withQuery(base, { ...state, view: "book", show: show === "devotees" ? undefined : "devotees" })}#books`} hint={show === "devotees" ? "Showing devotee copies · tap for all" : "Taken out to distribute · tap to see"} />
        <StatCard label="Book titles available" value={num(titles)} tone="green" icon="📚" active={show === "titles"} href={`${withQuery(base, { ...state, view: "book", show: show === "titles" ? undefined : "titles" })}#books`} hint={show === "titles" ? "Showing these titles · tap for all" : onlyComing ? `Books with copies now · + ${num(onlyComing)} only on the way` : "Books with copies now · tap to see"} />
        {showTransit ? (
          <StatCard label="On the way" value={num(transit)} tone="amber" icon="🚚" href={otw()} hint={transitHint} />
        ) : (
          <StatCard label={`On the way to / from ${scopeName}`} value={num(waysQty)} tone="amber" icon="🚚" href={otw()} hint="Not counted until confirmed" />
        )}
      </div>

      <form action={base} className="mb-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value={view} />
        {sp.show && <input type="hidden" name="show" value={sp.show} />}
        <label className="flex flex-col text-sm font-semibold text-ink-700">
          Search a book
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Book name or language" className="field-input mt-1 py-2" />
        </label>
        {all && (
          <label className="flex flex-col text-sm font-semibold text-ink-700">
            Dham
            <select name="dham" defaultValue={sp.dham ?? ""} className="field-input mt-1 py-2">
              <option value="">All Dhams</option>
              {allDhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        )}
        <button className="btn-primary btn-sm">Show</button>
        {(sp.q || sp.dham || sp.show) && <Link href={withQuery(base, { view })} className="btn-secondary btn-sm">Clear</Link>}
      </form>

      {show !== "all" && (
        <p className="mb-2 flex flex-wrap items-center gap-2 text-sm text-ink-700" role="status">
          Showing <b>{SHOWING[show]}</b>.
          <Link href={`${withQuery(base, { ...state, show: undefined })}#books`} className="font-semibold text-brand-700 hover:underline">Show all books</Link>
        </p>
      )}

      <div id="books" className="scroll-mt-20" />
      <TabLinks
        label="Show availability"
        items={[
          { label: "By book", href: withQuery(base, { ...state, view: "book" }), active: view === "book" },
          { label: "By Dham", href: withQuery(base, { ...state, view: "dham" }), active: view === "dham" },
        ]}
      />

      {list.length === 0 ? (
        <EmptyState icon="📭" title={q || show !== "all" ? "No books match." : "No books are available right now."}>
          {q ? "Try another name or clear the search." : "Books appear here once they are received at a Dham."}
        </EmptyState>
      ) : view === "book" ? (
        <Paged as="ul" className="grid gap-3 md:grid-cols-2" pageSize={12} label="books">
          {list.map((b) => (
            <li key={b.id} className="card-link relative rounded-2xl border border-stone-200/70 bg-white p-4 shadow-card hover:ring-2 hover:ring-brand-300">
              <Link href={withQuery(`/availability/${b.id}`, { dham: dhamFilter ? String(dhamFilter) : undefined })} className="block after:absolute after:inset-0 after:rounded-2xl" data-testid="avail-book">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-ink-900">{b.title}</p>
                    <p className="text-sm text-ink-500">{b.language} · {SIZE_LABEL[b.size]}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-2xl font-bold text-ink-900">{num(count(b))}</p>
                    <p className="text-xs text-ink-500">{countLabel}</p>
                  </div>
                </div>
              </Link>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                {show !== "devotees" && <Badge tone="blue">📦 Shelf {num(b.shelf)}</Badge>}
                {show !== "shelf" && <Badge tone="purple">🙋 Devotees {num(b.withDevotees)}</Badge>}
                {(show === "all" || show === "titles") && b.inTransit > 0 && (
                  <Link href={otw(b.id)} className="relative z-10 rounded-full hover:ring-2 hover:ring-amber-300" title="See which batches are bringing this book" data-testid="avail-transit-chip">
                    <Badge tone="amber">🚚 On the way {num(b.inTransit)} ›</Badge>
                  </Link>
                )}
              </div>
              {dhams.length > 1 && (
                <p className="mt-2 text-sm text-ink-700">
                  {[...b.byDham.entries()].filter(([, v]) => count(v) > 0).sort(([, a], [, z]) => count(z) - count(a)).map(([d, v]) => `${dhamName.get(d)} ${num(count(v))}`).join(" · ")}
                </p>
              )}
              <p className="mt-2 text-sm font-semibold text-brand-700">See who has it →</p>
            </li>
          ))}
        </Paged>
      ) : (
        <div className="space-y-4">
          {dhams.length > 1 && (() => {
            const g = list.reduce(
              (t, b) => { for (const d of dhams) { const v = b.byDham.get(d.id); if (v) { t.shelf += v.shelf; t.dev += v.withDevotees; } } return t; },
              { shelf: 0, dev: 0 },
            );
            return (
              <p className="rounded-xl bg-stone-100 px-4 py-2.5 text-sm text-ink-700" data-testid="dham-grand-total">
                All {dhams.length} Dhams together:{" "}
                <span className="font-bold tabular-nums text-ink-900">{num(show === "shelf" ? g.shelf : show === "devotees" ? g.dev : g.shelf + g.dev)}</span>{" "}
                {show === "shelf" ? "books on the shelf" : show === "devotees" ? "books with devotees" : `books (${num(g.shelf)} on shelves + ${num(g.dev)} with devotees)`}
              </p>
            );
          })()}
          {dhams.map((d) => {
            const rows = list.filter((b) => { const v = b.byDham.get(d.id); return v != null && count(v) > 0; });
            const sum = rows.reduce((a, b) => a + count(b.byDham.get(d.id)!), 0);
            return (
              <Card key={d.id} title={`${d.name} — ${num(sum)} ${show === "shelf" ? "books on the shelf" : show === "devotees" ? "books with devotees" : "books"}`}
                actions={incomingTo.get(d.id) ? (
                  <Link href={withQuery("/availability/on-the-way", { dham: String(d.id) })} className="rounded-full hover:ring-2 hover:ring-amber-300">
                    <Badge tone="amber">🚚 {num(incomingTo.get(d.id)!)} on the way here ›</Badge>
                  </Link>
                ) : undefined}>
                {rows.length === 0 ? (
                  <p className="text-sm text-ink-500">
                    {incomingTo.get(d.id)
                      ? `Nothing on the shelf yet. ${num(incomingTo.get(d.id)!)} copies are on the way and will show here once ${d.name}'s Sector Sevak confirms them.`
                      : "No books available in this Dham."}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-ink-500">
                          <th className="py-2 pr-3 font-semibold">Book</th>
                          {show !== "devotees" && <th className="py-2 pr-3 text-right font-semibold">On shelf</th>}
                          {show !== "shelf" && <th className="py-2 pr-3 text-right font-semibold">With devotees</th>}
                          {(show === "all" || show === "titles") && <th className="py-2 text-right font-semibold">Total</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {rows.map((b) => {
                          const v = b.byDham.get(d.id)!;
                          return (
                            <tr key={b.id}>
                              <td className="py-2 pr-3">
                                <Link href={`/availability/${b.id}?dham=${d.id}`} className="inline-flex min-h-10 items-center font-semibold text-brand-700 underline-offset-2 hover:underline">{b.title}</Link>
                                <span className="text-ink-500"> · {b.language}</span>
                              </td>
                              {show !== "devotees" && <td className={`py-2 pr-3 text-right tabular-nums ${show === "shelf" ? "font-semibold" : ""}`}>{num(v.shelf)}</td>}
                              {show !== "shelf" && <td className={`py-2 pr-3 text-right tabular-nums ${show === "devotees" ? "font-semibold" : ""}`}>{num(v.withDevotees)}</td>}
                              {(show === "all" || show === "titles") && <td className="py-2 text-right font-semibold tabular-nums">{num(v.shelf + v.withDevotees)}</td>}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {ways.length > 0 && (
        <div className="mt-4">
          <OnTheWayList ways={ways.slice(0, 5)} dhamName={dhamName}
            title={`On the way right now — ${num(waysQty)} copies in ${num(ways.length)} ${ways.length === 1 ? "batch" : "batches"}`}
            more={<Link href={otw()} className="btn-secondary btn-sm">See all details</Link>} />
        </div>
      )}
    </>
  );
}

