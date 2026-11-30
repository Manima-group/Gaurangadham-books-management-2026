"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { fail, ok, type ActionState } from "@/lib/action";
import { requireUser } from "@/lib/session";
import { logActivity } from "@/lib/activity";

const KEYS = { sevak_checks_sales: "sevakChecksSales", transfers_need_approval: "transfersNeedApproval" } as const;
const LABEL = { sevak_checks_sales: "Sector Sevak checks daily sales", transfers_need_approval: "Transfers need Sector Sevak approval" } as const;

/** Per-Dham switches. That Dham's Sector Sevak or a Chakra Sevak. */
export async function setDhamSwitch(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser("manager", "admin");
  const dhamId = Number(fd.get("dhamId"));
  const key = String(fd.get("key")) as keyof typeof KEYS;
  const on = fd.get("value") === "on";
  if (!(key in KEYS)) return fail("Unknown setting.");
  if (u.role === "manager" && u.dhamId !== dhamId) return fail("You can change only your own Dham.");
  const [d] = await db.update(schema.dham).set({ [KEYS[key]]: on }).where(eq(schema.dham.id, dhamId)).returning({ name: schema.dham.name });
  if (!d) return fail("Dham not found.");
  await logActivity(u.id, `${u.name} turned ${on ? "ON" : "OFF"} "${LABEL[key]}" for ${d.name}`, { dhamId });
  revalidatePath("/dham-settings");
  return ok(`${LABEL[key]}: ${on ? "ON" : "OFF"}`);
}
