import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { activeDhams } from "@/lib/lookups";
import { fmtDate, inr, num, todayIST } from "@/lib/format";
import { refTv, templeSettings, totals, visits, VISIT_STATUS, type VisitRow } from "@/lib/temple";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { Paged } from "@/components/paged";
import { withQuery } from "@/components/tabs";
import { CancelVisit, ConfirmVisit, SettleForm, TakeForm, TempleSwitch } from "./forms";

/**
 * Temple sale ("At the temple"). Who sees what:
 *  - person with Temple sale (app + Dham + own switch ON): start / settle their visit, see their visits;
 *  - Sector Sevak of a Dham with Temple sale ON: the Dham's visits (and can record for a person of the Dham);
 *  - Temple Store Sevak / Chakra Sevak: every visit, confirms settled ones; Chakra Sevak also the app switches.
 */
export default async function TemplePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("admin", "manager", "devotee");
  const sp = await searchParams;
  const store = u.isTempleStore && (u.templeOn || u.role === "admin");
  if (!(u.role === "admin" || store || u.templeSale || (u.role === "manager" && u.templeDham))) redirect("/dashboard?denied=1");
  const s = await templeSettings();
  const status = ["open", "settled", "confirmed", "cancelled", "unsettled", "done"].includes(sp.status ?? "") ? sp.status : undefined;
  const dhamId = store ? (sp.dham ? Number(sp.dham) : null) : u.role === "manager" ? u.dhamId : null;
  const scope = store || u.role === "manager" ? { dhamId } : { devoteeId: u.id };
  const [all, mine, books, dhams, people] = await Promise.all([
    visits({ ...scope, from: sp.from, to: sp.to }),
    u.templeSale ? visits({ devoteeId: u.id, status: "open" }) : Promise.resolve([] as VisitRow[]),
    u.templeSale ? db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language, price: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true)).orderBy(asc(schema.book.title), asc(schema.book.language)) : Promise.resolve([]),
    store ? activeDhams() : Promise.resolve([]),
    u.role === "manager" && u.templeSale
      ? db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user)
          .where(and(eq(schema.user.dhamId, u.dhamId!), eq(schema.user.isActive, true), eq(schema.user.canTempleSale, true), inArray(schema.user.role, ["devotee", "manager"])))
          .orderBy(asc(schema.user.name))
      : Promise.resolve([]),
  ]);
  const t = totals(all);
  const list = status === "done" ? all.filter((v) => v.status === "settled" || v.status === "confirmed") : status === "unsettled" ? all.filter((v) => v.status === "open" || v.status === "settled") : status ? all.filter((v) => v.status === status) : all;
  const open = mine[0];
  const q = (extra: Record<string, string | undefined>) => withQuery("/temple", { dham: sp.dham, from: sp.from, to: sp.to, ...extra });
  const others = people.filter((p) => p.id !== u.id);
  const today = todayIST();

  return (
    <>
      <PageHeader
        title={store && !u.templeSale ? "Temple counter" : "Temple sale"}
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Temple sale" }]}
        doHere={u.templeSale ? "Take books from the Temple Store, sell them at the temple, then give back what is left and settle the money there." : "Books taken from the Temple Store, sold at the temple and settled there. Counted under each person and their Dham as “At the temple”."}
        next={store ? "When a person settles, check the books given back and the money, then confirm." : "Temple sale money is settled at the temple. It is not part of money to submit to the Sector Sevak."}
      />

      {u.role === "admin" && !u.readOnly && (
        <Card title="Temple sale switches" className="mb-4" subtitle="Temple sale shows for a person only when this, their Dham's switch (Dham Settings) and their own switch (Sevaks & Devotees) are all ON.">
          <ul className="divide-y divide-stone-100">
            <TempleSwitch which="enabled" on={s.on} label="Temple sale in the app" help={s.on ? "Turned on. Now turn it on per Dham in Dham Settings and per person in Sevaks & Devotees." : "Hidden everywhere. Nothing else in the app changes."} />
            <TempleSwitch which="same_day" on={s.sameDay} label="Must be settled the same day" help={s.sameDay ? "A visit not settled by the end of the day is overdue, and the person can't start a new one until it is settled." : "A visit may stay open; the person and their Sector Sevak are reminded each day."} />
          </ul>
        </Card>
      )}

      {u.templeSale && (open ? (
        <Card title={`Open Temple sale · ${refTv(open.id)}`} subtitle={`${fmtDate(open.visitDate)} · ${num(open.taken)} books taken`} className="mb-4">
          {open.overdue && (
            <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 ring-1 ring-red-200" data-testid="visit-overdue">
              {s.sameDay ? "Overdue: this should have been settled on " + fmtDate(open.visitDate) + ". Settle it now." : "Still open since " + fmtDate(open.visitDate) + "."}
            </p>
          )}
          {open.note && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Sent back by the Temple Store: “{open.note}”. Please settle again.</p>}
          <SettleForm visitId={open.id} lines={open.lines.map((l) => ({ id: l.id, title: l.title, language: l.language, takenQty: l.takenQty, pricePaise: l.pricePaise }))} />
          <div className="mt-3"><CancelVisit visitId={open.id} /></div>
        </Card>
      ) : (
        <Card title="Start a Temple sale" subtitle={s.sameDay ? "Settle it the same day." : undefined} className="mb-4">
          <TakeForm books={books} people={others.length ? others : undefined} sameDay={s.sameDay} />
        </Card>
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
          <EmptyState icon="🛕" title="No Temple sales here yet.">{u.templeSale ? "Start one above when you take books from the Temple Store." : "They show here once people record them."}</EmptyState>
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
