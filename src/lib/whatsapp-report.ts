import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, fmtDate, inr, num, todayIST } from "./format";
import { driveOn, leaderboard } from "./sankalp";
import type { SankalpRow } from "./sankalp-math";

type Row = Record<string, unknown>;
const rows = async <T = Row>(q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as T[];

/** Sent reports only: drafts, returned and rejected ones are not counted (same as Daily Closing). */
const COUNTED = sql`('submitted','approved')`;

export type DhamDay = {
  dhamId: number;
  dham: string;
  books: number;
  big: number;
  small: number;
  salesPaise: number;
  collectedPaise: number;
  cashPaise: number;
  upiPaise: number;
  otherPaise: number;
  stallBooks: number;
  stallPaise: number;
  submittedPaise: number;
  devotees: number;
  reported: number;
  waiting: number;
  notReported: string[];
  /** Top 5 books of the day. */
  top: { title: string; qty: number; amount: number }[];
  /** Every book sold that day (for the all-Dhams top list). */
  titles: { title: string; qty: number; amount: number }[];
};

/** One day's sales figures for the given Dhams. */
export async function dhamDayFigures(date: string, dhamIds?: number[]): Promise<DhamDay[]> {
  const dhams = await db
    .select({ id: schema.dham.id, name: schema.dham.name })
    .from(schema.dham)
    .where(dhamIds ? and(eq(schema.dham.isActive, true), inArray(schema.dham.id, dhamIds.length ? dhamIds : [-1])) : eq(schema.dham.isActive, true))
    .orderBy(schema.dham.name);
  if (!dhams.length) return [];
  const ids = sql.join(dhams.map((d) => sql`${d.id}`), sql`, `);

  const [reports, sizes, tops, stalls, money, people] = await Promise.all([
    rows<{ dham_id: number; reports: number; waiting: number; sales: number; collected: number; cash: number; upi: number }>(sql`
      select r.dham_id, count(*)::int reports,
        count(*) filter (where r.status = 'submitted')::int waiting,
        coalesce(sum(r.sales_paise),0)::bigint sales,
        coalesce(sum(r.collected_paise),0)::bigint collected,
        coalesce(sum(case r.payment_mode when 'cash' then r.collected_paise when 'split' then coalesce(r.cash_paise,0) else 0 end),0)::bigint cash,
        coalesce(sum(case r.payment_mode when 'upi' then r.collected_paise when 'split' then coalesce(r.upi_paise,0) else 0 end),0)::bigint upi
      from daily_report r
      where r.dham_id in (${ids}) and r.report_date = ${date} and r.status in ${COUNTED}
      group by r.dham_id`),
    rows<{ dham_id: number; size: string; qty: number }>(sql`
      select r.dham_id, b.size, coalesce(sum(l.sold_qty),0)::int qty
      from daily_report r join daily_report_line l on l.report_id = r.id join book b on b.id = l.book_id
      where r.dham_id in (${ids}) and r.report_date = ${date} and r.status in ${COUNTED}
      group by r.dham_id, b.size`),
    rows<{ dham_id: number; title: string; qty: number; amount: number }>(sql`
      select r.dham_id, b.title, sum(l.sold_qty)::int qty, sum(l.amount_paise)::bigint amount
      from daily_report r join daily_report_line l on l.report_id = r.id join book b on b.id = l.book_id
      where r.dham_id in (${ids}) and r.report_date = ${date} and r.status in ${COUNTED} and l.sold_qty > 0
      group by r.dham_id, b.title`),
    rows<{ dham_id: number; qty: number; amount: number }>(sql`
      select su.dham_id, coalesce(sum(sl.qty),0)::int qty, coalesce(sum(sl.amount_paise),0)::bigint amount
      from stall_sale ss join stall_sale_line sl on sl.sale_id = ss.id join "user" su on su.id = ss.recipient_id
      where su.dham_id in (${ids}) and (ss.created_at at time zone 'Asia/Kolkata')::date = ${date}
      group by su.dham_id`),
    rows<{ dham_id: number; amount: number }>(sql`
      select dham_id, coalesce(sum(amount_paise),0)::bigint amount from money_submission
      where dham_id in (${ids}) and submission_date = ${date} and status <> 'disputed'
      group by dham_id`),
    rows<{ dham_id: number; name: string; reported: boolean }>(sql`
      select u.dham_id, u.name, exists (
        select 1 from daily_report r where r.devotee_id = u.id and r.report_date = ${date} and r.status in ${COUNTED}
      ) reported
      from "user" u
      where u.dham_id in (${ids}) and u.role = 'devotee' and u.is_active and u.approval_status = 'approved' and u.can_distribute_books
      order by u.name`),
  ]);

  const out: Omit<DhamDay, "top">[] = dhams.map((d) => {
    const r = reports.find((x) => Number(x.dham_id) === d.id);
    const big = sizes.filter((x) => Number(x.dham_id) === d.id && x.size === "big").reduce((a, x) => a + Number(x.qty), 0);
    const small = sizes.filter((x) => Number(x.dham_id) === d.id && x.size !== "big").reduce((a, x) => a + Number(x.qty), 0);
    const st = stalls.find((x) => Number(x.dham_id) === d.id);
    const ppl = people.filter((x) => Number(x.dham_id) === d.id);
    const collected = Number(r?.collected ?? 0);
    const cash = Number(r?.cash ?? 0);
    const upi = Number(r?.upi ?? 0);
    return {
      dhamId: d.id,
      dham: d.name,
      books: big + small,
      big,
      small,
      salesPaise: Number(r?.sales ?? 0),
      collectedPaise: collected,
      cashPaise: cash,
      upiPaise: upi,
      otherPaise: Math.max(collected - cash - upi, 0),
      stallBooks: Number(st?.qty ?? 0),
      stallPaise: Number(st?.amount ?? 0),
      submittedPaise: Number(money.find((x) => Number(x.dham_id) === d.id)?.amount ?? 0),
      devotees: ppl.length,
      reported: ppl.filter((p) => p.reported).length,
      waiting: Number(r?.waiting ?? 0),
      notReported: ppl.filter((p) => !p.reported).map((p) => p.name),
      titles: tops
        .filter((x) => Number(x.dham_id) === d.id)
        .map((x) => ({ title: x.title, qty: Number(x.qty), amount: Number(x.amount) }))
        .sort(byQty),
    };
  });
  return out.map((f) => ({ ...f, top: f.titles.slice(0, 5) }));
}

const byQty = (a: { qty: number; title: string }, b: { qty: number; title: string }) => b.qty - a.qty || a.title.localeCompare(b.title);
const books = (n: number) => `${num(n)} ${n === 1 ? "book" : "books"}`;

/* ---------------- Template values ---------------- */
// Meta approves the template wording; only these values change. {{1}} is the app name, so one
// business number (Manima AI-Tech Solutions) can send reports for several apps. WhatsApp refuses values that are
// empty or hold line breaks, tabs or more than 4 spaces in a row, so every value is one clean line.

/** Body text of the two templates, exactly as submitted to Meta (used for the in-app preview). */
export const DHAM_TEMPLATE_TEXT = `📚 Report from {{1}}
🛕 Daily Sales: {{2}}
📅 {{3}}

📖 Books distributed: {{4}} (Big {{5}} · Small {{6}})
💵 Sales value: {{7}}
💰 Collected: {{8}} (Cash {{9}} · UPI {{10}})
🎪 Shared stall: {{11}}
🏦 Money submitted: {{12}}
👥 Devotees reported: {{13}}
⏳ Waiting for review: {{14}}
❗ Not reported: {{15}}
🏆 Top books: {{16}}

For more details, log in: https://books.manima.co.in/

Sent by Manima AI-Tech Solutions`;

export const ALL_TEMPLATE_TEXT = `📚 Report from {{1}}
🛕 All Dhams Daily Sales
📅 {{2}}

📖 Total books distributed: {{3}}
💵 Total sales value: {{4}}

🛕 Dham-wise
1. {{5}}
2. {{6}}
3. {{7}}
4. {{8}}
5. {{9}}
6. {{10}}

For more details, log in: https://books.manima.co.in/

Sent by Manima AI-Tech Solutions`;

/* v2 templates (Dec 2026): Big/Small books and each Dham's sankalp for the running Drive.
   The app uses these layouts when the template name in settings ends with "_v2". */
export const DHAM_TEMPLATE_TEXT_V2 = `📚 Report from {{1}}
🛕 Daily Sales: {{2}}
📅 {{3}}

📖 Books distributed: {{4}} (Big {{5}} · Small {{6}})
🎯 Sankalp: {{7}}
📈 Progress: {{8}}
💵 Sales value: {{9}}
💰 Collected: {{10}} (Cash {{11}} · UPI {{12}})
🎪 Shared stall: {{13}}
🏦 Money submitted: {{14}}
👥 Devotees reported: {{15}}
⏳ Waiting for review: {{16}}
❗ Not reported: {{17}}
🏆 Top books: {{18}}

For more details, log in: https://books.manima.co.in/

Sent by Manima AI-Tech Solutions`;

export const ALL_TEMPLATE_TEXT_V2 = `📚 Report from {{1}}
🛕 All Dhams Daily Sales
📅 {{2}}
🎯 Drive: {{3}}

📖 Total books: {{4}}
💵 Total sales value: {{5}}

🛕 Dham-wise
1. {{6}}
🎯 Sankalp: {{7}}
2. {{8}}
🎯 Sankalp: {{9}}
3. {{10}}
🎯 Sankalp: {{11}}
4. {{12}}
🎯 Sankalp: {{13}}
5. {{14}}
🎯 Sankalp: {{15}}
6. {{16}}
🎯 Sankalp: {{17}}

For more details, log in: https://books.manima.co.in/

Sent by Manima AI-Tech Solutions`;

export const isV2 = (template: string) => /_v2$/i.test(template.trim());

/** Sankalp progress of the Drive running on `date`, counted from the Drive's start up to `date` (same as the Sankalp page). */
export type SankalpDay = { drive: string | null; rows: SankalpRow[] };
export async function sankalpOn(date: string, dhamId?: number): Promise<SankalpDay> {
  const c = await driveOn(date, dhamId);
  return c ? { drive: c.name, rows: await leaderboard(c, date) } : { drive: null, rows: [] };
}

const pctText = (p: number) => `${Number.isInteger(p) ? p : p.toFixed(1)}%`;
/** "Big 320/500 · Small 1,450/2,000 · 69.7%" for one Dham, or why there is none. */
function sankalpShort(sk: SankalpDay, dhamId: number) {
  if (!sk.drive) return "No Drive running";
  const r = sk.rows.find((x) => x.dhamId === dhamId);
  if (!r || r.pct == null) return "No sankalp set";
  return `Big ${num(r.big)}/${num(r.bigTarget!)} · Small ${num(r.small)}/${num(r.smallTarget!)} · ${pctText(r.pct)}`;
}

/** Dham lines in the Chakra Sevak template. With more Dhams, the last line holds the rest together. */
export const DHAM_SLOTS = 6;


/** One clean line WhatsApp accepts: no line breaks/tabs, no long space runs, never empty, not too long. */
export function cleanValue(v: string, max = 600) {
  const t = v.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  if (!t) return "-";
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

function topLine(list: { title: string; qty: number }[]) {
  return list.length ? list.slice(0, 5).map((t) => `${t.title} ${num(t.qty)}`).join(" · ") : "None";
}

/** Values {{1}}…{{16}} of the Sector Sevak template ({{1}} = app name). */
export function dhamParams(f: DhamDay, date: string, appName: string): string[] {
  const shownNames = f.notReported.slice(0, 15).join(", ") + (f.notReported.length > 15 ? ` and ${f.notReported.length - 15} more` : "");
  return [
    appName,
    f.dham,
    fmtDate(date),
    num(f.books),
    num(f.big),
    num(f.small),
    inr(f.salesPaise),
    inr(f.collectedPaise),
    inr(f.cashPaise),
    inr(f.upiPaise),
    f.stallBooks || f.stallPaise ? `${books(f.stallBooks)} · ${inr(f.stallPaise)}` : "None",
    inr(f.submittedPaise),
    `${num(f.reported)} of ${num(f.devotees)}`,
    num(f.waiting),
    f.notReported.length ? shownNames : "None",
    topLine(f.top),
  ].map((v) => cleanValue(v));
}

/** Values {{1}}…{{10}} of the Chakra Sevak (all Dhams) template ({{1}} = app name): totals, then one line per Dham. */
export function allParams(all: DhamDay[], date: string, appName: string): string[] {
  const ranked = [...all].sort((a, b) => b.books - a.books || a.dham.localeCompare(b.dham));
  const line = (f: DhamDay) => `${f.dham}: ${books(f.books)} · ${inr(f.salesPaise)}`;
  const slots: string[] = ranked.slice(0, DHAM_SLOTS).map(line);
  if (ranked.length > DHAM_SLOTS) {
    const rest = ranked.slice(DHAM_SLOTS - 1);
    slots[DHAM_SLOTS - 1] = `Others (${rest.map((f) => f.dham).join(", ")}): ${books(rest.reduce((a, f) => a + f.books, 0))} · ${inr(rest.reduce((a, f) => a + f.salesPaise, 0))}`;
  }
  while (slots.length < DHAM_SLOTS) slots.push("-");
  return [
    appName,
    fmtDate(date),
    num(all.reduce((a, f) => a + f.books, 0)),
    inr(all.reduce((a, f) => a + f.salesPaise, 0)),
    ...slots,
  ].map((v) => cleanValue(v));
}

/** Values {{1}}…{{18}} of the v2 Sector Sevak template: v1 values plus sankalp ({{7}}) and progress ({{8}}). */
export function dhamParamsV2(f: DhamDay, date: string, appName: string, sk: SankalpDay): string[] {
  const v1 = dhamParams(f, date, appName);
  const r = sk.rows.find((x) => x.dhamId === f.dhamId);
  const ranked = sk.rows.filter((x) => x.rank).length;
  const progress = !sk.drive ? "-"
    : !r || r.pct == null ? "No sankalp set for this Dham"
    : `Big ${num(r.big)} of ${num(r.bigTarget!)} · Small ${num(r.small)} of ${num(r.smallTarget!)} · ${pctText(r.pct)} achieved · Rank ${r.rank} of ${ranked}`;
  return [...v1.slice(0, 6), sk.drive ?? "No Drive running", progress, ...v1.slice(6)].map((v) => cleanValue(v));
}

/** Values {{1}}…{{17}} of the v2 Chakra Sevak template: totals with Big/Small, then two lines per Dham (sales, sankalp). */
export function allParamsV2(all: DhamDay[], date: string, appName: string, sk: SankalpDay): string[] {
  const ranked = [...all].sort((a, b) => b.books - a.books || a.dham.localeCompare(b.dham));
  const sizes = (big: number, small: number) => `(Big ${num(big)} · Small ${num(small)})`;
  const line = (f: DhamDay) => `${f.dham}: ${books(f.books)} ${sizes(f.big, f.small)} · ${inr(f.salesPaise)}`;
  const slots: string[][] = ranked.slice(0, DHAM_SLOTS).map((f) => [line(f), sankalpShort(sk, f.dhamId)]);
  if (ranked.length > DHAM_SLOTS) {
    const rest = ranked.slice(DHAM_SLOTS - 1);
    const sum = (k: "books" | "big" | "small" | "salesPaise") => rest.reduce((a, f) => a + f[k], 0);
    slots[DHAM_SLOTS - 1] = [
      `Others (${rest.map((f) => f.dham).join(", ")}): ${books(sum("books"))} ${sizes(sum("big"), sum("small"))} · ${inr(sum("salesPaise"))}`,
      rest.map((f) => `${f.dham} ${sankalpShort(sk, f.dhamId)}`).join("; "),
    ];
  }
  while (slots.length < DHAM_SLOTS) slots.push(["-", "-"]);
  const total = (k: "books" | "big" | "small" | "salesPaise") => all.reduce((a, f) => a + f[k], 0);
  return [
    appName,
    fmtDate(date),
    sk.drive ?? "No Drive running",
    `${num(total("books"))} ${sizes(total("big"), total("small"))}`,
    inr(total("salesPaise")),
    ...slots.flat(),
  ].map((v) => cleanValue(v));
}

/** The message as the person will see it (template text with values filled in). */
export function fillTemplate(text: string, params: string[]) {
  return text.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] ?? "");
}

