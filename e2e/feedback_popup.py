"""Feedback popup tracking: shown / ignored / logged out / given / Google review, as the App Feedback page counts them.
Run against a local server with demo data (fresh seed) and GOOGLE_REVIEW_URL set. BASE_URL (default :3000), DB = psql URL in DATABASE_URL."""
import os, re, subprocess
from playwright.sync_api import sync_playwright
B = os.environ.get("BASE_URL", "http://localhost:3000"); DB = os.environ["DATABASE_URL"]
SHOTS = os.environ.get("SHOTS")
fails = 0
def check(name, ok, extra=""):
    global fails
    print(("PASS " if ok else "FAIL ") + name, ("" if ok else extra)); fails += (not ok)
def sql(q): return subprocess.run(["psql", DB, "-tAc", q], capture_output=True, text=True).stdout.strip()

sql("update organization set feedback_enabled = true")
sql("update \"user\" set login_count = 1, feedback_at = null where phone in ('9000000011','9000000002','9000000013')")
sql("delete from feedback_popup_event"); sql("delete from app_feedback")

def login(pg, ph, pw):
    pg.goto(B + "/login"); pg.fill("#identifier", ph); pg.fill("#password", pw); pg.click("button:has-text('Log in')")
    pg.wait_for_url(re.compile("/(dashboard|welcome)")); pg.wait_for_load_state("networkidle")
def tap_logout(pg):
    btn = pg.locator("[data-testid=logout]:visible")
    if btn.count() == 0: pg.locator("button[aria-label='Open menu']").click()
    pg.locator("[data-testid=logout]:visible").first.click()
def logged_out(pg):
    pg.wait_for_url(re.compile("/login"), timeout=15000)
