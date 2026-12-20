import "server-only";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";

/** activity_log.entity for "the Chakra Sevak corrected a Central Store entry"; entity_id = who had entered it. */
export const CENTRAL_FIX = "central_entry_fix";
/** How long Receive Books keeps reminding that person to be careful. */
export const CAUTION_DAYS = 7;

/** This person's entries corrected in the last CAUTION_DAYS days (newest first), for the caution on Receive Books. */
export async function recentFixesFor(userId: string) {
  const since = new Date(Date.now() - CAUTION_DAYS * 86_400_000);
  const al = schema.activityLog;
  return db
    .select({ action: al.action, at: al.createdAt })
    .from(al)
    .where(and(eq(al.entity, CENTRAL_FIX), eq(al.entityId, userId), gte(al.createdAt, since)))
    .orderBy(desc(al.createdAt))
    .limit(3);
}
