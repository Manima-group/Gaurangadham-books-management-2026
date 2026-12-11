import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { allHoldings } from "./stock";
import { ref as refT, reservations } from "./transfers";
import { refC } from "./central";
import { refRet } from "./returns";
import type { AppUser } from "./session";

/**
 * Book Availability — who holds which book right now, read from the stock ledger.
 * Chakra Sevak: every Dham. Others: every Dham only when a Chakra Sevak gave them access;
 * a Sector Sevak without access sees their own Dham; a devotee without access sees nothing.
 */
export function availabilityScope(u: AppUser): { allowed: boolean; dhamIds: number[] | null } {
  if (u.canSeeAvailability) return { allowed: true, dhamIds: null };
  if (u.role === "manager" && u.dhamId) return { allowed: true, dhamIds: [u.dhamId] };
  return { allowed: false, dhamIds: [] };
}

export type Holder = { kind: "shelf"; dhamId: number } | { kind: "devotee"; dhamId: number; id: string; name: string; phone: string | null };
export type BookAvail = {
  id: number; title: string; language: string; size: string; pricePaise: number;
  shelf: number; withDevotees: number; inTransit: number;
  /** inTransit split by where the copies are going: Dham↔Dham transfers, Central → Dham, Dham → Central returns. */
  transit: Record<TransitKind, number>;
  byDham: Map<number, { shelf: number; withDevotees: number }>;
  devotees: { id: string; name: string; phone: string | null; dhamId: number; qty: number }[];
};

/**
 * "On the way" copies live under three kinds of ledger holder:
 *   transit:<n>  — a Books Transfer between Dhams (received on /transfers/<n>)
 *   transit:c<n> — a Central Store dispatch to a Dham (received by that Dham on "Books from Central")
 *   transit:r<n> — an end-of-drive return to Central (received by the Central Store on Returns)
 */
export type TransitKind = "dham" | "central" | "returns";
export function transitKind(holder: string): TransitKind {
  const k = holder.slice("transit:".length);
  return k.startsWith("c") ? "central" : k.startsWith("r") ? "returns" : "dham";
}
export type Consignment = {
  kind: TransitKind; holder: string; id: number; ref: string; fromDhamId: number | null; toDhamId: number | null;
  sentAt: Date | null; sentBy: string | null; qty: number; href: string;
  /** Copies still on the way, per book. */
  lines: { bookId: number; title: string; language: string; qty: number }[];
};

/** Every consignment still on the way, largest first, with where it is going and where it is received. */
export async function onTheWay(): Promise<Consignment[]> {
  const raw = (await allHoldings()).filter((h) => h.holder.startsWith("transit:") && h.qty > 0);
  const qty = new Map<string, number>();
  for (const h of raw) qty.set(h.holder, (qty.get(h.holder) ?? 0) + h.qty);
  const bookIds = [...new Set(raw.map((h) => h.bookId))];
  const books = bookIds.length ? await db.select({ id: schema.book.id, title: schema.book.title, language: schema.book.language }).from(schema.book).where(inArray(schema.book.id, bookIds)) : [];
  const bk = new Map(books.map((b) => [b.id, b]));
  const linesOf = (holder: string) => raw.filter((h) => h.holder === holder)
    .map((h) => ({ bookId: h.bookId, title: bk.get(h.bookId)?.title ?? "Book", language: bk.get(h.bookId)?.language ?? "", qty: h.qty }))
    .sort((a, z) => z.qty - a.qty || a.title.localeCompare(z.title));
  const idOf = (h: string) => Number(h.slice("transit:".length).replace(/^[cr]/, ""));
  const ids = (k: TransitKind) => [...qty.keys()].filter((h) => transitKind(h) === k).map(idOf).filter((n) => Number.isFinite(n));
  const [ti, ci, ri] = [ids("dham"), ids("central"), ids("returns")];
  const [ts, cs, rs] = await Promise.all([
    ti.length ? db.select().from(schema.dhamTransfer).where(inArray(schema.dhamTransfer.id, ti)) : [],
    ci.length ? db.select().from(schema.centralShipment).where(inArray(schema.centralShipment.id, ci)) : [],
    ri.length ? db.select().from(schema.dhamReturn).where(inArray(schema.dhamReturn.id, ri)) : [],
  ]);
  const senderIds = [...new Set([...ts.map((t) => t.sentBy ?? t.senderId), ...cs.map((c) => c.sentBy), ...rs.map((r) => r.sentBy)].filter((x): x is string => !!x))];
  const senders = senderIds.length ? await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, senderIds)) : [];
  const who = (id: string | null | undefined) => (id ? senders.find((x) => x.id === id)?.name ?? null : null);
  const out: Consignment[] = [];
  for (const [holder, q] of qty) {
    const lines = linesOf(holder);
    const kind = transitKind(holder);
    const id = idOf(holder);
    if (kind === "dham") {
      const t = ts.find((x) => x.id === id);
      out.push({ kind, holder, id, ref: refT(id), fromDhamId: t?.fromDhamId ?? null, toDhamId: t?.toDhamId ?? null, sentAt: t?.sentAt ?? null, sentBy: who(t?.sentBy ?? t?.senderId), qty: q, lines, href: `/transfers/${id}` });
    } else if (kind === "central") {
      const c = cs.find((x) => x.id === id);
      out.push({ kind, holder, id, ref: refC(id), fromDhamId: null, toDhamId: c?.dhamId ?? null, sentAt: c?.sentAt ?? null, sentBy: who(c?.sentBy), qty: q, lines, href: "/central" });
    } else {
      const r = rs.find((x) => x.id === id);
      out.push({ kind, holder, id, ref: refRet(id), fromDhamId: r?.dhamId ?? null, toDhamId: null, sentAt: r?.sentAt ?? null, sentBy: who(r?.sentBy), qty: q, lines, href: "/returns" });
    }
  }
  return out.sort((a, z) => z.qty - a.qty || a.ref.localeCompare(z.ref));
}

