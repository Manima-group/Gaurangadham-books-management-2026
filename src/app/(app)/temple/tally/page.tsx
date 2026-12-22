import Link from "next/link";
import { redirect } from "next/navigation";
import { requireApproved } from "@/lib/session";
import { num } from "@/lib/format";
import { activeDhams } from "@/lib/lookups";
import { tallyByDham, tallyState, templeTally, type TallyRow, type TallyState } from "@/lib/temple-match";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { Paged } from "@/components/paged";
import { withQuery } from "@/components/tabs";

const STATE: Record<TallyState, { label: string; tone: "green" | "amber" | "red" }> = {
  ok: { label: "Tallied ✓", tone: "green" },
  way: { label: "Waiting for the Dham to accept", tone: "amber" },
  check: { label: "Needs a check", tone: "red" },
};

function why(r: Pick<TallyRow, "waiting" | "short" | "unmatched">) {
  const out: string[] = [];
  if (r.unmatched) out.push(`${num(r.unmatched)} typed in by the Dham earlier match no Temple Store record`);
  if (r.short) out.push(`${num(r.short)} sent but not accepted (the Dham counted fewer)`);
  if (r.waiting) out.push(`${num(r.waiting)} waiting for the Dham to accept`);
  return out;
}

/**
 * Tally: the Temple Store's records next to what each Dham has from the Temple Store.
 * Temple Store Sevak and Chakra Sevak see every Dham; a Sector Sevak sees their own.
 */
