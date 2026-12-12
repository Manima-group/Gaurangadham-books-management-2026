/** Book prices list: types and helpers shared by the server loader and the client panel. */

export type LangKey = "en" | "te" | "hi" | "other";

export type PriceItem = {
  bookId: number;
  sku: string;
  language: string;
  lang: LangKey;
  /** Official price set by the Chakra Sevak (paise). */
  official: number;
  /** This Dham's own selling price (paise), when the Dham uses its own prices and set one for this book. */
  dham?: number | null;
};

export type PriceGroup = {
  key: string;
  en: string;
  te: string | null;
  hi: string | null;
  size: "big" | "small";
  coverUrl: string | null;
  items: PriceItem[];
};

export type PriceList = {
  groups: PriceGroup[];
  /** Set when the signed-in person's Dham uses its own prices. */
  dham: { id: number; name: string } | null;
  updatedAt: string | null;
};

const TE = /[ఀ-౿]/;
const HI = /[ऀ-ॿ]/;

/** "Krishna / కృష్ణ" → { en: "Krishna", te: "కృష్ణ" }. Native part is recognised by its script. */
export function splitTitle(title: string): { en: string; te: string | null; hi: string | null } {
  const parts = title.split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
  const out = { en: "", te: null as string | null, hi: null as string | null };
  const latin: string[] = [];
  for (const p of parts) {
    if (TE.test(p)) out.te ??= p;
    else if (HI.test(p)) out.hi ??= p;
    else latin.push(p);
  }
  out.en = latin.join(" / ") || title.trim();
  return out;
}

/** English / Telugu / Hindi. A mixed language like "Eng/Tel/Hin" or "N/A" is "other" (shown under every filter). */
export function langKey(language: string): LangKey {
  const l = language.trim().toLowerCase();
  if (l.includes("/") || l.includes(",")) return "other";
  if (l.startsWith("eng")) return "en";
  if (l.startsWith("tel")) return "te";
  if (l.startsWith("hin")) return "hi";
  return "other";
}

/** Language label in its own script, so every reader finds theirs. */
export function langLabel(language: string): string {
  const k = langKey(language);
  if (k === "en") return "English";
  if (k === "te") return "తెలుగు";
  if (k === "hi") return "हिंदी";
  const l = language.trim();
  if (!l || /^n\/?a$/i.test(l)) return "All languages";
  return l;
}

const ORDER: Record<LangKey, number> = { en: 0, te: 1, hi: 2, other: 3 };

type BookRow = { id: number; sku: string; title: string; language: string; pricePaise: number; size: "big" | "small"; coverUrl: string | null; nameTe: string | null; nameHi: string | null };

/** Same title in different languages becomes one row with a price per language. */
export function groupBooks(books: BookRow[], dhamPrices?: Map<number, number>): PriceGroup[] {
  const groups = new Map<string, PriceGroup>();
  for (const b of books) {
    const t = splitTitle(b.title);
    const key = t.en.toLowerCase().replace(/\s+/g, " ");
    const g = groups.get(key) ?? { key, en: t.en, te: null, hi: null, size: b.size, coverUrl: null, items: [] };
    g.te ??= b.nameTe?.trim() || t.te;
    g.hi ??= b.nameHi?.trim() || t.hi;
    g.coverUrl ??= b.coverUrl;
    if (b.size === "big") g.size = "big";
    g.items.push({ bookId: b.id, sku: b.sku, language: b.language, lang: langKey(b.language), official: b.pricePaise, dham: dhamPrices?.get(b.id) ?? null });
    groups.set(key, g);
  }
  for (const g of groups.values()) g.items.sort((a, z) => ORDER[a.lang] - ORDER[z.lang] || a.language.localeCompare(z.language));
  return [...groups.values()].sort((a, z) => a.en.localeCompare(z.en));
}

const fold = (s: string) => s.toLowerCase().normalize("NFKC");

/** Search in any script: English name, Telugu name, Hindi name, Book Code or language. */
export function groupMatches(g: PriceGroup, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([g.en, g.te ?? "", g.hi ?? "", ...g.items.map((i) => `${i.sku} ${i.language} ${langLabel(i.language)}`)].join(" "));
  return words.every((w) => hay.includes(w));
}

/** Which language chips of a group the search hit (Telugu typed → highlight Telugu price). */
export function hitLang(g: PriceGroup, q: string): LangKey | null {
  const s = q.trim();
  if (!s) return null;
  if (TE.test(s)) return "te";
  if (HI.test(s)) return "hi";
  return null;
}
