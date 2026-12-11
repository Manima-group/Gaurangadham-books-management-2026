import { Paged, PagedTable } from "@/components/paged";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { dhamHealth, moneySummary, salesByDay, type Filters } from "@/lib/stats";
import { movementTotals, scopeStock, total } from "@/lib/stock";
import { allCampaigns, allDevotees, allDhams } from "@/lib/lookups";
import { addDays, fmtDate, inr, num, todayIST } from "@/lib/format";
import { BarChart, Card, PageHeader, StatCard, Badge } from "@/components/ui";
import { FilterBar } from "@/components/filters";

export default async function MonitorPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser("admin");
  const sp = await searchParams;
  const today = todayIST();
  const f: Filters = {
    dhamId: sp.dham ? Number(sp.dham) : null,
    campaignId: sp.drive ? Number(sp.drive) : undefined,
    devoteeId: sp.devotee || undefined,
    from: sp.from || undefined,
    to: sp.to || undefined,
  };
  const end = f.to && f.to < today ? f.to : today;
  const days = f.from ? Math.min(Math.max(Math.round((Date.parse(end) - Date.parse(f.from)) / 86400000) + 1, 1), 60) : 30;
  const [money, moves, stock, chart, health, dhams, drives, devotees] = await Promise.all([
    moneySummary(f),
    movementTotals(f),
    scopeStock(f.dhamId ?? null),
    salesByDay(f, days, end),
    dhamHealth(today),
    allDhams(),
    allCampaigns(),
    allDevotees(),
  ]);
  const todaySales = chart.at(-1);
  const filtered = Object.values(sp).some(Boolean);
  // Tiles open the page that lists the same figure, with the same filters applied.
  const q = (path: string, extra: Record<string, string | undefined> = {}, hash = "") => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ dham: sp.dham, drive: sp.drive, devotee: sp.devotee, from: sp.from, to: sp.to, ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return `${path}${s ? `?${s}` : ""}${hash}`;
  };

  return (
    <>
      <PageHeader
        title="All Dhams Overview"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "All Dhams Overview" }]}
        doHere="Monitor sales, books and money across every Dham. Use the filters to look at one Dham, drive, devotee or period."
        next="Tap a Dham to see its reports, or open Daily Closing to check a day's figures."
      />
      <Card className="mb-4">
        <FilterBar
          action="/monitor"
          values={sp}
          dhams={dhams.map((d) => ({ value: d.id, label: d.name }))}
          drives={drives.map((d) => ({ value: d.id, label: d.name }))}
          devotees={devotees.map((d) => ({ value: d.id, label: d.name }))}
        />
        {filtered && <p className="mt-3 text-sm text-ink-500">Showing filtered figures. Book stock always shows the current position.</p>}
      </Card>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={`Sales on ${fmtDate(end)}`} value={inr(todaySales?.amount ?? 0)} tone="green" hint={`${num(todaySales?.qty ?? 0)} books`} href={q("/reports", { from: end, to: end })} />
        <StatCard label="Books distributed" value={num(moves.assign_devotee - moves.returned)} tone="purple" hint={moves.returned ? `Given ${num(moves.assign_devotee)} − returned ${num(moves.returned)}` : "Given to devotees"} href={q("/stock/history", { kind: "assign_devotee", drive: undefined, devotee: undefined })} />
        <StatCard label="Books sold" value={num(money.soldApproved)} tone="green" href={q("/reports", { status: "approved" })} hint={money.soldPending ? `+ ${num(money.soldPending)} being reviewed` : undefined} />
        <StatCard label="Books available" value={num(total(stock))} tone="blue" href={f.dhamId ? `/availability?dham=${f.dhamId}&view=book#books` : "/stock#central"} hint={f.dhamId ? "Dham store + with devotees" : "Central + Dhams + on the way"} />
        <StatCard label="Money collected" value={inr(money.collected)} tone="green" href={q("/money", { drive: undefined, devotee: undefined, from: undefined, to: undefined }, "#balances")} />
        <StatCard label="Money submitted" value={inr(money.submitted)} tone="blue" href={q("/money", { drive: undefined, devotee: undefined, from: undefined, to: undefined }, "#submissions")} />
        <StatCard label="Money yet to submit" value={inr(money.pendingMoney)} tone={money.pendingMoney ? "amber" : "green"} href={q("/pending", { drive: undefined, devotee: undefined, from: undefined, to: undefined }, "#money")} />
        <StatCard label="Reports waiting for review" value={num(money.reportsAwaiting)} tone={money.reportsAwaiting ? "red" : "gray"} href={q("/reports", { status: "submitted", from: undefined, to: undefined })} />
      </div>
      <Card title={`Daily sales — last ${days} days`} className="mb-4">
        <BarChart data={chart.map((d) => ({ label: d.date.slice(8), value: d.amount, sub: `${d.qty} books` }))} format={(n) => inr(n)} />
      </Card>
      <Card title="Dham by Dham">
        <Paged as="ul" className="space-y-3 md:hidden" pageSize={10} label="Dhams">
          {health.map((h) => (
            <li key={h.id} className="rounded-xl border border-stone-200/80 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{h.name} {!h.isActive && <Badge>Inactive</Badge>}</p>
                {h.awaiting ? <Badge tone="red">{h.awaiting} to review</Badge> : null}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <div className="flex justify-between"><dt className="text-ink-500">Reported today</dt><dd className="font-semibold">{h.reportedToday}/{h.devotees}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-500">Sales (approved)</dt><dd className="font-semibold tabular-nums">{inr(h.sales)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-500">Collected</dt><dd className="font-semibold tabular-nums">{inr(h.collected)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-500">Submitted</dt><dd className="font-semibold tabular-nums">{inr(h.submitted)}</dd></div>
                <div className="col-span-2 flex justify-between"><dt className="text-ink-500">Money yet to submit</dt><dd className={`font-bold tabular-nums ${h.pending ? "text-amber-700" : ""}`}>{inr(h.pending)}</dd></div>
              </dl>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link href={`/reports?dham=${h.id}`} className="btn-secondary btn-sm">Reports</Link>
                <Link href={`/closing?dham=${h.id}`} className="btn-secondary btn-sm">Daily Closing</Link>
              </div>
            </li>
          ))}
        </Paged>
        <div className="hidden md:block">
          <PagedTable tableClass="data-table" head={<><tr><th>Dham</th><th className="text-right">Devotees</th><th className="text-right">Reported today</th><th className="text-right">Sales (approved)</th><th className="text-right">Collected</th><th className="text-right">Submitted</th><th className="text-right">Yet to submit</th><th className="text-right">Waiting review</th><th></th></tr></>} pageSize={15} label="Dhams">
            {health.map((h) => (
                  <tr key={h.id}>
                    <td className="font-semibold">{h.name} {!h.isActive && <Badge>Inactive</Badge>}</td>
                    <td className="text-right">{h.devotees}</td>
                    <td className="text-right">{h.reportedToday} / {h.devotees}</td>
                    <td className="text-right tabular-nums">{inr(h.sales)}</td>
                    <td className="text-right tabular-nums">{inr(h.collected)}</td>
                    <td className="text-right tabular-nums">{inr(h.submitted)}</td>
                    <td className={`text-right tabular-nums ${h.pending ? "font-semibold text-amber-700" : ""}`}>{inr(h.pending)}</td>
                    <td className="text-right">{h.awaiting ? <Badge tone="red">{h.awaiting}</Badge> : "—"}</td>
                    <td className="whitespace-nowrap text-right">
                      <Link href={`/reports?dham=${h.id}`} className="btn-secondary btn-sm">Reports</Link>{" "}
                      <Link href={`/closing?dham=${h.id}&date=${addDays(today, 0)}`} className="btn-secondary btn-sm">Closing</Link>
                    </td>
                  </tr>
                ))}
          </PagedTable>
        </div>
      </Card>
    </>
  );
}
