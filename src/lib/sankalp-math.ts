/** Sankalp scoring (pure, unit-tested). Small book = 1 point, big book = 2 points. */
export type SankalpIn = { dhamId: number; name: string; bigTarget: number | null; smallTarget: number | null; big: number; small: number };
export type SankalpRow = SankalpIn & { target: number; points: number; pct: number | null; rank: number | null; badges: ("leader" | "purna" | "bigbooks")[] };

export const points = (big: number, small: number) => small + 2 * big;

export function rankSankalp(rows: SankalpIn[]): SankalpRow[] {
  const out: SankalpRow[] = rows.map((r) => {
    const target = r.bigTarget == null || r.smallTarget == null ? 0 : points(r.bigTarget, r.smallTarget);
    const p = points(r.big, r.small);
    return { ...r, target, points: p, pct: target > 0 ? Math.round((p / target) * 1000) / 10 : null, rank: null, badges: [] };
  });
  // Ranked: % achieved, then more points, then more big books. Dhams without a sankalp are listed, not ranked.
  const ranked = out.filter((r) => r.pct != null).sort((a, b) => b.pct! - a.pct! || b.points - a.points || b.big - a.big);
  ranked.forEach((r, i) => (r.rank = i + 1));
  if (ranked[0] && ranked[0].points > 0) ranked[0].badges.push("leader");
  for (const r of ranked) if (r.pct! >= 100) r.badges.push("purna");
  const maxBig = Math.max(0, ...out.map((r) => r.big));
  if (maxBig > 0) out.filter((r) => r.big === maxBig).forEach((r) => r.badges.push("bigbooks"));
  return [...ranked, ...out.filter((r) => r.pct == null).sort((a, b) => a.name.localeCompare(b.name))];
}
