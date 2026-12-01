"""E2E: next phase — size required, Dham totals, sales switch + edit, Quick Send/Return, Sankalp, Central Store.
Run on a fresh local DB (npm run db:reset) with `npm start`. Never against production."""
import re, subprocess
from playwright.sync_api import sync_playwright, expect

B = "http://localhost:3000"
def q(s): return subprocess.run(["psql", "-h", "localhost", "-U", "postgres", "-d", "gaurangadham", "-tAc", s], capture_output=True, text=True).stdout.strip()
res = []
def check(n, ok, info=""):
    res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n + (f"  [{info}]" if info and not ok else ""))
def settle(pg):
    pg.wait_for_load_state("networkidle")
    try: pg.locator(".logo3d").first.wait_for(state="detached", timeout=15000)
    except Exception: pass
def login(b, u, pw):
    c = b.new_context(viewport={"width": 1280, "height": 900}); c.add_init_script("sessionStorage.setItem('gb-intro-seen','1')")
    pg = c.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)[:150]))
    pg.goto(B + "/login"); pg.fill("#identifier", u); pg.fill("#password", pw); pg.click("button:has-text('Log in')")
    pg.wait_for_url(re.compile("/(dashboard|welcome)"))
    if "/welcome" in pg.url: pg.click("text=Skip the tour"); pg.wait_for_url(re.compile("/dashboard"))
    settle(pg); return pg
def go(pg, p): pg.goto(B + p); settle(pg)
def msg(pg, pat, t=20000):
    try: expect(pg.get_by_text(re.compile(pat)).first).to_be_visible(timeout=t); return True
    except Exception: return False
