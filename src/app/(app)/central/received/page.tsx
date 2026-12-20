import Link from "next/link";
import { requireCentral } from "@/lib/session";
import { centralSummary } from "@/lib/central-summary";
import { inr, num, todayIST } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { SearchPaged } from "@/components/search";

/** Received so far: every book that came into the Central Store (till today, this month, or chosen dates). */
export default async function CentralReceivedPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  await requireCentral();
  const sp = await searchParams;
  const today = todayIST();
  const range = sp.range === "month" ? "month" : sp.range === "dates" ? "dates" : "all";
  const from = range === "month" ? today.slice(0, 8) + "01" : range === "dates" ? sp.from : undefined;
  const to = range === "dates" ? sp.to : undefined;
  const { list, total } = await centralSummary(from, to);
  const rows = list.filter((b) => b.received);
  const chip = (r: string, label: string) => (
    <Link href={`/central/received${r === "all" ? "" : `?range=${r}`}`} aria-current={range === r ? "true" : undefined}
      className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold ${range === r ? "sel-chip" : "border border-stone-300 bg-white text-ink-700 hover:bg-stone-50"}`}>
      {range === r && <span aria-hidden className="mr-1">✓</span>}{label}
    </Link>
  );
  return (
    <>
      <PageHeader title="Received into Central" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Central Store", href: "/central" }, { label: "Received so far" }]}
        doHere="Every book that came into the Central Store. Tap a book to see each delivery, its invoice and who entered it." />
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Period">
        {chip("all", "Till today")}{chip("month", "This month")}{chip("dates", "📅 Pick dates")}
      </div>
      {range === "dates" && (
        <form action="/central/received" className="mb-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="range" value="dates" />
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">From<input type="date" name="from" max={today} defaultValue={sp.from} className="field-input py-2 text-sm font-normal" /></label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">To<input type="date" name="to" max={today} defaultValue={sp.to} className="field-input py-2 text-sm font-normal" /></label>
          <button className="btn-secondary btn-sm">Show</button>
        </form>
      )}
      <Card title={`${num(total.received)} copies received · ${num(rows.length)} ${rows.length === 1 ? "book" : "books"}`} subtitle={`Worth ${inr(total.receivedValue)} at today's book prices`}>
        {rows.length === 0 ? <EmptyState icon="📥" title="Nothing received in this period." /> : (
          <>
            <SearchPaged as="ul" className="divide-y divide-stone-100" keys={rows.map((b) => `${b.title} ${b.language}`)} placeholder="Search a book" what="book" label="books" pageSize={25} testId="central-received">
              {rows.map((b) => (
                <li key={b.id}>
                  <Link href={`/central/book/${b.id}#received`} className="flex items-center justify-between gap-3 py-3 hover:bg-stone-50">
                    <div><p className="font-semibold leading-snug">{b.title} ({b.language})</p><p className="text-xs text-ink-500">{inr(b.pricePaise)} each · {inr(b.received * b.pricePaise)}</p></div>
                    <p className="font-display text-lg font-extrabold tabular-nums">{num(b.received)} ›</p>
                  </Link>
                </li>
              ))}
            </SearchPaged>
            <p className="mt-2 border-t border-stone-200 pt-2 text-right font-bold" data-testid="received-total">Total {num(total.received)} · {inr(total.receivedValue)}</p>
          </>
        )}
      </Card>
    </>
  );
}
