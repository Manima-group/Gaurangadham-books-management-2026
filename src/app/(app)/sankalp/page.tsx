import { Paged } from "@/components/paged";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { isLocked, leaderboard, openDrives } from "@/lib/sankalp";
import { fmtDate, num } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { ChipLinks } from "@/components/chips";
import { SankalpForm } from "./form";

const MEDAL = ["🥇", "🥈", "🥉"];
const BADGE = { leader: "🏆 Sankalp Leader", purna: "✅ Sankalp Purna", bigbooks: "📚 Most big books" } as const;

export default async function SankalpPage({ searchParams }: { searchParams: Promise<{ drive?: string }> }) {
  const u = await requireUser("manager", "admin");
  const drives = await openDrives();
  if (!drives.length)
    return (<><PageHeader title="Sankalp" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Sankalp" }]} doHere="Each Dham's book commitment for a Distribution Drive." />
      <EmptyState icon="🚩" title="No running or upcoming Distribution Drive.">A Chakra Sevak creates Drives under Distribution Drives.</EmptyState></>);
  const sp = await searchParams;
  const c = drives.find((d) => String(d.id) === sp.drive) ?? drives[0];
  const rows = await leaderboard(c);
  const locked = isLocked(c);
  const mine = u.role === "manager" ? rows.find((r) => r.dhamId === u.dhamId) : null;
  const [existing] = mine ? await db.select().from(schema.dhamSankalp).where(and(eq(schema.dhamSankalp.campaignId, c.id), eq(schema.dhamSankalp.dhamId, mine.dhamId))) : [];
  return (
    <>
      <PageHeader title="Sankalp" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Sankalp" }]}
        doHere="Each Dham commits how many big and small books it will distribute in the Drive. Big book = 2 points, small book = 1 point."
        next="Dhams are ranked by % of their sankalp reached. Only books are shown — no money, no names." />
      {drives.length > 1 && <div className="mb-4"><ChipLinks label="Drive" items={drives.map((d) => ({ href: `/sankalp?drive=${d.id}`, label: d.name, active: d.id === c.id }))} /></div>}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title={`🏆 ${c.name}`} subtitle={`${fmtDate(c.startDate)}${c.endDate ? ` – ${fmtDate(c.endDate)}` : ""} · ${locked ? "Sankalp locked" : "Sankalp open until the Drive starts"}`} className="lg:col-span-3">
          <Paged as="ul" className="space-y-2" testId="leaderboard" pageSize={10} label="devotees">
            {rows.map((r) => {
              const own = u.role === "manager" && r.dhamId === u.dhamId;
              return (
                <li key={r.dhamId} className={`rounded-xl border p-3 ${own ? "border-brand-300 bg-brand-50/40" : "border-stone-200/80"}`} data-testid="sankalp-row">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold">
                      <span className="mr-1">{r.rank ? (MEDAL[r.rank - 1] ?? `#${r.rank}`) : "—"}</span>🛕 {r.name}
                      {own && <Badge tone="green">Your Dham</Badge>}
                    </p>
                    <p className="font-display text-xl font-extrabold tabular-nums text-brand-700">{r.pct == null ? "No sankalp yet" : `${r.pct}%`}</p>
                  </div>
                  {r.pct != null && <div className="mt-1.5 h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full bg-brand-500" style={{ width: `${Math.min(r.pct, 100)}%` }} /></div>}
                  <p className="mt-1.5 text-xs text-ink-500">Big {num(r.big)}/{r.bigTarget ?? "—"} · Small {num(r.small)}/{r.smallTarget ?? "—"} · {num(r.points)} points</p>
                  {r.badges.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{r.badges.map((b) => <Badge key={b} tone="amber">{BADGE[b]}</Badge>)}</p>}
                </li>
              );
            })}
          </Paged>
        </Card>
        <Card title={u.role === "admin" ? "Set or change a sankalp" : "Your Dham's sankalp"} className="lg:col-span-2 lg:self-start">
          {u.role === "manager" && locked ? (
            <p className="text-sm text-ink-700">The Drive has started, so the sankalp is locked{existing ? `: ${existing.bigTarget} big + ${existing.smallTarget} small books` : ""}. Ask the Chakra Sevak if it must change.</p>
          ) : (
            <SankalpForm campaignId={c.id} locked={locked} dhams={u.role === "admin" ? rows.map((r) => ({ id: r.dhamId, name: r.name })) : []} own={mine ? { id: mine.dhamId, big: existing?.bigTarget ?? null, small: existing?.smallTarget ?? null } : null} />
          )}
          {u.role === "admin" && <p className="mt-3 text-xs text-ink-500">Create Drives in <Link href="/drives" className="underline">Distribution Drives</Link>.</p>}
        </Card>
      </div>
    </>
  );
}
