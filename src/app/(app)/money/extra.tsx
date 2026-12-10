import { PagedTable } from "@/components/paged";
import Link from "next/link";
import { inr } from "@/lib/format";
import { Card, EmptyState, HelpTip } from "@/components/ui";
import type { extraMoney } from "@/lib/extra-money";

type Data = Awaited<ReturnType<typeof extraMoney>>;

/** Extra money collected above book value — per Dham (Chakra Sevak) and per devotee. */
export function ExtraMoneyCard({ data, showDham }: { data: Data; showDham: boolean }) {
  const { total, byDham, rows } = data;
  return (
    <Card
      id="extra"
      title="Extra money collected"
      subtitle={<>Money collected above the book value — e.g. donations<HelpTip>Worked out from each daily report: money collected − value of books sold. “Short” is when less was collected than the book value. The reason is in each report's Note.</HelpTip></>}
      className="mt-4"
    >
      <div className="mb-4 grid grid-cols-3 gap-2 text-center" data-testid="extra-summary">
        <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-ink-500">Extra collected</p><p className="font-display text-xl font-extrabold tabular-nums text-emerald-800" data-testid="extra-total">{inr(total.extra)}</p></div>
        <div className="rounded-xl bg-stone-50 p-3"><p className="text-xs text-ink-500">Devotees with extra</p><p className="font-display text-xl font-extrabold tabular-nums">{total.people}</p></div>
        <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-ink-500">Short (less than value)</p><p className="font-display text-xl font-extrabold tabular-nums text-amber-800">{inr(total.short)}</p></div>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="🙏" title="No extra money yet.">When a devotee collects more than the book value, it shows here.</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          {showDham && (
            <div className="lg:col-span-2">
              <p className="mb-2 text-sm font-semibold text-ink-700">By Dham</p>
              <table className="w-full text-sm" data-testid="extra-by-dham">
                <thead><tr className="text-left text-xs text-ink-500"><th className="py-1">Dham</th><th className="py-1 text-right">Extra</th><th className="py-1 text-right">Short</th></tr></thead>
                <tbody className="divide-y divide-stone-100">
                  {byDham.map((d) => (
                    <tr key={d.dhamId}>
                      <td className="py-2"><Link href={`/money?dham=${d.dhamId}#extra`} className="font-medium hover:underline">{d.dham}</Link></td>
                      <td className="py-2 text-right font-semibold tabular-nums text-emerald-800">{inr(d.extra)}</td>
                      <td className="py-2 text-right tabular-nums text-amber-800">{d.short ? inr(d.short) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className={showDham ? "lg:col-span-3" : "lg:col-span-5"}>
            <p className="mb-2 text-sm font-semibold text-ink-700">By devotee</p>
            <PagedTable tableClass="w-full text-sm" bodyClass="divide-y divide-stone-100" testId="extra-by-devotee" head={<><tr className="text-left text-xs text-ink-500"><th className="py-1">Devotee</th>{showDham && <th className="py-1">Dham</th>}<th className="py-1 text-right">Extra</th><th className="py-1 text-right">Days</th><th className="py-1 text-right">Short</th></tr></>} pageSize={10} label="devotees">
              {rows.map((r) => (
                  <tr key={`${r.id}-${r.dhamId}`}>
                    <td className="py-2"><Link href={`/reports?devotee=${r.id}`} className="font-medium hover:underline">{r.name}</Link></td>
                    {showDham && <td className="py-2 text-ink-500">{r.dham}</td>}
                    <td className="py-2 text-right font-semibold tabular-nums text-emerald-800">{r.extra ? inr(r.extra) : "—"}</td>
                    <td className="py-2 text-right tabular-nums text-ink-500">{r.days || "—"}</td>
                    <td className="py-2 text-right tabular-nums text-amber-800">{r.short ? inr(r.short) : "—"}</td>
                  </tr>
                ))}
            </PagedTable>
          </div>
        </div>
      )}
    </Card>
  );
}