/** Consignments that touch the given Dhams (null = all), with links the viewer can open. */
export async function onTheWayFor(dhamIds: number[] | null, viewer: { isCentral: boolean }) {
  const all = await onTheWay();
  const touches = (w: Consignment) => dhamIds == null || [w.toDhamId, w.fromDhamId].some((d) => d != null && dhamIds.includes(d));
  return all.filter(touches).map((w) => (w.kind === "central" && !viewer.isCentral ? { ...w, href: "/central/request" } : w));
}

/** Copies on the way per book (every transit:* holder). */
export async function transitByBook(): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  for (const h of await allHoldings()) if (h.holder.startsWith("transit:") && h.qty > 0) m.set(h.bookId, (m.get(h.bookId) ?? 0) + h.qty);
  return m;
}

/** `bookId`: only that one book (the per-book page), so the whole ledger is not added up for one line. */
export async function availability(dhamIds: number[] | null, bookId?: number) {
  const [raw, res, books, dhams] = await Promise.all([
    allHoldings(db, bookId),
    reservations(),
    bookId == null ? db.select().from(schema.book) : db.select().from(schema.book).where(eq(schema.book.id, bookId)),
    db.select().from(schema.dham),
  ]);
  // Copies approved for a Books Transfer are reserved: shown as not available.
  const holdings = raw
    .map((h) => (h.holder.startsWith("transit:") ? h : { ...h, qty: h.qty - (res.get(h.holder)?.get(h.bookId) ?? 0) }))
    .filter((h) => h.qty > 0);
  const inScope = (d: number | null) => d != null && (dhamIds == null || dhamIds.includes(d));
  const devoteeIds = [...new Set(holdings.filter((h) => h.holder.startsWith("devotee:") && inScope(h.dhamId)).map((h) => h.holder.slice(8)))];
  const people = devoteeIds.length
    ? await db.select({ id: schema.user.id, name: schema.user.name, phone: schema.user.phone, dhamId: schema.user.dhamId, isActive: schema.user.isActive }).from(schema.user).where(inArray(schema.user.id, devoteeIds))
    : [];
  const person = new Map(people.map((p) => [p.id, p]));

  const out = new Map<number, BookAvail>();
  for (const b of books)
    out.set(b.id, { id: b.id, title: b.title, language: b.language, size: b.size, pricePaise: b.pricePaise, shelf: 0, withDevotees: 0, inTransit: 0, transit: { dham: 0, central: 0, returns: 0 }, byDham: new Map(), devotees: [] });

  for (const h of holdings) {
    const b = out.get(h.bookId);
    if (!b || h.qty <= 0) continue;
    if (h.holder.startsWith("transit:")) {
      if (dhamIds == null) {
        b.inTransit += h.qty;
        b.transit[transitKind(h.holder)] += h.qty;
      }
      continue;
    }
    if (!inScope(h.dhamId)) continue;
    const d = b.byDham.get(h.dhamId!) ?? { shelf: 0, withDevotees: 0 };
    if (h.holder.startsWith("dham:")) {
      d.shelf += h.qty;
      b.shelf += h.qty;
    } else {
      d.withDevotees += h.qty;
      b.withDevotees += h.qty;
      const p = person.get(h.holder.slice(8));
      b.devotees.push({ id: h.holder.slice(8), name: p?.name ?? "Devotee", phone: p?.phone ?? null, dhamId: h.dhamId!, qty: h.qty });
    }
    b.byDham.set(h.dhamId!, d);
  }
  for (const b of out.values()) b.devotees.sort((a, z) => z.qty - a.qty || a.name.localeCompare(z.name));
  const list = [...out.values()].filter((b) => b.shelf + b.withDevotees + b.inTransit > 0).sort((a, z) => a.title.localeCompare(z.title) || a.language.localeCompare(z.language));
  const byActiveThenName = (a: (typeof dhams)[number], z: (typeof dhams)[number]) => Number(z.isActive) - Number(a.isActive) || a.name.localeCompare(z.name);
  const shownDhams = dhams.filter((d) => dhamIds == null || dhamIds.includes(d.id)).sort(byActiveThenName);
  // Every Dham, whatever the filter: the Dham picker must keep listing them all after one is chosen.
  const allDhams = [...dhams].sort(byActiveThenName);
  return { books: list, dhams: shownDhams, allDhams, dhamName: new Map(dhams.map((d) => [d.id, d.name])) };
}
