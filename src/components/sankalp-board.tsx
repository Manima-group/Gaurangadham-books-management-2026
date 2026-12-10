import Link from "next/link";
import { leaderboard, openDrives } from "@/lib/sankalp";
import { fmtDate, num, todayIST } from "@/lib/format";

const MEDAL = ["🥇", "🥈", "🥉"];

/**
 * Overview card: every Dham's sankalp progress as bars, for the newest running Drive
 * (or the next upcoming one). Books and % only — no money, no names.
 * `dhamId` highlights the viewer's own Dham (Sector Sevak / devotee).
 */
export async function SankalpBoard({ dhamId, admin = false }: { dhamId?: number | null; admin?: boolean }) {
  const today = todayIST();
  const drives = (await openDrives()).filter((d) => admin || !d.dhamId || d.dhamId === dhamId);
  const c = drives.find((d) => d.startDate <= today) ?? drives[drives.length - 1];
  if (!c) return null;
  const rows = await leaderboard(c);
  if (!rows.some((r) => r.pct != null)) return null;

  const ranked = rows.filter((r) => r.rank);
  const mine = dhamId ? rows.find((r) => r.dhamId === dhamId) : undefined;
  const leader = ranked[0];
  const started = c.startDate <= today;
  let headline: string | null = null;
  if (mine?.rank && leader) {
    headline =
      mine.rank === 1
        ? `Your Dham is #1 of ${ranked.length} 🎉`
        : `Your Dham is #${mine.rank} of ${ranked.length} · ${Math.round((leader.pct! - mine.pct!) * 10) / 10}% behind ${leader.name}`;
  } else if (mine) headline = "Your Dham has no sankalp yet.";

  return (
    <section className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-stone-200/80 sm:p-5" data-testid="overview-sankalp">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">🏆 Sankalp · {c.name}</h2>
        <p className="text-xs text-ink-500">
          {fmtDate(c.startDate)}
          {c.endDate ? ` – ${fmtDate(c.endDate)}` : ""}
          {!started && " · starts soon"}
        </p>
      </div>
      {headline && <p className="mt-1 text-sm font-semibold text-brand-800" data-testid="sankalp-headline">{headline}</p>}
      {admin && leader && (
        <p className="mt-1 text-sm text-ink-700">
          Leading: <b>{leader.name}</b> at {leader.pct}% · {ranked.filter((r) => r.pct! >= 100).length} of {ranked.length} Dhams reached 100%
        </p>
      )}

      <ul className="mt-3 space-y-2.5">
        {rows.map((r) => {
          const own = r.dhamId === dhamId;
          const pct = r.pct ?? 0;
          return (
            <li key={r.dhamId} className={`rounded-xl p-2.5 ${own ? "bg-brand-50 ring-2 ring-brand-400" : ""}`} data-testid="overview-sankalp-row">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere] font-semibold">
                  <span className="mr-1" aria-hidden>{r.rank ? (MEDAL[r.rank - 1] ?? `#${r.rank}`) : "—"}</span>
                  🛕 {r.name}
                  {own && <span className="ml-2 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">Your Dham</span>}
                </span>
                <span className={`shrink-0 font-display font-extrabold tabular-nums ${own ? "text-lg text-brand-700" : "text-ink-900"}`}>
                  {r.pct == null ? <span className="text-xs font-medium text-ink-500">No sankalp</span> : `${r.pct}%`}
                </span>
              </div>
              {r.pct != null && (
                <div
                  className="mt-1.5 h-3 overflow-hidden rounded-full bg-stone-100"
                  role="progressbar"
                  aria-label={`${r.name} sankalp`}
                  aria-valuenow={Math.min(pct, 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`h-3 rounded-full ${pct >= 100 ? "bg-emerald-500" : own ? "bg-brand-600" : "bg-brand-300"}`}
                    style={{ width: `${Math.min(pct, 100)}%` }}
                  />
                </div>
              )}
              <p className="mt-1 text-xs text-ink-500">
                Big {num(r.big)}/{r.bigTarget ?? "—"} · Small {num(r.small)}/{r.smallTarget ?? "—"} · {num(r.points)}/{num(r.target)} points
              </p>
            </li>
          );
        })}
      </ul>
      {drives.length > 1 && admin && (
        <p className="mt-3 text-xs text-ink-500">
          {drives.length - 1} more Drive{drives.length > 2 ? "s" : ""} —{" "}
          <Link href="/sankalp" className="font-semibold text-brand-700 underline">see Sankalp</Link>
        </p>
      )}
    </section>
  );
}
