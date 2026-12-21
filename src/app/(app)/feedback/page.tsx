import { Paged } from "@/components/paged";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { feedbackRows, feedbackSummary, roleName } from "@/lib/feedback-report";
import { fmtDate, fmtDateTime, num } from "@/lib/format";
import Link from "next/link";
import { Alert, Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { ChipLinks } from "@/components/chips";
import { DownloadReport } from "@/components/download";
import { FeedbackSwitch } from "./switch";
import { POPUP_FILTERS, inFilter, popupFilter, popupTimeline, popupTimes, popupTotals, popupUsers, type PopupFilter } from "@/lib/feedback-popup";
import { PopupTimeline, PopupUserList, type PopupListRow } from "./popup-list";

const starText = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ stars?: string; show?: string; user?: string }> }) {
  await requireUser("admin");
  const sp = await searchParams;
  const stars = [1, 2, 3, 4, 5].includes(Number(sp.stars)) ? Number(sp.stars) : undefined;
  const show = popupFilter(sp.show);
  const [[org], s, rows, pUsers] = await Promise.all([db.select().from(schema.organization).limit(1), feedbackSummary(), feedbackRows(stars), popupUsers()]);
  const times = pUsers ? await popupTimes() : null;
  const pt = pUsers && times ? popupTotals(pUsers, times) : null;
  const timeline = pUsers && sp.user ? await popupTimeline(sp.user) : null;
  /** Keeps the stars filter; `f` = popup filter, `user` = open someone's story. */
  const link = (f: PopupFilter, user?: string) => {
    const q = new URLSearchParams();
    if (stars) q.set("stars", String(stars));
    if (f !== "all") q.set("show", f);
    if (user) q.set("user", user);
    const qs = q.toString();
    return `/feedback${qs ? `?${qs}` : ""}#popup-users`;
  };
  const short = (d: string | null) => (d ? fmtDate(d).replace(/ \d{4}$/, "") : null);
  const where = (role: string, dham: string | null) => `${roleName(role)}${dham ? ` · ${dham}` : ""}`;
  const listRows: PopupListRow[] = (pUsers ?? []).filter((x) => inFilter(x, show)).map((x) => ({
    id: x.id, name: x.name, where: where(x.role, x.dham), shown: x.shown, ignored: x.ignored, loggedOut: x.loggedOut, first: x.first,
    given: short(x.givenOn), google: short(x.googleOn), lastShown: short(x.lastShown), href: link(show, x.id),
  }));
  const ppl = (n: number) => (n === 1 ? "user" : "users");
  const me = timeline ? pUsers?.find((x) => x.id === timeline.id) : undefined;
  const on = !!org?.feedbackEnabled;
  const max = Math.max(1, ...s.dist.map((d) => d.n));
  return (
    <>
      <PageHeader title="App Feedback" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "App Feedback" }]}
        doHere="See how users rate the app. Every user is asked once — from their 2nd login, and when they log out — while this is ON."
        next="Download the Excel and share it with the Manima AI-Tech Solutions team so they can improve the app." />

      <div className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${on ? "border-brand-200 bg-brand-50" : "border-stone-200 bg-white"}`} data-testid="feedback-switch">
        <div>
          <p className="font-semibold">Ask users for app feedback <Badge tone={on ? "green" : "gray"}>{on ? "ON" : "OFF"}</Badge></p>
          <p className="text-sm text-ink-500">{on ? "Users who have not given feedback see a popup from their 2nd login and when they log out." : "No one is asked. Turn ON when you are ready to collect feedback."}</p>
        </div>
        <FeedbackSwitch on={on} />
      </div>

      {!pt ? (
        <div className="mb-5"><Alert tone="amber" title="Feedback popup tracking is ready but not switched on in the database yet">Run <b>docs/feedback-popup-tracking-migration.sql</b> once in the Neon SQL Editor. Until then the popup works as before and nothing is counted.</Alert></div>
      ) : (
        <section className="mb-6" data-testid="popup-tracking">
          <Card title="Feedback popup tracking" subtitle="How many times the popup was shown, who skipped it, who gave feedback and who opened the Google review. Counting started when this tracking went live; feedback given earlier still counts. Tap a tile to filter the list.">
            <div className="grid grid-cols-2 overflow-hidden rounded-xl text-white md:grid-cols-4" data-testid="popup-funnel">
              {([[pt.users, "users who can be asked", "bg-stone-600"], [pt.saw, "saw the popup", "bg-orange-500"], [pt.gave, "gave feedback", "bg-brand-600"], [pt.google, "opened Google review", "bg-blue-700"]] as const).map(([n, l, bg]) => (
                <div key={l} className={`px-4 py-3 ${bg}`}><b className="block font-display text-2xl tabular-nums">{num(n)}</b><span className="text-[13px] font-medium opacity-90">{l}</span></div>
              ))}
            </div>
          </Card>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6" data-testid="popup-tiles">
            <StatCard icon="📣" label="Popup shown" value={<>{num(pt.shownTimes)} <span className="text-sm font-semibold text-ink-500">times</span></>} hint={`to ${pt.shownUsers} of ${pt.users} users · ${pt.shownLogin} at login, ${pt.shownLogout} at log out`} href={link("shown")} active={show === "shown"} />
            <StatCard icon="🙈" label="Ignored (Maybe later / ×)" value={<>{num(pt.ignoredTimes)} <span className="text-sm font-semibold text-ink-500">times</span></>} hint={`by ${pt.ignoredUsers} ${ppl(pt.ignoredUsers)} (log outs included)`} href={link("ignored")} active={show === "ignored"} />
            <StatCard icon="🚪" tone="red" label="Logged out at first popup" value={<>{num(pt.logoutFirst)} <span className="text-sm font-semibold text-ink-500">{ppl(pt.logoutFirst)}</span></>} hint="tapped “just log out” the very first time" href={link("logout-first")} active={show === "logout-first"} />
            <StatCard icon="💬" tone="green" label="Gave feedback" value={<>{num(pt.gave)} <span className="text-sm font-semibold text-ink-500">{ppl(pt.gave)}</span></>} hint={`${pt.gavePct}% of users who saw it${pt.avgPopupsToGive ? ` · after ${pt.avgPopupsToGive} popups on average` : ""}`} href={link("gave")} active={show === "gave"} />
            <StatCard icon="⭐" tone="blue" label="Opened Google review" value={<>{num(pt.google)} <span className="text-sm font-semibold text-ink-500">{ppl(pt.google)}</span></>} hint="tapped “Review us on Google” (posting is on Google)" href={link("google")} active={show === "google"} />
            <StatCard icon="⏳" label="Not shown yet" value={<>{num(pt.notShown)} <span className="text-sm font-semibold text-ink-500">{ppl(pt.notShown)}</span></>} hint={on ? "no 2nd login or log out since tracking started" : "the popup is OFF"} href={link("not-shown")} active={show === "not-shown"} />
          </div>
          <Card id="popup-users" className="mt-3" title={show === "all" ? "Users and the popup" : `${POPUP_FILTERS[show]} · ${listRows.length}`} subtitle="Newest popup first. Tap a person to see each time they saw it." actions={<DownloadReport kind="feedback-popup" params={{ show: show === "all" ? undefined : show }} label="Download" />}>
            <div className="mb-3">
              <ChipLinks label="Show" items={(["all", "gave", "google", "ignoring", "logout-first", "not-shown"] as const).map((f) => ({ href: link(f), label: `${POPUP_FILTERS[f]} ${num(f === "all" ? pt.users : f === "gave" ? pt.gave : f === "google" ? pt.google : f === "ignoring" ? pt.ignoring : f === "logout-first" ? pt.logoutFirst : pt.notShown)}`, active: show === f }))} />
              {(show === "shown" || show === "ignored") && <p className="mt-2 text-sm text-ink-500">Showing: <b>{POPUP_FILTERS[show]}</b> · <Link href={link("all")} className="font-semibold text-brand-700 underline">show all</Link></p>}
            </div>
            {listRows.length === 0 ? <p className="text-sm text-ink-500">No one here yet.</p> : <PopupUserList rows={listRows} />}
            <p className="mt-3 rounded-xl border border-dashed border-brand-300 bg-brand-50 px-3 py-2 text-xs text-brand-900">🕶️ Anonymous feedback stays anonymous: this list only says <b>Given</b>. Their stars and words show only in “Experiences” below, never next to a name.</p>
          </Card>
          {timeline && (
            <PopupTimeline
              name={timeline.name}
              where={where(timeline.role, timeline.dham)}
              counts={{ shown: me?.shown ?? 0, ignored: me?.ignored ?? 0, loggedOut: me?.loggedOut ?? 0, given: !!me?.givenOn || timeline.events.some((e) => e.kind === "given") }}
              events={timeline.events.map((e) => ({ kind: e.kind, via: e.via, rating: e.rating, when: fmtDateTime(e.at) }))}
              closeHref={link(show)}
            />
          )}
        </section>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon="⭐" label="Average rating" value={s.total ? `${s.avg} / 5` : "—"} tone="amber" />
        <StatCard icon="🙋" label="Users who gave" value={`${num(s.total)} of ${num(s.users)}`} tone="blue" />
        <StatCard icon="🕶️" label="Anonymous" value={num(s.anon)} />
        <StatCard icon="😍" label="Loved it (5★)" value={num(s.dist[0].n)} tone="green" />
      </div>

      {s.total === 0 ? (
        <EmptyState icon="⭐" title="No feedback yet.">{on ? "Feedback appears here as users send it." : "Turn ON the switch above to start asking users."}</EmptyState>
      ) : (
        <>
          <div className="mb-5 grid gap-4 lg:grid-cols-3">
            <Card title="Ratings">
              <ul className="space-y-2" data-testid="rating-bars">
                {s.dist.map((d) => (
                  <li key={d.rating} className="flex items-center gap-2 text-sm">
                    <span className="w-8 font-semibold tabular-nums">{d.rating}★</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-100"><span className="block h-2.5 rounded-full bg-amber-400" style={{ width: `${(d.n / max) * 100}%` }} /></span>
                    <span className="w-8 text-right tabular-nums text-ink-500">{d.n}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="By role">
              <ul className="space-y-1.5 text-sm">{s.byRole.map((r) => <li key={r.role} className="flex justify-between"><span>{roleName(r.role)}</span><span className="tabular-nums"><b>{r.avg}★</b> <span className="text-ink-500">· {r.n}</span></span></li>)}</ul>
              <p className="mt-4 text-sm font-semibold">By Dham</p>
              <ul className="mt-1 space-y-1.5 text-sm">{s.byDham.map((r) => <li key={r.dham} className="flex justify-between"><span>{r.dham}</span><span className="tabular-nums"><b>{r.avg}★</b> <span className="text-ink-500">· {r.n}</span></span></li>)}</ul>
            </Card>
            <Card title="What users tap most">
              {s.tags.length ? <ul className="flex flex-wrap gap-2">{s.tags.map((t) => <li key={t.tag}><Badge tone="amber">{t.tag} · {t.n}</Badge></li>)}</ul> : <p className="text-sm text-ink-500">No tags yet.</p>}
            </Card>
          </div>

          <Card title="Experiences" actions={<DownloadReport kind="feedback" label="Download" />}>
            <div className="mb-3"><ChipLinks label="Stars" items={[{ href: "/feedback", label: "All", active: !stars }, ...[5, 4, 3, 2, 1].map((n) => ({ href: `/feedback?stars=${n}`, label: `${n}★`, active: stars === n }))]} /></div>
            {rows.length === 0 ? <p className="text-sm text-ink-500">No feedback with {stars}★.</p> : (
              <Paged as="ul" className="space-y-2" testId="feedback-list" pageSize={10} label="responses">
                {rows.map((r) => (
                  <li key={r.id} className="rounded-xl border border-stone-200/80 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
                      <span><span className="text-sm text-amber-500">{starText(Number(r.rating))}</span> · {r.anonymous ? "Anonymous" : r.name} · {roleName(r.role)}{r.dham ? ` · ${r.dham}` : ""}</span>
                      <span>{fmtDate(r.date)}</span>
                    </div>
                    {r.tags && <p className="mt-1 text-xs text-brand-800">{r.tags}</p>}
                    {r.comment && <p className="mt-1 whitespace-pre-line text-sm text-ink-900">{r.comment}</p>}
                  </li>
                ))}
              </Paged>
            )}
          </Card>
        </>
      )}
    </>
  );
}
