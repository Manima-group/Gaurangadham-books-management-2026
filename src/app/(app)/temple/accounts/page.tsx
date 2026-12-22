import Link from "next/link";
import { redirect } from "next/navigation";
import { requireApproved } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { fmtDate, inr, num, todayIST } from "@/lib/format";
import { templeAccounts, templePayments } from "@/lib/temple-send";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { Paged } from "@/components/paged";
import { DeletePayment, PaymentForm } from "../send-forms";

/** Temple Store Sevak / Chakra Sevak: each Dham's account with the Temple Store, and payments received. */
export default async function TempleAccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireApproved("admin", "manager", "devotee", "temple_store");
  if (!u.isTempleStore) redirect("/dashboard?denied=1");
  const sp = await searchParams;
  const dhamId = sp.dham ? Number(sp.dham) : null;
  const [acc, pays, dhams] = await Promise.all([templeAccounts(dhamId), templePayments(dhamId), activeDhams()]);
  const t = acc.total;
  const show = sp.show === "owing" ? acc.rows.filter((r) => r.balance > 0) : acc.rows;
  const name = dhamId ? dhams.find((d) => d.id === dhamId)?.name : null;
  const base = dhamId ? `/temple/accounts?dham=${dhamId}` : "/temple/accounts";
  return (
    <>
      <PageHeader title={name ? `Temple Store account · ${name}` : "Dham accounts"} crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Temple Store", href: "/temple" }, { label: "Dham accounts" }]}
        doHere="What each Dham took from the Temple Store, gave back and sold, the money due at official prices, and what it has paid."
        next="Money due = official price × copies sold that came from your sends. Record each payment the Dham gives you." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="acct-tiles">
        <StatCard label="Accepted by Dhams" value={num(t.accepted)} href="/temple/dhams?status=done" hint={`Sold ${num(t.sold)} · given back ${num(t.returned)} · still there ${num(t.left)}`} />
        <StatCard label="Money due" value={inr(t.due)} tone="purple" href={base} active={!sp.show} hint="Official price × copies sold" />
        <StatCard label="Paid to Temple Store" value={inr(t.paid)} tone="green" href={`${base}#payments`} hint={`${pays.length} ${pays.length === 1 ? "payment" : "payments"}`} />
        <StatCard label="Balance to collect" value={inr(t.balance)} tone={t.balance > 0 ? "red" : "green"} href={`${base}${dhamId ? "&" : "?"}show=owing`} active={sp.show === "owing"} hint={t.balance > 0 ? "Still to be paid" : "Settled ✓"} />
      </div>
      <Card title="Each Dham" className="mb-4">
        {show.length === 0 ? <EmptyState icon="🛕" title="Nothing here yet.">Accounts appear once a Dham accepts books from the Temple Store.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="data-table" data-testid="acct-table">
              <thead><tr><th>Dham</th><th className="text-right">Accepted</th><th className="text-right">Sold</th><th className="text-right">Given back</th><th className="text-right">Still at Dham</th><th className="text-right">Due</th><th className="text-right">Paid</th><th className="text-right">Balance</th></tr></thead>
              <tbody>{show.map((r) => (
                <tr key={r.dhamId} data-testid={`acct-${r.dhamId}`}>
                  <td className="font-medium"><Link href={`/temple/accounts?dham=${r.dhamId}`} className="hover:underline">{r.dham}</Link></td>
                  <td className="text-right tabular-nums">{num(r.accepted)}</td>
                  <td className="text-right tabular-nums">{num(r.sold)}</td>
                  <td className="text-right tabular-nums">{num(r.returned)}{r.returning ? <span className="block text-xs text-amber-700">+{num(r.returning)} on the way</span> : null}</td>
                  <td className="text-right tabular-nums">{num(r.left)}</td>
                  <td className="text-right tabular-nums">{inr(r.due)}</td>
                  <td className="text-right tabular-nums">{inr(r.paid)}</td>
                  <td className="text-right font-semibold tabular-nums">{r.balance > 0 ? <span className="text-red-700">{inr(r.balance)}</span> : <Badge tone="green">{r.balance < 0 ? `${inr(-r.balance)} extra` : "Settled ✓"}</Badge>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
      {!u.readOnly && (
        <Card title="Record a payment from a Dham" className="mb-4">
          <PaymentForm dhams={dhams} today={todayIST()} dhamId={dhamId ?? undefined} />
        </Card>
      )}
      <Card title="Payments received" id="payments">
        {pays.length === 0 ? <p className="text-sm text-ink-500">No payments yet.</p> : (
          <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="payments" testId="payments">
            {pays.map(({ p, dham, by }) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 text-sm"><p className="font-semibold">{dham} · {inr(p.cashPaise + p.upiPaise)}</p>
                  <p className="text-xs text-ink-500">{fmtDate(p.payDate)}{p.cashPaise ? ` · cash ${inr(p.cashPaise)}` : ""}{p.upiPaise ? ` · UPI ${inr(p.upiPaise)}${p.upiRef ? ` (${p.upiRef})` : ""}` : ""}{p.note ? ` · ${p.note}` : ""} · by {by ?? "—"}</p></div>
                {!u.readOnly && <DeletePayment id={p.id} />}
              </li>
            ))}
          </Paged>
        )}
      </Card>
    </>
  );
}