export default async function TempleTallyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireApproved("admin", "manager", "devotee", "temple_store");
  const all = u.role === "admin" || u.isTempleStore;
  if (!all && !(u.role === "manager" && u.dhamId)) redirect("/dashboard?denied=1");
  const sp = await searchParams;
  const dhamId = all ? (sp.dham ? Number(sp.dham) : null) : u.dhamId!;
  const show = ["ok", "way", "check", "unmatched"].includes(sp.show ?? "") ? sp.show! : undefined;
  const [rows, dhams] = await Promise.all([templeTally(dhamId), all ? activeDhams() : Promise.resolve([])]);
  const by = tallyByDham(rows);
  const count = (s: TallyState) => by.filter((d) => d.state === s).length;
  const unmatched = by.reduce((a, d) => a + d.unmatched, 0);
  const list = show === "unmatched" ? by.filter((d) => d.unmatched > 0) : show ? by.filter((d) => d.state === show) : by;
  const t = list.reduce((a, d) => ({ sent: a.sent + d.sent, accepted: a.accepted + d.accepted, matched: a.matched + d.matched, added: a.added + d.added, earlier: a.earlier + d.earlier, unmatched: a.unmatched + d.unmatched }),
    { sent: 0, accepted: 0, matched: 0, added: 0, earlier: 0, unmatched: 0 });
  const q = (extra: Record<string, string | undefined>) => withQuery("/temple/tally", { dham: all ? sp.dham : undefined, ...extra });
  const home = u.isTempleStore ? { label: "Temple Store", href: "/temple" } : u.role === "manager" ? { label: "Books from Temple Store", href: "/temple/from-store" } : { label: "Temple Store → Dhams", href: "/temple/dhams" };
  return (
    <>
      <PageHeader title="Tally with the Temple Store" crumbs={[{ label: "Home", href: "/dashboard" }, home, { label: "Tally" }]}
        doHere="What the Temple Store Sevak recorded, next to what each Dham has. Books a Sector Sevak typed in earlier are matched to the Temple Store's records (any date), so nothing is counted twice."
        next={u.isTempleStore ? "If a Dham typed in books you have no record of, add that send (type it, or import from Excel). The Dham accepts it and it matches." : "If something here is not matched, ask the Temple Store Sevak to record that send. When you accept it, it matches your earlier entry."} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="tally-tiles">
        <StatCard label={dhamId == null ? "Dhams tallied" : "Tallied"} value={num(count("ok"))} tone="green" href={q({ show: show === "ok" ? undefined : "ok" })} active={show === "ok"} hint={dhamId == null ? `of ${by.length} Dhams` : "Everything matches"} />
        <StatCard label="Needs a check" value={num(count("check"))} tone={count("check") ? "red" : "gray"} href={q({ show: show === "check" ? undefined : "check" })} active={show === "check"} hint="Not matched or counted fewer" />
        <StatCard label="Waiting to accept" value={num(count("way"))} tone={count("way") ? "amber" : "gray"} href={q({ show: show === "way" ? undefined : "way" })} active={show === "way"} hint="Sent, Dham hasn't accepted" />
        <StatCard label="Earlier entries not matched" value={num(unmatched)} tone={unmatched ? "red" : "gray"} href={q({ show: show === "unmatched" ? undefined : "unmatched" })} active={show === "unmatched"} hint="Copies typed by Dhams, no Temple Store record" />
      </div>
      {all && (
        <form action="/temple/tally" className="mb-4 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">Dham
            <select name="dham" defaultValue={sp.dham ?? ""} className="field-input py-2 text-sm font-normal">
              <option value="">All Dhams</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></label>
          {show && <input type="hidden" name="show" value={show} />}
          <button className="btn-secondary btn-sm">Show</button>
        </form>
      )}
      {list.length > 0 && (
        <p className="mb-3 text-sm text-ink-700" data-testid="tally-sum">
          {show ? "Shown: " : ""}Temple Store sent <b>{num(t.sent)}</b> · Dhams accepted <b>{num(t.accepted)}</b> (<b>{num(t.matched)}</b> matched to earlier entries + <b>{num(t.added)}</b> added) · earlier entries <b>{num(t.earlier)}</b>, not matched <b className={t.unmatched ? "text-red-700" : ""}>{num(t.unmatched)}</b>
        </p>
      )}
      {list.length === 0 ? (
        <Card><EmptyState icon="🛕" title={show ? "Nothing in this group." : "Nothing to tally yet."}>{show ? <Link href={q({ show: undefined })} className="font-semibold text-brand-700 underline">Show all</Link> : "Sends from the Temple Store and Temple Store books typed in by Dhams show here."}</EmptyState></Card>
      ) : (
        <Paged className="space-y-4" pageSize={8} label="Dhams" testId="tally-dhams">
          {list.map((d) => (
            <Card key={d.dhamId} title={d.dham} id={`tally-${d.dhamId}`}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge tone={STATE[d.state].tone}>{STATE[d.state].label}</Badge>
                {why(d).map((w) => <span key={w} className="text-xs text-ink-600">{w}</span>)}
              </div>
              <ul className="divide-y divide-stone-100 md:hidden">
                {d.books.map((r) => {
                  const st = STATE[tallyState(r)];
                  return (
                    <li key={r.bookId} className="py-2.5 text-sm" data-testid={`tally-m-${d.dhamId}-${r.bookId}`}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{r.title} <span className="font-normal text-ink-500">({r.language})</span></p>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <p className="text-ink-700">Temple Store sent <b>{num(r.sent)}</b> · Dham accepted <b>{num(r.accepted)}</b>{r.accepted ? <> ({num(r.matched)} matched + {num(r.added)} added)</> : null}</p>
                      <p className="text-ink-700">Dham typed in earlier <b>{num(r.earlier)}</b> · not matched <b className={r.unmatched ? "text-red-700" : ""}>{num(r.unmatched)}</b></p>
                      {why(r).length > 0 && <p className="text-xs text-ink-500">{why(r).join(" · ")}</p>}
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="data-table" data-testid={`tally-table-${d.dhamId}`}>
                  <thead><tr>
                    <th>Book</th><th className="text-right">Temple Store sent</th><th className="text-right">Dham accepted</th>
                    <th className="text-right">· matched to earlier</th><th className="text-right">· added</th>
                    <th className="text-right">Dham typed in earlier</th><th className="text-right">Not matched</th><th>Status</th>
                  </tr></thead>
                  <tbody>{d.books.map((r) => {
                    const st = STATE[tallyState(r)];
                    return (
                      <tr key={r.bookId} data-testid={`tally-${d.dhamId}-${r.bookId}`}>
                        <td className="font-medium">{r.title} <span className="text-ink-500">({r.language})</span></td>
                        <td className="text-right tabular-nums">{num(r.sent)}{r.waiting ? <span className="block text-xs text-amber-800">{num(r.waiting)} waiting</span> : null}</td>
                        <td className="text-right tabular-nums font-semibold">{num(r.accepted)}{r.short ? <span className="block text-xs text-red-700">{num(r.short)} fewer</span> : null}</td>
                        <td className="text-right tabular-nums">{num(r.matched)}</td>
                        <td className="text-right tabular-nums">{num(r.added)}</td>
                        <td className="text-right tabular-nums">{num(r.earlier)}</td>
                        <td className={`text-right tabular-nums font-semibold ${r.unmatched ? "text-red-700" : "text-ink-400"}`}>{num(r.unmatched)}</td>
                        <td><Badge tone={st.tone}>{st.label}</Badge></td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            </Card>
          ))}
        </Paged>
      )}
    </>
  );
}
