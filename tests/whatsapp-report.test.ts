/**
 * Daily WhatsApp report: figures, template values, sending (Meta API mocked) and the once-a-day schedule.
 * Needs a DB with demo data and the whatsapp tables:
 *   npx tsx --conditions=react-server tests/whatsapp-report.test.ts
 */
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../src/db";
import { addDays, todayIST } from "../src/lib/format";
import {
  ALL_TEMPLATE_TEXT, DHAM_TEMPLATE_TEXT, allParams, cleanValue, dhamDayFigures, dhamParams, fillTemplate,
  getSettings, nowISTTime, runScheduled, sendDailyReports, waPhone,
} from "../src/lib/whatsapp-report";

const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as T[];
const placeholders = (t: string) => new Set(t.match(/\{\{\d+\}\}/g)).size;

async function main() {
  assert.equal(waPhone("9666750500"), "919666750500");
  assert.equal(waPhone("+91 96667 50500"), "919666750500");
  assert.equal(cleanValue("a\nb\t c     d"), "a b c d");
  assert.equal(cleanValue("   "), "-");

  const date = todayIST();
  const figs = await dhamDayFigures(date);
  assert.ok(figs.length > 0, "active Dhams");
  for (const f of figs) {
    const [x] = await rows<{ qty: number; sales: number }>(sql`
      select coalesce(sum(total_sold),0)::int qty, coalesce(sum(sales_paise),0)::bigint sales from daily_report
      where dham_id = ${f.dhamId} and report_date = ${date} and status in ('submitted','approved')`);
    assert.equal(f.books, Number(x.qty), `${f.dham} books = sum of report totals`);
    assert.equal(f.salesPaise, Number(x.sales), `${f.dham} sales`);
    assert.equal(f.cashPaise + f.upiPaise + f.otherPaise, f.collectedPaise, `${f.dham} cash+upi+other = collected`);
    assert.equal(f.reported + f.notReported.length, f.devotees);
    const p = dhamParams(f, date, "Test App");
    assert.equal(p.length, placeholders(DHAM_TEMPLATE_TEXT), "one value per Sector Sevak placeholder");
    for (const v of p) assert.ok(v && !/[\n\t]| {4,}/.test(v), `clean value: ${JSON.stringify(v)}`);
  }
  const ap = allParams(figs, date, "Test App");
  assert.equal(ap.length, placeholders(ALL_TEMPLATE_TEXT), "one value per Chakra Sevak placeholder");
  for (const f of figs) assert.ok(ap.slice(4).some((v) => v.startsWith(`${f.dham}: `)), "Dham-wise lists every Dham");
  assert.equal(ap[2], String(figs.reduce((a, f) => a + f.books, 0)), "total books");
  // More Dhams than lines: the last line holds the rest, totals unchanged.
  const many = Array.from({ length: 8 }, (_, i) => ({ ...figs[0], dhamId: 100 + i, dham: `D${i}`, books: 10 - i, salesPaise: 1000 }));
  const mp = allParams(many, date, "X");
  assert.equal(mp.length, 10);
  assert.match(mp[9], /^Others \(D5, D6, D7\): 12 books · ₹30$/);
  console.log(fillTemplate(ALL_TEMPLATE_TEXT, ap), "\n---\n", fillTemplate(DHAM_TEMPLATE_TEXT, dhamParams(figs[0], date, "Test App")));

  // Recipients: one Chakra Sevak + one Sector Sevak. Meta API mocked.
  process.env.WHATSAPP_TOKEN = "test-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "123456";
  const [admin] = await rows<{ id: string }>(sql`select id from "user" where role = 'admin' and phone is not null limit 1`);
  const [mgr] = await rows<{ id: string; dham_id: number }>(sql`select id, dham_id from "user" where role = 'manager' and phone is not null and dham_id is not null limit 1`);
  await db.delete(schema.whatsappRecipient);
  await db.insert(schema.whatsappRecipient).values([{ userId: admin.id, addedBy: admin.id }, { userId: mgr.id, addedBy: admin.id }]);
  type Body = { to: string; template: { name: string; language: { code: string }; components: { parameters: { text: string }[] }[] } };
  const calls: { url: string; auth: string; body: Body }[] = [];
  let failNext = false;
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    calls.push({ url: String(u), auth: String((init.headers as Record<string, string>).Authorization), body: JSON.parse(String(init.body)) });
    if (failNext) { failNext = false; return Response.json({ error: { code: 132001, message: "Template name does not exist in the translation" } }, { status: 404 }); }
    return Response.json({ messages: [{ id: "wamid.x" }] });
  }) as typeof fetch;

  const s = await getSettings();
  const res = await sendDailyReports(date, { settings: s });
  assert.equal(res.length, 2);
  assert.ok(res.every((r) => r.ok), JSON.stringify(res));
  assert.match(calls[0].url, /graph\.facebook\.com\/v\d+\.\d+\/123456\/messages/);
  assert.equal(calls[0].auth, "Bearer test-token");
  const toAll = calls.find((c) => c.body.template.name === "all_dhams_daily_sales")!;
  const toDham = calls.find((c) => c.body.template.name === "dham_daily_sales")!;
  assert.ok(toAll && toDham, "each role gets its template");
  assert.equal(toAll.body.template.components[0].parameters.length, 10);
  assert.equal(toDham.body.template.components[0].parameters.length, 16);
  const own = figs.find((f) => f.dhamId === Number(mgr.dham_id))!;
  assert.equal(toDham.body.template.components[0].parameters[0].text, s.appName, "app name first");
  assert.equal(toDham.body.template.components[0].parameters[1].text, own.dham, "Sector Sevak gets own Dham");

  // A Meta error is recorded on the person.
  failNext = true;
  const bad = await sendDailyReports(date, { onlyUserId: mgr.id, settings: s });
  assert.equal(bad[0].ok, false);
  const [rec] = await rows<{ last_result: string }>(sql`select last_result from whatsapp_recipient where user_id = ${mgr.id}`);
  assert.match(rec.last_result, /132001/);

  // Schedule: off → nothing; too early → nothing; after time → sends once; again → nothing.
  const W = schema.whatsappSettings;
  await db.update(W).set({ isEnabled: false, lastSentFor: null, sendTime: "08:00", reportDay: "yesterday" }).where(eq(W.id, 1));
  let n = calls.length;
  assert.equal((await runScheduled()).status, "off");
  await db.update(W).set({ isEnabled: true, sendTime: "23:59" }).where(eq(W.id, 1));
  if (nowISTTime() < "23:59") assert.equal((await runScheduled()).status, "too_early");
  assert.equal(calls.length, n);
  await db.update(W).set({ sendTime: "00:00" }).where(eq(W.id, 1));
  const [r1, r2] = await Promise.all([runScheduled(), runScheduled()]);
  const sent = [r1, r2].filter((r) => r.status === "sent");
  assert.equal(sent.length, 1, "two triggers at once send only once");
  assert.equal(calls.length, n + 2, "both recipients got it once");
  assert.equal(sent[0].status === "sent" && sent[0].date, addDays(todayIST(), -1), "covers the previous day");
  n = calls.length;
  assert.equal((await runScheduled()).status, "already_sent");
  assert.equal(calls.length, n);
  const after = await getSettings();
  assert.equal(after.lastSentFor, todayIST());
  assert.match(after.lastRunResult ?? "", /2 of 2 sent/);

  // Any person, with a chosen template and Dham: a devotee gets All Dhams, the Sector Sevak another Dham.
  const [dev] = await rows<{ id: string }>(sql`select id from "user" where role = 'devotee' and phone is not null limit 1`);
  const other = figs.find((f) => f.dhamId !== Number(mgr.dham_id))!;
  await db.insert(schema.whatsappRecipient).values({ userId: dev.id, addedBy: admin.id, report: "all" });
  await db.update(schema.whatsappRecipient).set({ report: "dham", dhamId: other.dhamId }).where(eq(schema.whatsappRecipient.userId, mgr.id));
  n = calls.length;
  const chosen = await sendDailyReports(date, { settings: s });
  assert.equal(chosen.length, 3);
  assert.ok(chosen.every((r) => r.ok), JSON.stringify(chosen));
  const got = calls.slice(n);
  assert.equal(got.filter((c) => c.body.template.name === "all_dhams_daily_sales").length, 2, "Chakra Sevak (old row) + devotee get All Dhams");
  const mgrCall = got.find((c) => c.body.template.name === "dham_daily_sales")!;
  assert.equal(mgrCall.body.template.components[0].parameters[1].text, other.dham, "Sector Sevak gets the Dham chosen for them");
  // A one-Dham choice without a Dham (and a person without one) fails clearly instead of sending.
  await db.update(schema.whatsappRecipient).set({ report: "dham", dhamId: null }).where(eq(schema.whatsappRecipient.userId, dev.id));
  const [devRow] = await rows<{ dham_id: number | null }>(sql`select dham_id from "user" where id = ${dev.id}`);
  if (devRow.dham_id == null) {
    const [r] = await sendDailyReports(date, { settings: s, onlyUserId: dev.id });
    assert.equal(r.ok, false);
  }

  // Dry run sends nothing and returns previews.
  n = calls.length;
  await db.update(schema.whatsappRecipient).set({ report: "all" }).where(eq(schema.whatsappRecipient.userId, dev.id));
  const dry = await sendDailyReports(date, { dryRun: true });
  assert.equal(calls.length, n);
  assert.ok(dry.every((r) => r.preview?.includes("Report from Gaurangadham Grantha Seva")));

  await db.delete(schema.whatsappRecipient);
  await db.update(W).set({ isEnabled: false, lastSentFor: null, lastRunAt: null, lastRunResult: null, sendTime: "08:00" }).where(eq(W.id, 1));
  console.log("\nwhatsapp-report: all checks passed");
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
