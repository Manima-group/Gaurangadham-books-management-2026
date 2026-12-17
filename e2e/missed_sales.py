"""Missed sales: devotee can add the last 15 days; Sector Sevak can add any past day for a devotee.
Fresh demo seed. BASE_URL (default http://localhost:3000), CHROME_PATH optional."""
import os, sys, datetime, re
from playwright.sync_api import sync_playwright
BASE=os.environ.get("BASE_URL","http://localhost:3000")
OUT=os.environ.get("OUT","/tmp/")
def login(b, phone, pw, mobile=False):
    ctx=b.new_context(viewport={"width":390,"height":844} if mobile else {"width":1280,"height":900})
    pg=ctx.new_page(); pg.set_default_timeout(20000)
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)[:150]))
    pg.goto(BASE+"/login"); pg.fill("#identifier",phone); pg.fill("#password",pw)
    pg.click("button:has-text('Log in')"); pg.wait_for_url(lambda u:"/login" not in u)
    return pg, errs
ist=(datetime.datetime.now(datetime.UTC).replace(tzinfo=None)+datetime.timedelta(hours=5,minutes=30)).date()
d10=str(ist-datetime.timedelta(days=14)); d20=str(ist-datetime.timedelta(days=16)); d40=str(ist-datetime.timedelta(days=40))
fails=[]
def ok(c,m):
    print(("PASS " if c else "FAIL ")+m)
    c or fails.append(m)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    # 1. Devotee: 10 days back now allowed, 20 not
    pg,e=login(b,"9000000011","devotee123",mobile=True)
    pg.goto(BASE+f"/my/sales?date={d10}"); pg.wait_for_load_state("networkidle")
    ok(d10 in pg.locator("input[name=reportDate]").input_value() if pg.locator("input[name=reportDate]").count() else False, "devotee opens a day 14 days back")
    ok("last 15 days" in pg.content(), "devotee sees 'last 15 days'")
    pg.goto(BASE+f"/my/sales?date={d20}"); pg.wait_for_load_state("networkidle")
    ok(pg.locator("input[name=reportDate]").count()==0 or pg.locator("input[name=reportDate]").input_value()!=d20, "devotee can't open 16 days back")
    # devotee sends a 10-day-old sale
    pg.goto(BASE+f"/my/sales?date={d10}"); pg.wait_for_load_state("networkidle")
    pg.fill("#venue_0_name","QA ten days back")
    first=pg.locator("input[name^=sold_0_]").first; first.fill("1")
    pg.locator("button:has-text('Send ✓')").click()
    pg.wait_for_timeout(4000); pg.screenshot(path=OUT+"dev-after.png", full_page=True); pg.wait_for_selector("text=are approved", timeout=20000); ok(True,"devotee sent 14-day-old sale")
    pg.screenshot(path=OUT+"dev-10days.png")
    ok(not e, f"devotee no page errors {e}")
    # 2. Sector Sevak
    sv,e2=login(b,"9000000002","manager123")
    sv.goto(BASE+"/reports"); sv.click("[data-testid=add-missed-sales]"); sv.wait_for_url("**/reports/add")
    # open without devotee
    sv.click("[data-testid=missed-open]"); sv.wait_for_url("**/reports/add?missing=1"); ok("choose the devotee first" in sv.content(),"missing devotee warned")
    sv.fill("[data-testid=missed-devotee-search] input, [data-testid=missed-devotee-search]", "Govinda") if sv.locator("[data-testid=missed-devotee-search]").count() else None
    sv.locator("[data-testid=missed-devotee-opt]").first.click()
    sv.fill("[data-testid=missed-date]", d40)
    sv.screenshot(path=OUT+"sevak-choose.png")
    sv.click("[data-testid=missed-open]"); sv.wait_for_url(re.compile(r".*/my/sales\?.*for=.*")); sv.wait_for_load_state("networkidle")
    ok(sv.locator("input[name=reportDate]").input_value()==d40, "sevak opens a day 40 days back for devotee")
    ok(sv.locator("input[name=forDevotee]").count()==1, "form carries the devotee")
    ok("Save without sending" not in sv.content(), "no draft button for sevak")
    sv.fill("#venue_0_name","QA added by sevak")
    sv.locator("input[name^=sold_0_]").first.fill("2")
    sv.screenshot(path=OUT+"sevak-form.png", full_page=True)
    sv.locator("button:has-text('Send ✓')").click()
    sv.wait_for_selector("text=are saved", timeout=20000); ok(True,"sevak saved missed day")
    sv.screenshot(path=OUT+"sevak-done.png")
    # reopen same day -> locked
    furl=sv.url
    sv.goto(furl.replace(d40,d10)); sv.wait_for_load_state("networkidle")
    ok("already has sales" in sv.content(), "devotee's own day shows already-has-sales")
    sv.screenshot(path=OUT+"sevak-locked.png")
    # reports list shows it approved
    sv.goto(BASE+f"/reports?from={d40}&to={d40}"); ok("Govinda" in sv.content(), "report appears in Daily Reports")
    # bad devotee id
    sv.goto(BASE+"/my/sales?for=nope"); ok("can't be chosen" in sv.content(), "foreign devotee refused")
    ok(not e2, f"sevak no page errors {e2}")
    # 3. devotee sees it + notification
    pg.goto(BASE+f"/my/sales?date={d40}")
    pg.goto(BASE+"/notifications"); ok("added your sales" in pg.content(), "devotee notified")
    pg.goto(BASE+"/my/history"); pg.wait_for_load_state("networkidle"); pg.screenshot(path=OUT+"dev-history.png", full_page=True)
    # devotee tries ?for=
    pg.goto(BASE+"/my/sales?for=abc"); ok("/my/sales" in pg.url and "for=" not in pg.url, "devotee can't use for=")
    b.close()
sys.exit(1 if fails else 0)
