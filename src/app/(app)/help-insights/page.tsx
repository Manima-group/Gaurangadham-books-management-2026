import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/lib/session";
import { ALL_TOPICS } from "@/lib/help/topics";
import { num } from "@/lib/format";
import { Alert, Card, EmptyState, HBar, PageHeader, StatCard } from "@/components/ui";
import { ChipLinks } from "@/components/chips";

/** Chakra Sevak: what people ask the help chat. Totals only: the log keeps no user, so nobody's questions can be traced. */
const ROLE_NAME: Record<string, string> = { devotee: "Devotees", manager: "Sector Sevaks", admin: "Chakra Sevaks", contact: "Contact Sevaks", viewer: "Darshan Sevaks" };
const roleName = (r: string) => (ROLE_NAME[r.split("+")[0]] ?? r) + (r.includes("+central") ? " (Central Store)" : "");

export default async function HelpInsightsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  await requireUser("admin");
  const sp = await searchParams;
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 7;
  const since = sql`now() - make_interval(days => ${days})`;
  const q = async <T,>(s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as T[];
  let data: null | { kinds: { kind: string; n: number }[]; topics: { topic_id: string; n: number }[]; words: { words: string; n: number }[]; roles: { role: string; n: number }[] } = null;
  try {
    const [kinds, topics, words, roles] = await Promise.all([
      q<{ kind: string; n: number }>(sql`select kind, count(*)::int as n from help_log where created_at >= ${since} group by kind`),
      q<{ topic_id: string; n: number }>(sql`select topic_id, count(*)::int as n from help_log where created_at >= ${since} and kind = 'topic' and topic_id is not null group by topic_id order by n desc limit 15`),
      q<{ words: string; n: number }>(sql`select lower(words) as words, count(*)::int as n from help_log where created_at >= ${since} and kind = 'unmatched' and words is not null group by 1 order by n desc, 1 limit 30`),
      q<{ role: string; n: number }>(sql`select role, count(*)::int as n from help_log where created_at >= ${since} and kind = 'open' group by role order by n desc`),
    ]);
    data = { kinds, topics, words, roles };
  } catch {
    data = null; // table not created yet
  }
  const k = (name: string) => Number(data?.kinds.find((x) => x.kind === name)?.n ?? 0);
  const asked = k("topic") + k("unmatched");
  const answered = asked ? Math.round((k("topic") / asked) * 100) : 0;
  const rated = k("helpful") + k("unhelpful");
  const title = new Map(ALL_TOPICS.map((t) => [t.id, t.t]));
  const maxT = Math.max(1, ...(data?.topics.map((t) => Number(t.n)) ?? [1]));
  const maxR = Math.max(1, ...(data?.roles.map((t) => Number(t.n)) ?? [1]));

  return (
    <>
      <PageHeader
        title="Help insights"
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Help insights" }]}
        doHere="See what people ask the help chat (Grantha Sahayak) and which questions it did not understand. Totals only: it never records who asked."
        next="Send the 'Not understood' words to the Manima AI-Tech Solutions team so they can add those topics."
      />
      <div className="mb-4">
        <ChipLinks label="Period" items={[7, 30, 90].map((d) => ({ href: `/help-insights?days=${d}`, label: `Last ${d} days`, active: d === days }))} />
      </div>
      {!data ? (
        <Alert tone="amber" title="Help insights are ready but not switched on in the database yet">
          Run <b>docs/help-chat-migration.sql</b> once in the Neon SQL Editor. The help chat already works; only this page stays empty until then.
        </Alert>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon="💬" label="Times the help was opened" value={num(k("open"))} />
            <StatCard icon="✅" label="Questions answered by a topic" value={`${answered}%`} hint={`${num(k("topic"))} of ${num(asked)}`} tone={answered >= 80 ? "green" : "amber"} />
            <StatCard icon="❓" label="Not understood" value={num(k("unmatched"))} tone={k("unmatched") ? "amber" : "gray"} hint="Words listed below" />
            <StatCard icon="👍" label="Found it helpful" value={rated ? `${Math.round((k("helpful") / rated) * 100)}%` : "—"} hint={rated ? `${num(rated)} answers rated` : "No ratings yet"} />
            <StatCard icon="🙋" label="Asked their Sector Sevak" value={num(k("ask"))} />
            <StatCard icon="📞" label="Opened Contact Manima" value={num(k("contact"))} />
            <StatCard icon="⬇️" label="PDF / Excel downloads" value={num(k("download"))} />
            <StatCard icon="🎙️" label="Questions spoken" value={num(k("voice"))} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Most opened topics">
              {data.topics.length ? (
                <div className="space-y-2">{data.topics.map((t) => <HBar key={t.topic_id} label={title.get(t.topic_id) ?? t.topic_id} value={Number(t.n)} max={maxT} format={num} />)}</div>
              ) : <EmptyState icon="💬" title="No topics opened yet" />}
            </Card>
            <Card title="Not understood" subtitle="Words people typed that matched no topic. Numbers are removed.">
              {data.words.length ? (
                <ul className="divide-y divide-stone-100" data-testid="help-unmatched">
                  {data.words.map((w) => (
                    <li key={w.words} className="flex justify-between gap-3 py-2 text-sm"><span className="min-w-0 [overflow-wrap:anywhere]">“{w.words}”</span><b className="shrink-0 tabular-nums">{num(Number(w.n))}×</b></li>
                  ))}
                </ul>
              ) : <EmptyState icon="🙏" title="Everything was understood" />}
            </Card>
            <Card title="Who opens the help">
              {data.roles.length ? (
                <div className="space-y-2">{data.roles.map((r) => <HBar key={r.role} label={roleName(r.role)} value={Number(r.n)} max={maxR} format={num} />)}</div>
              ) : <EmptyState icon="👥" title="No one yet" />}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