def events(ph): return sql(f"select string_agg(kind || coalesce(':'||via,''), ',' order by e.id) from feedback_popup_event e join \"user\" u on u.id=e.user_id where u.phone='{ph}'")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    pg = b.new_page(viewport={"width": 390, "height": 844})
    # Devotee, 1st popup (at log out): skips by logging out
    login(pg, "9000000011", "devotee123"); tap_logout(pg)
    pg.wait_for_selector("[data-testid=feedback-dialog]"); pg.click("[data-testid=fb-later]"); logged_out(pg)
    check("first popup at log out -> shown:logout,logout", events("9000000011") == "shown:logout,logout", events("9000000011"))
    # 2nd popup: automatic after login (~20 s), closed with ×
    login(pg, "9000000011", "devotee123")
    pg.wait_for_selector("[data-testid=feedback-dialog]", timeout=30000); pg.click("[data-testid=fb-close]")
    pg.wait_for_timeout(800)
    check("auto popup closed -> shown:login,dismissed:close", events("9000000011").endswith("shown:login,dismissed:close"), events("9000000011"))
    check("still logged in after closing auto popup", "/login" not in pg.url)
    # 3rd popup at log out: gives 5★ with name, opens Google review, logs out
    tap_logout(pg); pg.wait_for_selector("[data-testid=feedback-dialog]")
    pg.click("[data-testid=star-5]"); pg.click("[data-testid=fb-submit]"); pg.wait_for_selector("[data-testid=feedback-thanks]")
    pg.context.route("https://g.page/**", lambda r: r.fulfill(status=200, body="stub"))
    with pg.context.expect_page() as np: pg.click("[data-testid=google-review-link]")
    np.value.close(); pg.wait_for_timeout(800)
    pg.click("button:has-text('Done & log out')"); logged_out(pg)
    check("devotee full story", events("9000000011") == "shown:logout,logout,shown:login,dismissed:close,shown:logout,given,google", events("9000000011"))
    check("feedback saved once", sql("select count(*) from app_feedback") == "1")
    # Sector Sevak: first popup at log out, closes with × (= logs out)
    login(pg, "9000000002", "manager123"); tap_logout(pg)
    pg.wait_for_selector("[data-testid=feedback-dialog]"); pg.click("[data-testid=fb-close]"); logged_out(pg)
    check("× at log out counts as logged out", events("9000000002") == "shown:logout,logout", events("9000000002"))

    # Chakra Sevak sees the numbers
    ad = b.new_page(viewport={"width": 1366, "height": 900})
    sql("update \"user\" set feedback_at = now() where phone='9000000001'")  # no popup for the admin
    login(ad, "9000000001", "admin123"); ad.goto(B + "/feedback"); ad.wait_for_selector("[data-testid=popup-tiles]")
    tiles = ad.locator("[data-testid=popup-tiles]").inner_text()
    users = int(sql("select count(*) from \"user\" where is_active and approval_status='approved' and role <> 'viewer'"))
    for want in ["4\ntimes", f"to 2 of {users} users · 1 at login, 3 at log out", "3\ntimes", "by 2 users", "Logged out at first popup\n🚪\n2", "Gave feedback\n💬\n2", "Opened Google review\n⭐\n1 user"]:
        check(f"tile shows {want!r}", want.replace("\n", " ") in re.sub(r"\s+", " ", tiles), tiles)
    funnel = re.sub(r"\s+", " ", ad.locator("[data-testid=popup-funnel]").inner_text())
    check("funnel", f"{users} users who can be asked 3 saw the popup 2 gave feedback 1 opened Google review" in funnel, funnel)
    if SHOTS: ad.screenshot(path=f"{SHOTS}/1-popup-tracking-desktop.png", full_page=True)
    ad.click("a:has-text('Logged out at first popup')"); ad.wait_for_url(re.compile("show=logout-first"))
    rows = ad.locator("[data-testid=popup-user-row]")
    check("logout-first tile filters to 2 people", rows.count() == 2, str(rows.count()))
    if SHOTS: ad.screenshot(path=f"{SHOTS}/2-logged-out-first-popup-desktop.png", full_page=True)
    ad.locator("[data-testid=popup-user-row]:has-text('Govinda Sharma')").click()
    ad.wait_for_selector("[data-testid=popup-timeline]")
    tl = ad.locator("[data-testid=popup-timeline]").inner_text()
    check("timeline shows all 7 steps", all(w in tl for w in ["Popup shown at log out", "Logged out", "Popup shown after login", "closed it", "Gave feedback (5★)", "Opened Google review"]), tl)
    if SHOTS: ad.screenshot(path=f"{SHOTS}/3-one-user-history-desktop.png")
    ad.keyboard.press("Escape"); ad.wait_for_selector("[data-testid=popup-timeline]", state="detached")
    check("Esc closes the story, filter kept", "show=logout-first" in ad.url and "user=" not in ad.url, ad.url)
    r = ad.request.get(B + "/api/export/feedback-popup?format=xlsx&show=gave")
    check("Excel download", r.ok and r.headers["content-type"].startswith("application/vnd.openxml"), str(r.status))
    r = ad.request.get(B + "/api/export/feedback-popup?format=pdf")
    check("PDF download", r.ok and r.body()[:5] == b"%PDF-", str(r.status))
    dv = b.new_page(); login(dv, "9000000012", "devotee123")
    check("devotee cannot download it", dv.request.get(B + "/api/export/feedback-popup?format=xlsx").status == 403)
    ph = b.new_page(viewport={"width": 390, "height": 844}); login(ph, "9000000001", "admin123")
    ph.goto(B + "/feedback"); ph.wait_for_selector("[data-testid=popup-tiles]")
    check("phone: no sideways scroll", ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
    if SHOTS: ph.screenshot(path=f"{SHOTS}/4-popup-tracking-phone.png", full_page=True)

    # Table not created yet: page explains, popup and feedback still work
    sql("alter table feedback_popup_event rename to feedback_popup_event_x")
    ad.goto(B + "/feedback"); check("missing table -> SQL note", "feedback-popup-tracking-migration.sql" in ad.content())
    sql("update \"user\" set feedback_at = null, login_count = 1 where phone='9000000013'")
    login(pg, "9000000013", "devotee123"); tap_logout(pg); pg.wait_for_selector("[data-testid=feedback-dialog]")
    pg.click("[data-testid=star-4]"); pg.click("[data-testid=fb-submit]"); pg.wait_for_selector("[data-testid=feedback-thanks]")
    check("missing table -> feedback still saved", sql("select count(*) from app_feedback") == "2")
    pg.click("button:has-text('Done & log out')"); logged_out(pg)
    sql("alter table feedback_popup_event_x rename to feedback_popup_event")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
