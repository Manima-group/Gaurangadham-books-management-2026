import Link from "next/link";
import type { Consignment } from "@/lib/availability";
import { fmtDate, num } from "@/lib/format";
import { Badge, Card } from "@/components/ui";

const WAY: Record<Consignment["kind"], { label: string; tone: "amber" | "blue" | "purple"; who: (to: string, from: string) => string; open: string }> = {
  central: { label: "Central → Dham", tone: "amber", who: (to) => `${to}'s Sector Sevak confirms it in “Books from Central”.`, open: "Open in Central Store" },
  dham: { label: "Dham → Dham", tone: "blue", who: (to) => `${to} confirms it on the Books Transfer.`, open: "Open the transfer" },
  returns: { label: "Return to Central", tone: "purple", who: (_to, from) => `The Central Store confirms it in “End of Drive Returns” (sent by ${from}).`, open: "Open End of Drive Returns" },
};

/** Every "on the way" batch with its books, sender, dates and who has to confirm it. */
export function OnTheWayList({ ways, dhamName, bookId, title, more }: { ways: Consignment[]; dhamName: Map<number, string>; bookId?: number | null; title?: string; more?: React.ReactNode }) {
  const n = (id: number | null) => (id == null ? "Central Store" : dhamName.get(id) ?? "Dham");
  const copies = ways.reduce((a, w) => a + (bookId ? w.lines.filter((l) => l.bookId === bookId).reduce((b, l) => b + l.qty, 0) : w.qty), 0);
  return (
    <div id="on-the-way" className="scroll-mt-20">
      <Card
        title={title ?? `On the way right now — ${num(copies)} copies in ${num(ways.length)} ${ways.length === 1 ? "batch" : "batches"}`}
        subtitle="Sent but not yet confirmed. These copies are not on any shelf until the receiver confirms what arrived."
        actions={more}
      >
        {ways.length === 0 ? (
          <p className="text-sm text-ink-500">Nothing is on the way.</p>
        ) : (
          <ul className="space-y-3" data-testid="on-the-way">
            {ways.map((w) => (
              <li key={w.holder} className="rounded-xl border border-stone-200/80 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink-900">
                      {w.ref} · {n(w.fromDhamId)} → {n(w.toDhamId)} <Badge tone={WAY[w.kind].tone}>{WAY[w.kind].label}</Badge>
                    </p>
                    <p className="text-xs text-ink-500">
                      {w.sentAt ? `Sent ${fmtDate(w.sentAt)}` : "Sent"}{w.sentBy ? ` by ${w.sentBy}` : ""}. {WAY[w.kind].who(n(w.toDhamId), n(w.fromDhamId))}
                    </p>
                  </div>
                  <p className="text-right"><span className="font-display text-xl font-extrabold tabular-nums text-amber-700">{num(w.qty)}</span><span className="block text-[11px] text-ink-500">copies</span></p>
                </div>
                <table className="mt-2 w-full text-sm">
                  <tbody className="divide-y divide-stone-100">
                    {w.lines.map((l) => (
                      <tr key={l.bookId} className={bookId === l.bookId ? "bg-amber-50 font-semibold" : ""}>
                        <td className="py-1.5 pr-3">{l.title} <span className="text-ink-500">({l.language})</span></td>
                        <td className="py-1.5 text-right tabular-nums">{num(l.qty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Link href={w.href} className="tap mt-2 inline-block text-sm font-semibold text-brand-700 hover:underline">{WAY[w.kind].open} →</Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
