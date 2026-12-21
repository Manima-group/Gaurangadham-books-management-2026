import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AppUser } from "@/lib/session";
import type { ReportSpec } from "@/lib/export/render";
import { fmtDate, todayIST } from "@/lib/format";
import { roleName } from "@/lib/feedback-report";

/**
 * Feedback popup tracking for the App Feedback page: per user, how often the popup was shown,
 * skipped (Maybe later / ×) or skipped by logging out, whether feedback was given and whether the
 * Google review link was opened. Users = everyone who can be asked (active, approved, not Darshan Sevak).
 * "Gave feedback" comes from user.feedback_at, so people who gave before tracking started still count.
 */

export type FirstPopup = "given" | "dismissed" | "logout" | "none" | null;
export type PopupUser = {
  id: string;
  name: string;
  role: string;
  dham: string | null;
  shown: number;
  ignored: number;
  loggedOut: number;
  first: FirstPopup;
  givenOn: string | null; // YYYY-MM-DD (IST)
  googleOn: string | null;
  lastShown: string | null;
};

export const POPUP_FILTERS = {
  all: "All",
  gave: "Gave feedback",
  google: "Opened Google review",
  ignoring: "Still ignoring",
  "logout-first": "Logged out at first popup",
  "not-shown": "Not shown yet",
  shown: "Popup shown",
  ignored: "Ignored at least once",
} as const;
export type PopupFilter = keyof typeof POPUP_FILTERS;
export const popupFilter = (v: string | undefined): PopupFilter => (v && v in POPUP_FILTERS ? (v as PopupFilter) : "all");

export function inFilter(u: PopupUser, f: PopupFilter): boolean {
  switch (f) {
    case "gave": return !!u.givenOn;
    case "google": return !!u.googleOn;
    case "ignoring": return u.shown > 0 && !u.givenOn;
    case "logout-first": return u.first === "logout";
    case "not-shown": return u.shown === 0 && !u.givenOn;
    case "shown": return u.shown > 0;
    case "ignored": return u.ignored > 0;
    default: return true;
  }
}

/** null when the tracking table is not created yet (SQL not run). */
export async function popupUsers(): Promise<PopupUser[] | null> {
  try {
    const rows = (await db.execute(sql`
      with ev as (
        select e.user_id, e.kind, e.created_at,
          count(*) filter (where e.kind = 'shown') over (partition by e.user_id order by e.created_at, e.id rows unbounded preceding) as popup_no
        from feedback_popup_event e
      ),
      per as (
        select user_id,
          count(*) filter (where kind = 'shown')::int as shown,
          count(*) filter (where kind in ('dismissed', 'logout'))::int as ignored,
          count(*) filter (where kind = 'logout')::int as logged_out,
          (array_agg(kind order by created_at) filter (where kind in ('dismissed', 'logout', 'given') and popup_no = 1))[1] as first_outcome,
          max(created_at) filter (where kind = 'shown') as last_shown,
          min(created_at) filter (where kind = 'google') as google_at
        from ev group by user_id
      )
      select u.id, u.name, u.role, d.name as dham,
        coalesce(p.shown, 0) as shown, coalesce(p.ignored, 0) as ignored, coalesce(p.logged_out, 0) as logged_out,
        case when coalesce(p.shown, 0) = 0 then null else coalesce(p.first_outcome, 'none') end as first,
        to_char(u.feedback_at at time zone 'UTC' at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as given_on,
        to_char(p.google_at at time zone 'UTC' at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as google_on,
        to_char(p.last_shown at time zone 'UTC' at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as last_shown
      from "user" u
      left join per p on p.user_id = u.id
      left join dham d on d.id = u.dham_id
      where u.is_active and u.approval_status = 'approved' and u.role <> 'viewer'
      order by p.last_shown desc nulls last, u.feedback_at desc nulls last, u.name`)) as unknown as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      role: String(r.role),
      dham: (r.dham as string | null) ?? null,
      shown: Number(r.shown),
      ignored: Number(r.ignored),
      loggedOut: Number(r.logged_out),
      first: (r.first as FirstPopup) ?? null,
      givenOn: (r.given_on as string | null) ?? null,
      googleOn: (r.google_on as string | null) ?? null,
      lastShown: (r.last_shown as string | null) ?? null,
    }));
  } catch (e) {
    if (/feedback_popup_event/.test(String((e as Error)?.message ?? e)) || /feedback_popup_event/.test(String((e as { cause?: Error })?.cause?.message ?? ""))) return null;
    throw e;
  }
}

export function popupTotals(users: PopupUser[], timesShown: { login: number; logout: number; dismissed: number; logout_skip: number }) {
  const c = (f: PopupFilter) => users.filter((u) => inFilter(u, f)).length;
  const gave = c("gave");
  const saw = users.filter((u) => u.shown > 0 || u.givenOn).length;
  const givers = users.filter((u) => u.givenOn && u.shown > 0);
  return {
    users: users.length,
    saw,
    shownTimes: timesShown.login + timesShown.logout,
    shownLogin: timesShown.login,
    shownLogout: timesShown.logout,
    shownUsers: c("shown"),
    ignoredTimes: timesShown.dismissed + timesShown.logout_skip,
    ignoredUsers: c("ignored"),
    logoutFirst: c("logout-first"),
    gave,
    google: c("google"),
    notShown: c("not-shown"),
    ignoring: c("ignoring"),
    gavePct: saw ? Math.round((gave / saw) * 100) : 0,
    avgPopupsToGive: givers.length ? Math.round((givers.reduce((a, u) => a + u.shown, 0) / givers.length) * 10) / 10 : 0,
  };
}