/* ---------------- Sending (Meta WhatsApp Cloud API) ---------------- */

/** WhatsApp number without "+", e.g. 919666750500, for an Indian 10-digit number. */
export function waPhone(phone: string) {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d;
}

export function whatsappConfigured() {
  return !!process.env.WHATSAPP_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID;
}

/** Sends one approved template. The token stays on the server; only the number and values go to Meta. */
export async function sendTemplate(phone: string, template: string, lang: string, params: string[]): Promise<{ ok: boolean; info: string }> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return { ok: false, info: "WhatsApp is not connected yet (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID missing in Vercel)." };
  const version = process.env.WHATSAPP_API_VERSION || "v23.0";
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: waPhone(phone),
        type: "template",
        template: {
          name: template,
          language: { code: lang },
          components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_data?: { details?: string } } };
    if (res.ok) return { ok: true, info: "ok" };
    const e = body.error;
    return { ok: false, info: `Meta error${e?.code ? ` ${e.code}` : ""}: ${e?.error_data?.details || e?.message || `HTTP ${res.status}`}`.slice(0, 300) };
  } catch (e) {
    return { ok: false, info: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------------- Settings, recipients and the daily run ---------------- */

export type WaSettings = typeof schema.whatsappSettings.$inferSelect;

export async function getSettings(): Promise<WaSettings> {
  const [s] = await db.select().from(schema.whatsappSettings).where(eq(schema.whatsappSettings.id, 1));
  if (s) return s;
  const [made] = await db.insert(schema.whatsappSettings).values({ id: 1 }).onConflictDoNothing().returning();
  return made ?? (await db.select().from(schema.whatsappSettings).where(eq(schema.whatsappSettings.id, 1)))[0];
}

/** The day a report sent on `today` covers. */
export function reportDateFor(s: Pick<WaSettings, "reportDay">, today = todayIST()) {
  return s.reportDay === "today" ? today : addDays(today, -1);
}

/** Current time in India as "HH:MM". */
export function nowISTTime(d = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

export type Recipient = {
  id: number; userId: string; name: string; phone: string | null; role: string;
  /** Person's own Dham. */ userDhamId: number | null;
  report: "dham" | "all" | null; dhamId: number | null;
};

/** Which report a recipient gets: their chosen template and Dham, or (older rows) by role. */
export function reportOf(r: Pick<Recipient, "role" | "userDhamId" | "report" | "dhamId">): { report: "dham" | "all"; dhamId: number | null } {
  const report = r.report ?? (r.role === "admin" ? "all" : "dham");
  return { report, dhamId: report === "all" ? null : r.dhamId ?? r.userDhamId };
}

/** Recipients that are ON and whose person is still active. Anyone in the app can be one. */
export async function activeRecipients(): Promise<Recipient[]> {
  return db
    .select({
      id: schema.whatsappRecipient.id,
      userId: schema.whatsappRecipient.userId,
      name: schema.user.name,
      phone: schema.user.phone,
      role: schema.user.role,
      userDhamId: schema.user.dhamId,
      report: schema.whatsappRecipient.report,
      dhamId: schema.whatsappRecipient.dhamId,
    })
    .from(schema.whatsappRecipient)
    .innerJoin(schema.user, eq(schema.user.id, schema.whatsappRecipient.userId))
    .where(and(eq(schema.whatsappRecipient.isActive, true), eq(schema.user.isActive, true)));
}

/** Template name and values for one report choice: "all" = all Dhams, "dham" = that one Dham. */
export async function messageFor(
  choice: { report: "dham" | "all"; dhamId: number | null },
  date: string,
  s: Pick<WaSettings, "dhamTemplate" | "allTemplate" | "appName">,
  cache: { all?: DhamDay[]; sk?: Map<string, SankalpDay> } = {},
) {
  cache.all ??= await dhamDayFigures(date);
  cache.sk ??= new Map();
  const sankalp = async (dhamId?: number) => {
    const k = String(dhamId ?? "all");
    if (!cache.sk!.has(k)) cache.sk!.set(k, await sankalpOn(date, dhamId));
    return cache.sk!.get(k)!;
  };
  if (choice.report === "all") {
    if (isV2(s.allTemplate)) {
      const params = allParamsV2(cache.all, date, s.appName, await sankalp());
      return { template: s.allTemplate, params, preview: fillTemplate(ALL_TEMPLATE_TEXT_V2, params) };
    }
    const params = allParams(cache.all, date, s.appName);
    return { template: s.allTemplate, params, preview: fillTemplate(ALL_TEMPLATE_TEXT, params) };
  }
  const own = cache.all.find((f) => f.dhamId === choice.dhamId);
  if (!own) return null;
  if (isV2(s.dhamTemplate)) {
    const params = dhamParamsV2(own, date, s.appName, await sankalp(own.dhamId));
    return { template: s.dhamTemplate, params, preview: fillTemplate(DHAM_TEMPLATE_TEXT_V2, params) };
  }
  const params = dhamParams(own, date, s.appName);
  return { template: s.dhamTemplate, params, preview: fillTemplate(DHAM_TEMPLATE_TEXT, params) };
}

/** Sends one day's report to every active recipient (or one person) and records the result on each. */
export async function sendDailyReports(date: string, opts: { dryRun?: boolean; onlyUserId?: string; settings?: WaSettings } = {}) {
  const s = opts.settings ?? (await getSettings());
  const recipients = (await activeRecipients()).filter((r) => !opts.onlyUserId || r.userId === opts.onlyUserId);
  const cache: Parameters<typeof messageFor>[3] = {};
  const results: { name: string; ok: boolean; info: string; preview?: string }[] = [];
  for (const r of recipients) {
    const m = await messageFor(reportOf(r), date, s, cache);
    if (!m) { results.push({ name: r.name, ok: false, info: "No active Dham chosen for this person." }); continue; }
    if (!r.phone) { results.push({ name: r.name, ok: false, info: "No phone number saved for this person." }); continue; }
    if (opts.dryRun) { results.push({ name: r.name, ok: true, info: "dry run", preview: m.preview }); continue; }
    const res = await sendTemplate(r.phone, m.template, s.templateLang, m.params);
    await db.update(schema.whatsappRecipient)
      .set({ lastResult: res.info.slice(0, 300), ...(res.ok ? { lastSentAt: new Date() } : {}) })
      .where(eq(schema.whatsappRecipient.id, r.id));
    results.push({ name: r.name, ...res });
  }
  return results;
}

/**
 * Called by the schedulers (cron-job.org every 15 min, Vercel once a night as backup).
 * Sends once per IST day, at or after the time the admin set. Safe to call any number of times.
 */
export async function runScheduled(now = new Date()) {
  const s = await getSettings();
  if (!s.isEnabled) return { status: "off" as const };
  const today = todayIST();
  if (s.lastSentFor === today) return { status: "already_sent" as const, today };
  if (nowISTTime(now) < s.sendTime) return { status: "too_early" as const, sendTime: s.sendTime };
  // Claim today's send in one statement, so two triggers at the same moment can't both send.
  const claimed = await db.update(schema.whatsappSettings)
    .set({ lastSentFor: today, lastRunAt: new Date() })
    .where(and(eq(schema.whatsappSettings.id, 1), sql`${schema.whatsappSettings.lastSentFor} is distinct from ${today}`))
    .returning({ id: schema.whatsappSettings.id });
  if (!claimed.length) return { status: "already_sent" as const, today };
  const date = reportDateFor(s, today);
  const results = await sendDailyReports(date, { settings: s });
  const okCount = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  const summary = `${okCount} of ${results.length} sent` + (failed.length ? `. Failed: ${failed.map((f) => `${f.name} (${f.info})`).join("; ")}` : "");
  await db.update(schema.whatsappSettings).set({ lastRunResult: summary.slice(0, 1000) }).where(eq(schema.whatsappSettings.id, 1));
  return { status: "sent" as const, date, results };
}
