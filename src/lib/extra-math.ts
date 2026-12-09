/** Extra / short for one daily report: money collected vs book value. Never both. */
export function extraShort(salesPaise: number, collectedPaise: number) {
  const d = collectedPaise - salesPaise;
  return { extra: d > 0 ? d : 0, short: d < 0 ? -d : 0 };
}

/** Line under the "Money collected" box on the sales form. Empty when they match or nothing is typed. */
export function extraHint(salesPaise: number, collectedPaise: number | null): { text: string; tone: "extra" | "short" } | null {
  if (collectedPaise == null || !Number.isFinite(collectedPaise)) return null;
  const { extra, short } = extraShort(salesPaise, collectedPaise);
  const r = (p: number) => `₹${(p / 100).toLocaleString("en-IN")}`;
  if (extra) return { text: `${r(extra)} more than the book value — counted as extra money. Please write why in the Note (e.g. donation).`, tone: "extra" };
  if (short) return { text: `${r(short)} less than the book value. Please write why in the Note.`, tone: "short" };
  return null;
}