/** Event counts over the users in the list (so tile numbers match the list). */
export async function popupTimes() {
  const [r] = (await db.execute(sql`
    select count(*) filter (where e.kind = 'shown' and e.via = 'logout')::int as logout,
      count(*) filter (where e.kind = 'shown' and coalesce(e.via, 'login') <> 'logout')::int as login,
      count(*) filter (where e.kind = 'dismissed')::int as dismissed,
      count(*) filter (where e.kind = 'logout')::int as logout_skip
    from feedback_popup_event e join "user" u on u.id = e.user_id
    where u.is_active and u.approval_status = 'approved' and u.role <> 'viewer'`)) as unknown as { login: number; logout: number; dismissed: number; logout_skip: number }[];
  return { login: Number(r?.login ?? 0), logout: Number(r?.logout ?? 0), dismissed: Number(r?.dismissed ?? 0), logout_skip: Number(r?.logout_skip ?? 0) };
}

export type PopupEventRow = { kind: string; via: string | null; at: string; rating: number | null };

/** One person's popup story, oldest first. The rating shows only for feedback given with their name. */
export async function popupTimeline(userId: string) {
  const [u] = (await db.execute(sql`
    select u.id, u.name, u.role, d.name as dham, to_char(u.feedback_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as given_at,
      (select f.rating from app_feedback f where f.user_id = u.id and not f.anonymous order by f.created_at limit 1) as rating
    from "user" u left join dham d on d.id = u.dham_id where u.id = ${userId}`)) as unknown as { id: string; name: string; role: string; dham: string | null; given_at: string | null; rating: number | null }[];
  if (!u) return null;
  const events = (await db.execute(sql`
    select kind, via, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from feedback_popup_event where user_id = ${userId} order by created_at, id`)) as unknown as { kind: string; via: string | null; at: string }[];
  // Stored as UTC wall time (written with new Date(), like user.feedback_at).
  const iso = (v: Date | string) => String(v);
  const rows: PopupEventRow[] = events.map((e) => ({ kind: e.kind, via: e.via, at: iso(e.at), rating: e.kind === "given" ? (u.rating == null ? null : Number(u.rating)) : null }));
  // Gave feedback before tracking started: still show it.
  if (u.given_at && !rows.some((r) => r.kind === "given")) rows.unshift({ kind: "given", via: "before", at: iso(u.given_at), rating: u.rating == null ? null : Number(u.rating) });
  return { id: String(u.id), name: u.name, role: u.role, dham: u.dham, events: rows };
}

const FIRST_TEXT: Record<string, string> = { given: "Gave feedback", dismissed: "Maybe later", logout: "Logged out", none: "No answer" };
export const firstText = (f: FirstPopup) => (f ? FIRST_TEXT[f] : "—");

export async function popupExport(u: AppUser, q: Record<string, string>): Promise<ReportSpec> {
  if (u.role !== "admin") throw new Error("not allowed");
  const users = await popupUsers();
  if (!users) throw new Error("feedback_popup_event table missing");
  const t = popupTotals(users, await popupTimes());
  const f = popupFilter(q.show);
  const rows = users.filter((x) => inFilter(x, f)).map((x) => ({
    name: x.name,
    role: roleName(x.role),
    dham: x.dham ?? "—",
    shown: x.shown,
    ignored: x.ignored,
    loggedOut: x.loggedOut,
    first: firstText(x.first),
    feedback: x.givenOn ? `Given · ${fmtDate(x.givenOn)}` : "Not yet",
    google: x.googleOn ? `Opened · ${fmtDate(x.googleOn)}` : "—",
    lastShown: x.lastShown ?? "",
  }));
  return {
    title: "Feedback Popup Tracking",
    filename: `feedback-popup-${f}-${todayIST()}`,
    meta: [
      ["Showing", `${POPUP_FILTERS[f]} · ${rows.length} users`],
      ["Popup shown", `${t.shownTimes} times to ${t.shownUsers} of ${t.users} users (${t.shownLogin} at login, ${t.shownLogout} at log out)`],
      ["Ignored", `${t.ignoredTimes} times by ${t.ignoredUsers} users · ${t.logoutFirst} logged out at the first popup`],
      ["Gave feedback", `${t.gave} users · opened Google review: ${t.google} users`],
      ["Note", "Anonymous feedback shows only as Given here; stars and words are never linked to a name."],
    ],
    sections: [
      {
        name: "Users",
        columns: [
          { header: "Name", key: "name", width: 22 }, { header: "Role", key: "role" }, { header: "Dham", key: "dham", width: 18 },
          { header: "Shown", key: "shown", kind: "int" }, { header: "Ignored", key: "ignored", kind: "int" }, { header: "Logged out", key: "loggedOut", kind: "int" },
          { header: "First popup", key: "first" }, { header: "Feedback", key: "feedback", width: 18 }, { header: "Google review", key: "google", width: 18 },
          { header: "Last shown", key: "lastShown", kind: "date" },
        ],
        rows,
      },
    ],
  };
}
