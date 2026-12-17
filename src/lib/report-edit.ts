/** When may the author still edit a sent report? (pure, unit-tested) */
const nextDay = (d: string) => new Date(new Date(d + "T00:00:00Z").getTime() + 86_400_000).toISOString().slice(0, 10);

export function canAuthorEdit(o: { reportDate: string; today: string; sevakChecks: boolean; dayClosed: boolean }) {
  // Sevak doesn't check: until midnight (IST) of the day after. Sevak checks: until Day Closing (max BACKDATE_DAYS, entry rule).
  if (!o.sevakChecks) return o.today <= nextDay(o.reportDate);
  return !o.dayClosed;
}

/** How many days back a devotee may add a missed day's sales. */
export const BACKDATE_DAYS = 15;
