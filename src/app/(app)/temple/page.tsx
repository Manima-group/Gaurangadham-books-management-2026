import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireApproved } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { fmtDate, inr, num, todayIST } from "@/lib/format";
import { refTv, templePeople, templeSettings, totals, visits, VISIT_STATUS, type VisitRow } from "@/lib/temple";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { Paged } from "@/components/paged";
import { withQuery } from "@/components/tabs";
import { CancelVisit, ConfirmVisit, SettlePanel, TakeForm, TempleSwitch } from "./forms";

/**
 * Temple sale ("At the temple"). Who sees what:
 *  - Temple Store Sevak / Chakra Sevak: gives books to a person, takes back what is left and the money (settled in one step);
 *    sees every visit; Chakra Sevak also the app switches;
 *  - person with Temple sale (app + Dham + own switch ON): sees the books given to them and their visits (read only);
 *  - Sector Sevak of a Dham with Temple sale ON: the Dham's visits (read only).
 */
export default async function TemplePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireApproved("admin", "manager", "devotee", "temple_store");
  const sp = await searchParams;
  const store = u.isTempleStore;
  if (!(u.role === "admin" || store || u.templeSale || (u.role === "manager" && u.templeDham))) redirect("/dashboard?denied=1");
  const s = await templeSettings();
  const status = ["open", "settled", "confirmed", "cancelled", "unsettled", "done"].includes(sp.status ?? "") ? sp.status : undefined;
  const dhamId = store ? (sp.dham ? Number(sp.dham) : null) : u.role === "manager" ? u.dhamId : null;
  const scope = store || u.role === "manager" ? { dhamId } : { devoteeId: u.id };
  const give = store && s.on && !u.readOnly;
  const [all, mine, books, dhams, people, withPeople] = await Promise.all([
    visits({ ...scope, from: sp.from, to: sp.to }),
    u.templeSale ? visits({ devoteeId: u.id, status: "open" }) : Promise.resolve([] as VisitRow[]),
    give ? db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language, price: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true)).orderBy(asc(schema.book.title), asc(schema.book.language)) : Promise.resolve([]),
    store ? activeDhams() : Promise.resolve([]),
    give ? templePeople() : Promise.resolve([]),
    store ? visits({ dhamId, status: "open" }) : Promise.resolve([] as VisitRow[]),
  ]);
  const t = totals(all);
  const list = status === "done" ? all.filter((v) => v.status === "settled" || v.status === "confirmed") : status === "unsettled" ? all.filter((v) => v.status === "open" || v.status === "settled") : status ? all.filter((v) => v.status === status) : all;
  const open = mine[0];
  const q = (extra: Record<string, string | undefined>) => withQuery("/temple", { dham: sp.dham, from: sp.from, to: sp.to, ...extra });
  const today = todayIST();

  return (
    <>
      <PageHeader
        title={store ? "Temple Store" : "Temple sale"}
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: store ? "Temple Store" : "Temple sale" }]}
        doHere={store ? "Give books from the Temple Store to a person. When they finish selling at the temple, take back what is left and the money." : "Books the Temple Store Sevak gave you to sell at the temple. Counted under you and your Dham as “At the temple”."}
        next={store ? "Settling counts the sold books under the person and their Dham as “At the temple”." : "Temple sale money is settled with the Temple Store Sevak. It is not part of money to submit to the Sector Sevak."}
      />

      {u.role === "admin" && !u.readOnly && (
        <Card title="Temple sale switches" className="mb-4" subtitle="Temple sale shows for a person only when this, their Dham's switch (Dham Settings) and their own switch (Sevaks & Devotees) are all ON. The Temple Store Sevak is set in Sevaks & Devotees.">
          <ul className="divide-y divide-stone-100">
            <TempleSwitch which="enabled" on={s.on} label="Temple sale in the app" help={s.on ? "Turned on. Now turn it on per Dham in Dham Settings and per person in Sevaks & Devotees." : "Selling at the temple is hidden everywhere. Temple Store → Dhams (sends, returns, accounts, tally) works either way."} />
            <TempleSwitch which="same_day" on={s.sameDay} label="Must be settled the same day" help={s.sameDay ? "Books not settled by the end of the day are overdue, and that person can't get new books until they are settled." : "Books may stay with the person over days; they are shown as still open."} />
          </ul>
        </Card>
      )}

      {give && (
        <Card title="Give books" subtitle={s.sameDay ? "Settle them the same day." : undefined} className="mb-4" id="give">
          {people.length ? <TakeForm books={books} people={people} sameDay={s.sameDay} /> : (
            <EmptyState icon="🛕" title="Nobody can get Temple sale books yet.">Turn Temple sale on for a Dham (Dham Settings) and for the person (Sevaks &amp; Devotees).</EmptyState>
          )}
        </Card>
      )}

      {store && (
        <Card title={`Books with people now · ${withPeople.length}`} subtitle="Take back what is left and the money when they finish." className="mb-4" id="with-people">
          {withPeople.length === 0 ? <p className="text-sm text-ink-500">Nobody has Temple Store books right now.</p> : (
            <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="people">
              {withPeople.map((v) => (
                <li key={v.id} className="py-3" data-testid={`open-${v.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{v.name} <span className="text-sm font-normal text-ink-500">· {v.dham} · {fmtDate(v.visitDate)} · {refTv(v.id)}</span></p>
                    {v.overdue && <Badge tone="red">{s.sameDay ? "Overdue" : "From an earlier day"}</Badge>}
                  </div>
                  <p className="text-sm text-ink-700">{num(v.taken)} books: {v.lines.map((l) => `${l.takenQty} × ${l.title} (${l.language})`).join(" · ")}</p>
                  {v.note && <p className="text-xs text-amber-800">Sent back earlier: “{v.note}”</p>}
                  {!u.readOnly && (
                    <div className="flex flex-wrap items-start gap-3">
                      <SettlePanel visitId={v.id} name={v.name} lines={v.lines.map((l) => ({ id: l.id, title: l.title, language: l.language, takenQty: l.takenQty, pricePaise: l.pricePaise }))} />
                      <div className="mt-2"><CancelVisit visitId={v.id} /></div>
                    </div>
                  )}
                </li>
              ))}
            </Paged>
          )}
        </Card>
      )}

      {u.templeSale && !store && (open ? (
        <Card title="Books given to you at the temple" subtitle={`${fmtDate(open.visitDate)} · ${refTv(open.id)}`} className="mb-4" id="mine">
          {open.overdue && (
            <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 ring-1 ring-red-200" data-testid="visit-overdue">
              {s.sameDay ? "Overdue: this should have been settled on " + fmtDate(open.visitDate) + "." : "Still open since " + fmtDate(open.visitDate) + "."}
            </p>
          )}
          <ul className="divide-y divide-stone-100 text-sm">
            {open.lines.map((l) => <li key={l.id} className="flex justify-between py-1.5"><span>{l.title} <span className="text-ink-500">({l.language})</span></span><b className="tabular-nums">{l.takenQty}</b></li>)}
          </ul>
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
            <b>{num(open.taken)}</b> books. When you finish, give back what is left and the money to the Temple Store Sevak{s.sameDay ? " today" : ""}. They settle it in the app.
          </p>
        </Card>
      ) : (
        <Card className="mb-4"><p className="text-sm text-ink-700">🛕 When the Temple Store Sevak gives you books to sell at the temple, they show here.</p></Card>
      ))}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="temple-tiles">
        <StatCard label="Books taken" value={num(t.taken)} href={q({})} active={!status} hint={`${num(t.visits)} ${t.visits === 1 ? "visit" : "visits"}`} />
        <StatCard label="Sold at the temple" value={num(t.sold)} tone="green" href={q({ status: "done" })} active={status === "done"} hint="Counted as “At the temple”" />
        <StatCard label="Given back" value={num(t.returned)} tone="blue" href={q({ status: "done" })} active={false} hint="To the Temple Store" />
        <StatCard label="Money settled" value={inr(t.money)} tone="purple" href={q({ status: "done" })} active={false} hint="At the temple (not to submit)" />
        <StatCard label="Not settled yet" value={num(t.open + t.toConfirm)} tone={t.overdue ? "red" : t.open + t.toConfirm ? "amber" : "gray"} href={q({ status: "unsettled" })} active={status === "unsettled"}
          hint={t.toConfirm ? `${t.toConfirm} to confirm${t.overdue ? ` · ${t.overdue} overdue` : ""}` : t.overdue ? `${t.overdue} overdue` : "Open or waiting"} />
      </div>

      {store && (
        <form action="/temple" className="mb-4 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">Dham
            <select name="dham" defaultValue={sp.dham ?? ""} className="field-input py-2 text-sm font-normal">
              <option value="">All Dhams</option>{dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">From<input type="date" name="from" defaultValue={sp.from} max={today} className="field-input py-2 text-sm font-normal" /></label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-500">To<input type="date" name="to" defaultValue={sp.to} max={today} className="field-input py-2 text-sm font-normal" /></label>
          {status && <input type="hidden" name="status" value={status} />}
          <button className="btn-secondary btn-sm">Show</button>
          {(sp.dham || sp.from || sp.to) && <Link href={q({ dham: undefined, from: undefined, to: undefined, status })} className="text-sm font-semibold text-brand-700 hover:underline">Clear</Link>}
        </form>
      )}

      <Card title={store || u.role === "manager" ? "Temple sales" : "My Temple sales"}>
        {list.length === 0 ? (
          <EmptyState icon="🛕" title="No Temple sales here yet.">{store ? "Give books above to start one." : "They show here once the Temple Store Sevak gives books."}</EmptyState>
        ) : (
          <Paged as="ul" className="divide-y divide-stone-100" pageSize={10} label="visits" testId="temple-visits">
            {list.map((v) => (
              <li key={v.id} className="py-3" data-testid={`visit-${v.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{store || u.role === "manager" ? v.name : refTv(v.id)}{" "}
                    <span className="text-sm font-normal text-ink-500">· {fmtDate(v.visitDate)}{store || u.role === "manager" ? ` · ${refTv(v.id)}` : ""}{store && dhamId == null ? ` · ${v.dham}` : ""}</span></p>
                  <span className="flex gap-1">{v.overdue && <Badge tone="red">Overdue</Badge>}<Badge tone={VISIT_STATUS[v.status].tone}>{VISIT_STATUS[v.status].label}</Badge></span>
                </div>
                <p className="text-sm text-ink-700">
                  Taken {num(v.taken)}{v.status !== "open" && v.status !== "cancelled" ? <> · Sold <b>{num(v.sold)}</b> · Given back {num(v.returned)} · Settled <b>{inr(v.paid)}</b>{v.donation ? ` (incl. ${inr(v.donation)} donation)` : ""}</> : null}
                </p>
                <p className="text-xs text-ink-500">{v.lines.map((l) => `${v.status === "open" ? l.takenQty : l.soldQty} × ${l.title} (${l.language})`).filter((x) => !x.startsWith("0 ×")).join(" · ")}{v.status === "open" ? " — taken" : v.sold ? " — sold" : ""}</p>
                {store && !u.readOnly && v.status === "settled" && <div className="mt-2"><ConfirmVisit visitId={v.id} /></div>}
              </li>
            ))}
          </Paged>
        )}
      </Card>
    </>
  );
}
