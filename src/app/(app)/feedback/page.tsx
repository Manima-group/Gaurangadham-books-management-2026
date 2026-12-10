import { Paged } from "@/components/paged";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { feedbackRows, feedbackSummary, roleName } from "@/lib/feedback-report";
import { fmtDate, num } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { ChipLinks } from "@/components/chips";
import { DownloadReport } from "@/components/download";
import { FeedbackSwitch } from "./switch";

const starText = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ stars?: string }> }) {
  await requireUser("admin");
  const sp = await searchParams;
  const stars = [1, 2, 3, 4, 5].includes(Number(sp.stars)) ? Number(sp.stars) : undefined;
  const [[org], s, rows] = await Promise.all([db.select().from(schema.organization).limit(1), feedbackSummary(), feedbackRows(stars)]);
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