def uid(ph): return q(f"select id from \"user\" where phone='{ph}'")
def hold(holder, book): return int(q(f"select coalesce(sum(case when to_holder='{holder}' then qty else -qty end),0) from stock_movement where book_id={book} and '{holder}' in (to_holder, from_holder)") or 0)
PQ = q("select id from book where title='Perfect Questions, Perfect Answers' and language='English'")
HYD = q("select id from dham where name='Hyderabad Dham'")
HARI, GOV, LAK = uid("9000000013"), uid("9000000011"), uid("9000000012")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/opt/pw-browsers/chromium-1243/chrome-linux64/chrome")
    adm, m = login(b, "9000000001", "admin123"), login(b, "9000000002", "manager123")

    # F1 size required
    go(adm, "/books"); adm.fill("[name=title] >> nth=0", "No Size Book"); adm.fill("[name=sku] >> nth=0", "NOSIZE-1"); adm.fill("#price-new", "50")
    adm.click("button:has-text('Add Book')")
    check("F1 book without size refused", msg(adm, "choose Big book or Small book") and q("select count(*) from book where sku='NOSIZE-1'") == "0")

    # F2 Sevak sees every Dham's totals, money only for own
    go(m, "/distribution")
    rows = m.locator("[data-testid=dham-row]")
    check("F2 Sevak sees all Dhams", "/distribution" in m.url and rows.count() == int(q("select count(*) from dham where is_active")))
    other = [rows.nth(i).inner_text() for i in range(rows.count()) if "Your Dham" not in rows.nth(i).inner_text()]
    check("F2 no money for other Dhams", other and all("₹" not in t for t in other))
    go(m, f"/distribution/{q('select id from dham where id<>' + HYD + ' and is_active limit 1')}")
    check("F2 other Dham detail denied", m.get_by_text("Who distributed").count() == 0 or "404" in m.content())

    # F3 daily sales recorded at once (switch OFF by default)
    hari = login(b, "9000000013", "devotee123")
    before = hold(f"devotee:{HARI}", PQ)
    go(hari, "/my/sales"); hari.fill("#venue_0_name", "Ameerpet")
    hari.get_by_label("Perfect Questions, Perfect Answers (English) sold at place 1", exact=True).fill("3")
    hari.click("button:has-text('Send ✓')"); msg(hari, "saved")
    r = q(f"select id||'|'||status from daily_report where devotee_id='{HARI}' order by id desc limit 1"); rid = r.split("|")[0]
    check("F3 report recorded at once (no approval)", r.endswith("|approved") and hold(f"devotee:{HARI}", PQ) == before - 3, r)
    # F5 edit sent report
    go(hari, "/my/sales"); hari.click("[data-testid=edit-report]"); settle(hari)
    hari.get_by_label("Perfect Questions, Perfect Answers (English) sold at place 1", exact=True).fill("5")
    hari.click("button:has-text('Send ✓')"); msg(hari, "saved")
    check("F5 edit applied to stock + revision kept", hold(f"devotee:{HARI}", PQ) == before - 5 and q(f"select revision from daily_report where id={rid}") == "1"
          and q(f"select count(*) from daily_report_revision where report_id={rid}") == "1")
    go(m, f"/reports/{rid}")
    check("F5 Sevak sees Edited badge", m.locator("[data-testid=edited-badge]").count() == 1)
    m.click("[data-testid=reopen-report]"); m.fill("textarea[name=note]", "Recount please"); m.click("button:has-text('Send back for correction')"); msg(m, "Sent back")
    check("F5 Sevak correction reverses stock", q(f"select status from daily_report where id={rid}") == "changes_required" and hold(f"devotee:{HARI}", PQ) == before)
    # switch ON: old approval flow
    go(m, "/dham-settings"); m.locator(f"[data-testid=sevak_checks_sales-{HYD}] button").click(); msg(m, "checks daily sales: ON")
    lak = login(b, "9000000012", "devotee123")
    go(lak, "/my/sales?date=" + q("select ((now() at time zone 'Asia/Kolkata')::date - 6)::text")); lak.fill("#venue_0_name", "Kukatpally")
    lak.get_by_label("Perfect Questions, Perfect Answers (English) sold at place 1", exact=True).fill("1"); lak.click("button:has-text('Send ✓')"); msg(lak, "saved")
    check("F3 switch ON → waits for Sevak", q(f"select status from daily_report where devotee_id='{LAK}' order by id desc limit 1") == "submitted")
    go(m, "/dham-settings"); m.locator(f"[data-testid=sevak_checks_sales-{HYD}] button").click(); msg(m, "OFF")

    # Quick Send devotee → devotee, then Yes received
    gov = login(b, "9000000011", "devotee123")
    g0, l0 = hold(f"devotee:{GOV}", PQ), hold(f"devotee:{LAK}", PQ)
    go(gov, "/transfers/send"); gov.select_option("[data-testid=quick-to]", label="Lakshmi Reddy"); gov.fill(f"[data-testid=quick-{PQ}]", "2"); gov.click("button:has-text('Send Books')")
    check("QS sent, on the way", msg(gov, "books sent") and hold(f"devotee:{GOV}", PQ) == g0 - 2 and hold(f"devotee:{LAK}", PQ) == l0)
    tid = q(f"select id from dham_transfer where mode='quick' order by id desc limit 1")
    go(lak, f"/transfers/{tid}"); lak.click("button:has-text('Yes, I received')"); settle(lak); lak.wait_for_timeout(1000)
    check("QS one tap received", hold(f"devotee:{LAK}", PQ) == l0 + 2 and q(f"select status from dham_transfer where id={tid}") == "completed")
    go(gov, "/transfers/send"); gov.select_option("[data-testid=quick-to]", label="Lakshmi Reddy"); gov.fill(f"[data-testid=quick-{PQ}]", "1"); gov.click("button:has-text('Send Books')"); msg(gov, "books sent")
    tid2 = q("select id from dham_transfer where mode='quick' order by id desc limit 1")
    go(gov, f"/transfers/{tid2}"); gov.click("button:has-text('Recall these books')"); settle(gov); gov.wait_for_timeout(800)
    check("QS recall returns books", hold(f"devotee:{GOV}", PQ) == g0 - 2 and q(f"select status from dham_transfer where id={tid2}") == "cancelled")
    go(gov, "/transfers/send"); gov.fill(f"[data-testid=quick-{PQ}]", "9999"); gov.select_option("[data-testid=quick-to]", label="Lakshmi Reddy"); gov.click("button:has-text('Send Books')")
    check("QS can't send more than free", msg(gov, "don't have that many"))
    # Return to Sevak
    go(gov, "/transfers/send"); gov.select_option("[data-testid=quick-to]", value="return"); gov.fill(f"[data-testid=quick-{PQ}]", "1"); gov.click("button:has-text('Send Books')"); msg(gov, "books sent")
    tid3 = q("select id from dham_transfer where mode='return' order by id desc limit 1"); s0 = hold(f"dham:{HYD}", PQ)
    go(m, f"/transfers/{tid3}"); m.click("button:has-text('Yes, I received')"); settle(m); m.wait_for_timeout(800)
    check("Return to Sevak confirmed", hold(f"dham:{HYD}", PQ) == s0 + 1)
    # switch ON: Quick Send between devotees blocked (return still allowed)
    q(f"update dham set transfers_need_approval=true where id={HYD}")
    go(gov, "/transfers/send")
    check("QS off when Dham needs approval", gov.locator("[data-testid=quick-to] option", has_text="Lakshmi").count() == 0)
    q(f"update dham set transfers_need_approval=false where id={HYD}")

    # Sankalp
    q("insert into campaign (name, start_date, is_active) values ('Gita Jayanti Drive', (now() at time zone 'Asia/Kolkata')::date + 1, true)")
    go(m, "/sankalp"); m.fill("#bigTarget", "5"); m.fill("#smallTarget", "10"); m.click("button:has-text('Save Sankalp')")
    check("SK Sevak sets sankalp", msg(m, "Sankalp saved") and q("select big_target||'/'||small_target from dham_sankalp") == "5/10")
    q("update campaign set start_date=(now() at time zone 'Asia/Kolkata')::date - 2 where name='Gita Jayanti Drive'")
    go(m, "/sankalp"); check("SK locked after start", m.get_by_text("sankalp is locked").count() >= 1 and m.locator("#bigTarget").count() == 0)
    go(adm, "/sankalp"); adm.select_option("#dhamId", HYD); adm.fill("#bigTarget", "4"); adm.fill("#smallTarget", "10"); adm.click("button:has-text('Save Sankalp')")
    check("SK Chakra change needs reason", msg(adm, "write why"))
    adm.fill("#reason", "Correction"); adm.click("button:has-text('Save Sankalp')"); msg(adm, "Sankalp saved")
    check("SK change audited", q("select count(*) from dham_sankalp_audit where reason='Correction'") == "1")
    go(m, "/sankalp"); first = m.locator("[data-testid=sankalp-row]").first.inner_text()
    check("SK leaderboard ranks Hyderabad with %", "Hyderabad" in first and "%" in first, first[:80])
    go(gov, "/dashboard"); check("SK devotee Home bars", gov.locator("[data-testid=overview-sankalp]").count() == 1 and "Your Dham" in gov.locator("[data-testid=overview-sankalp]").inner_text())

    # Central Store
    w = "9000000003"
    go(adm, "/people?role=manager"); adm.locator("li", has_text=q(f"select name from \"user\" where phone='{w}'")).first.locator("[data-testid=toggle-central]").click(); settle(adm)
    check("C Central Store Sevak given + audited", q(f"select is_central_store_sevak from \"user\" where phone='{w}'") == "t" and q("select count(*) from access_audit where permission='central_store'") == "1")
    go(m, "/stock/receive")
    check("C Dham receipt has no External option", m.locator("[data-testid=source-external_central]").count() == 0)
    go(m, "/central"); check("C Sector Sevak (not keeper) denied Central", "/central" not in m.url)
    k = login(b, w, "manager123")
    go(k, "/central/request")
    go(m, "/central/request"); m.fill(f"[data-testid=qty_{PQ}]", "5"); m.click("button:has-text('Request from Central')")
    check("C request sent", msg(m, "sent to Central"))
    c0, d0 = hold("central", PQ), hold(f"dham:{HYD}", PQ)
    go(k, "/central"); k.locator("[data-testid=central-requests] button:has-text('Send to Dham')").first.click()
    k.wait_for_timeout(1500)
    check("C keeper sends (no approval)", hold("central", PQ) == c0 - 5 and q("select status from central_shipment order by id desc limit 1") == "on_the_way")
    go(m, "/central/request"); m.fill(f"input[name=recv_{PQ}]", "3"); m.fill(f"input[name=dmg_{PQ}]", "1"); m.click("button:has-text('Confirm received')")
    check("C short/damaged needs note", msg(m, "check the numbers"))
    m.fill("input[name=note]", "1 torn, 1 missing"); m.click("button:has-text('Confirm received')"); msg(m, "added to your Dham")
    check("C receive: 3 in, 1 damaged, 1 back to Central", hold(f"dham:{HYD}", PQ) == d0 + 3 and hold("central", PQ) == c0 - 4)
    check("C request marked sent", q("select status from central_request order by id desc limit 1") == "sent")
    # A book Central has none of: keeper receives it as External, sends it, Dham receives → "via Central".
    NB = q("select id from book b where is_active and not exists (select 1 from stock_movement where book_id=b.id and 'central' in (to_holder, from_holder)) limit 1")
    if not NB:
        q("insert into book (sku, title, language, price_paise, size) values ('ZZ-1','Zz Test Book','English',5000,'small')"); NB = q("select id from book where sku='ZZ-1'")
    go(k, "/stock/receive"); k.select_option("#destination", "central") if k.locator("#destination").count() else None
    k.select_option("#bookId", NB); k.fill("#qty", "4"); k.click("[data-testid=source-external_central]")
    k.click("button:has-text('Review')"); k.locator("button:has-text('Confirm')").first.click(); k.wait_for_timeout(1500)
    check("C keeper receives External into Central", hold("central", NB) == 4)
    go(k, "/central"); f = k.locator("form", has=k.locator(f"[data-testid=send_{NB}]")).last
    f.locator("select[name=dhamId]").select_option(HYD); f.locator(f"[data-testid=send_{NB}]").fill("4"); f.locator("button:has-text('Send to Dham')").click(); k.wait_for_timeout(1500)
    go(m, "/central/request"); m.locator("button:has-text('Confirm received')").first.click(); m.wait_for_timeout(1500)
    go(m, "/stock/sources"); check("C sources show External via Central", "via Central" in m.content() and hold(f"dham:{HYD}", NB) == 4)
    check("no page errors", not any(x.errs for x in [adm, m, hari, lak, gov, k]), [e for x in [adm, m, hari, lak, gov, k] for e in x.errs][:3])
    b.close()
print(f"{sum(res)}/{len(res)} passed")
