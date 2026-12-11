"use server";

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db, schema } from "@/db";
import { fail, type ActionState } from "@/lib/action";
import { accessEnded, allowSelfWrite, requireUser, requireSignedIn } from "@/lib/session";
import { logActivity } from "@/lib/activity";
import { fmtDate } from "@/lib/format";

const LoginSchema = z.object({
  identifier: z.string().trim().min(1, "Please enter your mobile number or email."),
  password: z.string().min(1, "Please enter your password."),
});

export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = LoginSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    parsed.error.issues.forEach((i) => (fe[String(i.path[0])] = i.message));
    return fail("Please fill in both fields.", undefined, fe);
  }
  const id = parsed.data.identifier.toLowerCase();
  const phone = id.replace(/[^\d]/g, "").slice(-10);
  const [u] = await db
    .select()
    .from(schema.user)
    .where(or(eq(schema.user.email, id), phone.length === 10 ? eq(schema.user.phone, phone) : eq(schema.user.email, id)));

  const wrong = fail(
    "The mobile number / email or password is not correct.",
    "Please check and try again. If you have forgotten your password, ask your Sector Sevak or Chakra Sevak to reset it.",
  );
  if (!u) return wrong;
  if (!u.isActive)
    return fail("Your account is marked as inactive.", "Please contact your Sector Sevak or Chakra Sevak to activate it again.");
  if (u.role === "viewer" && accessEnded(u.accessUntil))
    return fail(`Your view access ended on ${fmtDate(u.accessUntil!)}.`, "Please ask the Chakra Sevak to extend it.");
  if (u.role === "viewer" && u.viewAs === "devotee") {
    const [w] = u.viewUserId ? await db.select({ role: schema.user.role, isActive: schema.user.isActive }).from(schema.user).where(eq(schema.user.id, u.viewUserId)) : [];
    if (!w || w.role !== "devotee" || !w.isActive) return fail("The devotee you watch is no longer active.", "Please ask the Chakra Sevak to choose another devotee.");
  }

  try {
    await auth.api.signInEmail({ body: { email: u.email, password: parsed.data.password }, headers: await headers() });
  } catch {
    return wrong;
  }
  await logActivity(u.id, `${u.name} logged in`, { dhamId: u.dhamId });
  // Counted so the app-feedback ask starts from the 2nd login. Never blocks a login.
  await db.update(schema.user).set({ loginCount: sql`${schema.user.loginCount} + 1` }).where(eq(schema.user.id, u.id)).catch(() => {});
  redirect(u.onboarded ? "/dashboard" : "/welcome");
}

/**
 * Log out without waiting on the database: the login cookies are cleared in this reply and the
 * session row is removed right after it is sent. (Waiting for Better Auth's signOut, and then for the
 * login page to look the old session up again, made log out take seconds when the database was asleep.)
 */
export async function logoutAction() {
  const ctx = await auth.$context;
  const jar = await cookies();
  const signed = jar.get(ctx.authCookies.sessionToken.name)?.value;
  for (const c of [ctx.authCookies.sessionToken, ctx.authCookies.sessionData, ctx.authCookies.dontRememberToken])
    jar.set(c.name, "", { ...c.options, sameSite: c.options.sameSite?.toLowerCase() as "lax" | "strict" | "none" | undefined, maxAge: 0 });
  // Cookie value is "<token>.<signature>"; the session row is keyed by the token.
  const token = signed ? decodeURIComponent(signed).replace(/\.[^.]*$/, "") : "";
  if (token) after(() => ctx.internalAdapter.deleteSession(token).catch(() => {}));
  redirect("/login");
}

export async function finishOnboarding() {
  const u = await requireSignedIn();
  allowSelfWrite(); // own notifications / password / tour only
  await db.update(schema.user).set({ onboarded: true }).where(eq(schema.user.id, u.selfId));
  redirect("/dashboard");
}

const PwSchema = z
  .object({
    current: z.string().min(1, "Please enter your current password."),
    next: z.string().min(6, "New password must have at least 6 characters."),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "The two new passwords do not match." });

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireSignedIn();
  allowSelfWrite(); // own notifications / password / tour only
  const p = PwSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) {
    const fe: Record<string, string> = {};
    p.error.issues.forEach((i) => (fe[String(i.path[0])] = i.message));
    return fail("Please check the highlighted fields.", undefined, fe);
  }
  try {
    await auth.api.changePassword({
      body: { currentPassword: p.data.current, newPassword: p.data.next, revokeOtherSessions: false },
      headers: await headers(),
    });
  } catch {
    return fail("Your current password is not correct.", "Please type it again carefully.", { current: "Not correct" });
  }
  return { status: "success", message: "Your password has been changed.", detail: "Use the new password next time you log in.", at: Date.now() };
}
