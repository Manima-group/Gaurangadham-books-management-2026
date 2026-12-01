"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, fromZod, ok, type ActionState } from "@/lib/action";
import { requireUser } from "@/lib/session";
import { logActivity } from "@/lib/activity";
import { isLocked } from "@/lib/sankalp";

const S = z.object({
  campaignId: z.coerce.number().int().positive(),
  dhamId: z.coerce.number().int().positive(),
  bigTarget: z.coerce.number({ invalid_type_error: "Whole number" }).int("Whole number").min(0).max(1_000_000),
  smallTarget: z.coerce.number({ invalid_type_error: "Whole number" }).int("Whole number").min(0).max(1_000_000),
  reason: z.string().trim().max(300).optional(),
});

/** Sector Sevak sets their Dham's sankalp until the Drive starts; then only a Chakra Sevak, with a reason. */
export async function setSankalp(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const p = S.safeParse(Object.fromEntries(fd));
  if (!p.success) return fromZod(p.error);
  const { campaignId, dhamId, bigTarget, smallTarget, reason } = p.data;
  if (bigTarget + smallTarget === 0) return fail("Sankalp can't be zero.", undefined, { bigTarget: "Enter a number" });
  if (u.role === "manager" && u.dhamId !== dhamId) return fail("You can set only your own Dham's sankalp.");
  const [c] = await db.select().from(schema.campaign).where(eq(schema.campaign.id, campaignId));
  if (!c || (c.dhamId && c.dhamId !== dhamId)) return fail("This Drive is not for this Dham.");
  const locked = isLocked(c);
  if (locked && u.role !== "admin") return fail("The Drive has started — sankalp is locked.", "Only a Chakra Sevak can change it now.");
  if (locked && !reason) return fail("Please write why it is changed.", undefined, { reason: "Needed after the Drive starts" });
  const res = await db.transaction(async (tx) => {
    const [old] = await tx.select().from(schema.dhamSankalp).where(and(eq(schema.dhamSankalp.campaignId, campaignId), eq(schema.dhamSankalp.dhamId, dhamId)));
    const [row] = old
      ? await tx.update(schema.dhamSankalp).set({ bigTarget, smallTarget, setBy: u.id, setAt: new Date() }).where(eq(schema.dhamSankalp.id, old.id)).returning()
      : await tx.insert(schema.dhamSankalp).values({ campaignId, dhamId, bigTarget, smallTarget, setBy: u.id }).returning();
    await tx.insert(schema.dhamSankalpAudit).values({ sankalpId: row.id, actorId: u.id, oldValue: old ? { big: old.bigTarget, small: old.smallTarget } : null, newValue: { big: bigTarget, small: smallTarget }, reason: reason || null });
    return row;
  });
  await logActivity(u.id, `${u.name} set sankalp for ${c.name}: ${bigTarget} big + ${smallTarget} small books`, { dhamId });
  revalidatePath("/sankalp");
  return ok("Sankalp saved 🙏", `${bigTarget} big + ${smallTarget} small books = ${smallTarget + 2 * bigTarget} points.`);
}
