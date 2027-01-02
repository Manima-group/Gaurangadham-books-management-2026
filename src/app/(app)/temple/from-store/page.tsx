import { redirect } from "next/navigation";
import { requireApproved } from "@/lib/session";
import { fmtDate, inr, num } from "@/lib/format";
import { refTsd, SEND_STATUS, templeAccounts, templeSends } from "@/lib/temple-send";
import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { Paged } from "@/components/paged";
import { AcceptSendForm } from "../send-forms";
import { earlierFree } from "@/lib/temple-match";

/** Dham Sector Sevak: books the Temple Store Sevak sent to the Dham — count and accept. */
export default async function FromTempleStorePage() {
  const u = await requireApproved("manager", "admin");
  if (u.role === "manager" && !u.dhamId) redirect("/dashboard?denied=1");
  const dhamId = u.role === "manager" ? u.dhamId : null;
  const [all, acc] = await Promise.all([templeSends({ dhamId }), templeAccounts(dhamId)]);
  const a = acc.total;
  const waiting = all.filter((x) => x.status === "on_the_way");
  const past = all.filter((x) => x.status !== "on_the_way" && x.status !== "cancelled");
  // Earlier entries (typed by the Sector Sevak) per Dham, shown on the accept form. Shared between sends of one Dham, oldest send first.
  const free = new Map<number, Map<number, number>>();
  for (const id of new Set(waiting.map((x) => x.dhamId))) free.set(id, await earlierFree(id));
  const earlierFor = new Map<number, Map<number, number>>();
  for (const x of [...waiting].sort((a, b) => a.sendDate.localeCompare(b.sendDate) || a.id - b.id)) {
    const f = free.get(x.dhamId)!, m = new Map<number, number>();
    for (const l of x.lines) { const q = Math.min(f.get(l.bookId) ?? 0, l.qtySent); if (q) { m.set(l.bookId, q); f.set(l.bookId, (f.get(l.bookId) ?? 0) - q); } }
    earlierFor.set(x.id, m);
  }
  return (
    <>
      <PageHeader title="Books from Temple Store" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Books from Temple Store" }]}
        doHere="The Temple Store Sevak records the books given to your Dham. Count what arrived and accept — the books are added to your Dham's stock then."
        next="Accepted books show as “Temple Store” books, dated on the Temple Store Sevak's date." />
      <p className="mb-4 text-sm"><Link href="/temple/tally" className="font-semibold text-brand-700 underline" data-testid="tally-link">Tally with the Temple Store →</Link> <span className="text-ink-500">compare what the Temple Store sent with what your Dham has.</span></p>
      <p className="mb-4"><Link href="/stock/received?source=temple" className="btn-secondary btn-sm" data-testid="received-link">📥 Every installment received (Excel / PDF)</Link></p>
      {(a.accepted > 0 || a.due > 0) && (
        <Card title="Our account with the Temple Store" className="mb-4" subtitle="Money due = official price × copies sold that came from Temple Store sends.">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4" data-testid="dham-temple-account">
            <div><dt className="text-ink-500">Accepted</dt><dd className="font-bold">{num(a.accepted)}</dd></div>
            <div><dt className="text-ink-500">Sold · given back</dt><dd className="font-bold">{num(a.sold)} · {num(a.returned)}</dd></div>
            <div><dt className="text-ink-500">Due · paid</dt><dd className="font-bold">{inr(a.due)} · {inr(a.paid)}</dd></div>
            <div><dt className="text-ink-500">Balance to pay</dt><dd className={`font-bold ${a.balance > 0 ? "text-red-700" : "text-emerald-700"}`}>{a.balance > 0 ? inr(a.balance) : "Settled ✓"}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-ink-500">To give books back to the Temple Store, use <Link href="/returns" className="font-semibold text-brand-700 underline">End of Drive Returns</Link> → Temple Store. The Temple Store Sevak confirms what arrives.</p>
        </Card>
      )}
      <Card title={`To accept · ${waiting.length}`} className="mb-4">
        {waiting.length === 0 ? <p className="text-sm text-ink-500">Nothing waiting from the Temple Store.</p> : (
          <ul className="divide-y divide-stone-100">
            {waiting.map((x) => (
              <li key={x.id} className="py-3" data-testid={`waiting-${x.id}`}>
                <p className="font-semibold">{refTsd(x.id)} <span className="text-sm font-normal text-ink-500">· {fmtDate(x.sendDate)}{x.place ? ` · ${x.place}` : ""}{dhamId == null ? ` · ${x.dham}` : ""} · sent by {x.by ?? "Temple Store"}</span></p>
                <p className="mb-2 text-sm text-ink-700">{num(x.sent)} books · {inr(x.value)}</p>
                {!u.readOnly && <AcceptSendForm id={x.id} lines={x.lines.map((l) => ({ bookId: l.bookId, title: l.title, language: l.language, sent: l.qtySent, earlier: earlierFor.get(x.id)?.get(l.bookId) ?? 0 }))} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Accepted">
        {past.length === 0 ? <EmptyState icon="🛕" title="Nothing accepted yet." /> : (
          <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="sends">
            {past.map((x) => (
              <li key={x.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{refTsd(x.id)} <span className="text-sm font-normal text-ink-500">· {fmtDate(x.sendDate)}{dhamId == null ? ` · ${x.dham}` : ""}</span></p>
                  <Badge tone={SEND_STATUS[x.status].tone}>{SEND_STATUS[x.status].label}</Badge>
                </div>
                <p className="text-sm text-ink-700">Sent {num(x.sent)} · Accepted <b>{num(x.received)}</b> · {inr(x.acceptedValue)}</p>
                {x.lines.some((l) => l.qtyMatched) && <p className="text-xs text-sky-800">{num(x.lines.reduce((a, l) => a + l.qtyMatched, 0))} of these were already in the Dham from earlier entries (matched, not added again).</p>}
              </li>
            ))}
          </Paged>
        )}
      </Card>
    </>
  );
}
