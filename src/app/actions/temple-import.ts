"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireApproved } from "@/lib/session";
import { dhamManagers, logActivity, notify } from "@/lib/activity";
import { inr, num, todayIST } from "@/lib/format";
import { refTsd } from "@/lib/temple-send";
import { checkSendRows, groupKey, MAX_BYTES, readSendFile, type CheckedRow, type RawRow, type SendGroup } from "@/lib/temple-import";

export type PickBook = { id: number; sku: string; title: string; language: string; pricePaise: number };
export type SendPreview = { ok: true; file: string; raw: RawRow[]; rows: CheckedRow[]; groups: SendGroup[]; already: string[]; books: PickBook[]; dhams: { id: number; name: string }[] } | { ok: false; error: string };
export type SendImportResult = { ok: true; sends: number; copies: number; skipped: number } | { ok: false; error: string; rows?: CheckedRow[] };

async function requireStore() {
  const u = await requireApproved("devotee", "manager", "admin", "temple_store");
  return u.isTempleStore && !u.readOnly ? u : null;
}

async function refs() {
  const [dhams, books] = await Promise.all([
    db.select({ id: schema.dham.id, name: schema.dham.name }).from(schema.dham).where(eq(schema.dham.isActive, true)),
    db.select({ id: schema.book.id, sku: schema.book.sku, title: schema.book.title, language: schema.book.language, pricePaise: schema.book.pricePaise }).from(schema.book).where(eq(schema.book.isActive, true)).orderBy(asc(schema.book.title)),
  ]);
  return { dhams, books };
}

async function alreadyIn(userId: string, groups: SendGroup[]) {
  if (!groups.length) return new Set<string>();
  const keys = groups.map(groupKey);
  const got = await db.select({ k: schema.templeSend.clientKey }).from(schema.templeSend).where(and(eq(schema.templeSend.sentBy, userId), inArray(schema.templeSend.clientKey, keys)));
  return new Set(got.map((g) => g.k!));
}

/** Step 1: read the file and show the sends it makes. Nothing is saved. */
export async function previewTempleImport(fd: FormData): Promise<SendPreview> {
  const u = await requireStore();
  if (!u) return { ok: false, error: "Only the Temple Store Sevak can import sends." };
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { ok: false, error: "Please choose your Excel file first." };
  if (f.size > MAX_BYTES) return { ok: false, error: "The file is larger than 2 MB. Please keep only the send rows." };
  try {
    const raw = await readSendFile(f.name, Buffer.from(await f.arrayBuffer()));
    return await previewOf(u.id, f.name, raw);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The file could not be read." };
  }
}

async function previewOf(userId: string, file: string, raw: RawRow[]): Promise<SendPreview> {
  const { dhams, books } = await refs();
  const { rows, groups } = checkSendRows(raw, dhams, books, todayIST());
  const have = await alreadyIn(userId, groups);
  return { ok: true, file, raw, rows, groups, already: groups.filter((g) => have.has(groupKey(g))).map((g) => g.key),
    books: books.map((b) => ({ ...b, sku: b.sku ?? "" })), dhams: [...dhams].sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Step 1b: after the Temple Store Sevak picks a date, Dham or book in the preview, check the rows again. Nothing is saved. */
export async function recheckTempleImport(fd: FormData): Promise<SendPreview> {
  const u = await requireStore();
  if (!u) return { ok: false, error: "Only the Temple Store Sevak can import sends." };
  try {
    const raw = JSON.parse(String(fd.get("rows") || "[]")) as RawRow[];
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 2000) throw new Error();
    return await previewOf(u.id, String(fd.get("file") || "Excel file").slice(0, 80), raw);
  } catch {
    return { ok: false, error: "Please upload the file again." };
  }
}

/** Step 2: save. Rows are checked again; each send waits for its Dham to accept, like a typed send. */
export async function importTempleSends(fd: FormData): Promise<SendImportResult> {
  const u = await requireStore();
  if (!u) return { ok: false, error: "Only the Temple Store Sevak can import sends." };
  let raw: RawRow[];
  try {
    raw = JSON.parse(String(fd.get("rows") || "[]"));
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 2000) throw new Error();
  } catch {
    return { ok: false, error: "Please upload the file again." };
  }
  const file = String(fd.get("file") || "Excel file").slice(0, 80);
  const { dhams, books } = await refs();
  const { rows, groups } = checkSendRows(raw, dhams, books, todayIST());
  if (rows.some((r) => r.errors.length)) return { ok: false, error: "Some rows have problems. Please fix them in the file and upload it again.", rows };
  const made: { id: number; g: SendGroup }[] = [];
  let skipped = 0;
  await db.transaction(async (tx) => {
    for (const g of groups) {
      const key = groupKey(g);
      const [dup] = await tx.select({ id: schema.templeSend.id }).from(schema.templeSend).where(and(eq(schema.templeSend.sentBy, u.id), eq(schema.templeSend.clientKey, key)));
      if (dup) { skipped++; continue; }
      const [s] = await tx.insert(schema.templeSend).values({ dhamId: g.dhamId, sendDate: g.date, place: g.place || null, note: [g.note, `Excel import: ${file}`].filter(Boolean).join(" · ").slice(0, 300), sentBy: u.id, clientKey: key }).returning({ id: schema.templeSend.id });
      await tx.insert(schema.templeSendLine).values(g.lines.map((l) => ({ sendId: s.id, bookId: l.bookId, qtySent: l.qty, pricePaise: l.pricePaise })));
      made.push({ id: s.id, g });
    }
  });
  const copies = made.reduce((a, m) => a + m.g.copies, 0);
  if (made.length) {
    await logActivity(u.id, `${u.name} imported ${made.length} past Temple Store sends (${num(copies)} books) from ${file}`);
    const per = new Map<number, { n: number; copies: number; value: number }>();
    for (const m of made) { const x = per.get(m.g.dhamId) ?? { n: 0, copies: 0, value: 0 }; x.n++; x.copies += m.g.copies; x.value += m.g.value; per.set(m.g.dhamId, x); }
    for (const [dhamId, x] of per)
      await notify(await dhamManagers(dhamId), `${x.n} past Temple Store ${x.n === 1 ? "send" : "sends"} to accept 🛕`,
        `${num(x.copies)} books (${inr(x.value)}), first ${refTsd(made.find((m) => m.g.dhamId === dhamId)!.id)}. Books you typed in earlier are matched, not added twice.`, "/temple/from-store");
  }
  revalidatePath("/temple/dhams"); revalidatePath("/temple/tally"); revalidatePath("/temple/from-store"); revalidatePath("/dashboard");
  return { ok: true, sends: made.length, copies, skipped };
}
