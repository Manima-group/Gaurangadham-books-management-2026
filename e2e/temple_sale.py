"""Temple sale ("At the temple"): whole flow from each person's view (phone + desktop).

Switches (all OFF by default) → person takes books from the Temple Store → gives back + settles → Temple Store Sevak
sends back / confirms. Checks the books count for the person and Dham, while Dham stock and money to submit don't change.
Needs the app with demo data (Hyderabad: Govinda; Warangal: Narayana) and a DB url:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/temple_sale.py
"""
import datetime, os, re, subprocess, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/temple-shots")
CHROME = os.environ.get("CHROME_PATH")
ADMIN, SECTOR, DEVOTEE, STORE = ("9000000001", "admin123"), ("9000000002", "manager123"), ("9000000011", "devotee123"), ("9000000021", "devotee123")
fails: list[str] = []
D, PH = {"width": 1440, "height": 900}, {"width": 390, "height": 844}


def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


def sql(q):
    return subprocess.run(["psql", DB, "-Atc", q], capture_output=True, text=True, check=True).stdout.strip()


def login(b, who, vp):
    ctx = b.new_context(viewport=vp)
    pg = ctx.new_page()
    pg.set_default_timeout(20000)
    errs: list[str] = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:120]))
    pg.goto(BASE + "/login")
    pg.fill("#identifier", who[0])
    pg.fill("#password", who[1])
    pg.click("button:has-text('Log in')")
    pg.wait_for_url(lambda u: "/login" not in u)
    return ctx, pg, errs


def go(pg, path):
    pg.goto(BASE + path)
    pg.wait_for_load_state("networkidle")


def toast(pg):
    pg.wait_for_timeout(1800)
    return pg.inner_text("body")


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    bg_en = int(sql("select id from book where sku='BG-EN'"))
    bg_te = int(sql("select id from book where sku='BG-TE'"))
    price = int(sql(f"select price_paise from book where id={bg_en}")) // 100
    stock = lambda: sql(f"select coalesce(sum(case when to_holder in ('dham:{hyd}','devotee:{gov}') then qty else -qty end),0) from stock_movement where to_holder in ('dham:{hyd}','devotee:{gov}') or from_holder in ('dham:{hyd}','devotee:{gov}')")
    collected = lambda: sql(f"select coalesce(sum(collected_paise),0) from daily_report where devotee_id='{gov}'")
    stock0, coll0 = stock(), collected()
    sql("update \"user\" set onboarded = true where phone like '%90000000%'")  # skip the guided tour

    print("1. Everything OFF by default: hidden for the devotee, Chakra Sevak sees the switches")
    check(sql("select temple_sales_enabled from organization limit 1") == "f", "app switch OFF by default")
    check(sql(f"select temple_sales_enabled from dham where id={hyd}") == "f", "Dham switch OFF by default")
    check(sql(f"select can_temple_sale from \"user\" where id='{gov}'") == "f", "person switch OFF by default")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/temple")
    check("/dashboard" in pg.url, "devotee can't open Temple sale while OFF")
    check(pg.locator("[data-testid=temple-card]").count() == 0, "no Temple card on Home while OFF")
    ctx.close()

    print("2. Chakra Sevak turns ON app, Dham, person; makes Narayana Temple Store Sevak (desktop)")
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/temple")
    pg.locator("[data-testid=temple-switch-enabled] button:has-text('Turn ON')").click()
    pg.wait_for_timeout(1500)
    check(sql("select temple_sales_enabled from organization limit 1") == "t", "app switch ON")
    go(pg, "/dham-settings")
    pg.locator(f"[data-testid=temple_sales_enabled-{hyd}] button:has-text('Turn ON')").click()
    pg.wait_for_timeout(1500)
    check(sql(f"select temple_sales_enabled from dham where id={hyd}") == "t", "Hyderabad switch ON")
    go(pg, f"/people?role=devotee&dham={hyd}")
    pg.locator("li:has-text('Govinda Sharma') [data-testid=toggle-temple-sale]").click()
    pg.wait_for_timeout(1500)
    check(sql(f"select can_temple_sale from \"user\" where id='{gov}'") == "t", "Govinda's Temple sale ON")
    go(pg, "/people?role=devotee")
    pg.locator("li:has-text('Narayana Murthy') [data-testid=toggle-temple-store]").click()
    pg.wait_for_timeout(1500)
    check(sql("select is_temple_store_sevak from \"user\" where phone like '%9000000021'") == "t", "Narayana is Temple Store Sevak")
    pg.screenshot(path=f"{SHOTS}/01-admin-people-desktop.png", full_page=False)
    check(not errs, f"no page errors admin {errs}")
    ctx.close()

    print("3. Devotee takes 5 Gita (EN) + 2 Gita (TE) from the Temple Store (phone)")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/dashboard")
    check(pg.locator("[data-testid=temple-card]").count() == 1, "Temple card on Home")
    go(pg, "/temple")
    pg.fill(f"#qty_{bg_en}", "5")
    pg.fill(f"#qty_{bg_te}", "2")
    check("Taking 7 books" in pg.locator("[data-testid=take-total]").inner_text(), "live total: 7 books")
    pg.screenshot(path=f"{SHOTS}/02-devotee-take-phone.png", full_page=True)
    pg.locator("button:has-text('Start Temple sale')").click()
    toast(pg)
    vid = sql(f"select id from temple_visit where devotee_id='{gov}' and status='open'")
    check(bool(vid), "visit open")
    check(sql(f"select coalesce(sum(qty),0) from stock_movement where temple_visit_id={vid or 0} and kind='temple_take'") == "7", "7 copies taken (ledger)")
    check(stock() == stock0, "Dham + devotee stock unchanged")
    go(pg, "/my/books")
    check("Temple" not in pg.inner_text("main"), "My Books doesn't list temple copies")
    go(pg, "/temple")
    check(pg.locator("[data-testid=settle-lines]").count() == 1, "settle form shown for the open visit")

    print("4. Give back 2 + 2, money short is refused, then settled")
    rows = pg.locator("[data-testid=settle-lines] tbody tr")
    rows.nth(0).locator("input").fill("2" if "As It Is (English)" in rows.nth(0).inner_text() or "English" in rows.nth(0).inner_text() else "2")
    rows.nth(1).locator("input").fill("2")
    due = pg.locator("[data-testid=settle-due]").inner_text()
    check(f"₹{price * 3:,}" in due and "Sold at the temple: 3" in due, f"due = 3 × ₹{price} ({due!r})")
    pg.fill("#cash", str(price * 3 - 100))
    pg.locator("button:has-text('Give back')").click()
    check("short by" in toast(pg).lower(), "short money refused")
    pg.fill("#cash", str(price * 3))
    pg.fill("#upi", "50")
    pg.screenshot(path=f"{SHOTS}/03-devotee-settle-phone.png", full_page=True)
    pg.locator("button:has-text('Give back')").click()
    toast(pg)
    check(sql(f"select status from temple_visit where id={vid}") == "settled", "visit settled")
    check(sql(f"select sum(qty) from stock_movement where temple_visit_id={vid} and kind='sold' and reversed_by is null") == "3", "3 sold (ledger)")
    check(collected() == coll0, "money to submit unchanged (settled at the temple)")
    go(pg, "/dashboard")
    card = pg.locator("[data-testid=temple-card]").inner_text()
    check("3 books sold" in card or "3</b> books" in card or "At the temple: 3" in card, f"Home card shows 3 sold ({card!r})")
    check(not errs, f"no page errors devotee {errs}")
    ctx.close()

    print("5. Temple Store Sevak sends it back, devotee settles again, then confirmed (desktop)")
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/temple")
    pg.locator(f"[data-testid=reopen-{vid}]").click()
    pg.fill(f"#why-{vid}", "1 Gita missing")
    pg.locator(f"[data-testid=visit-{vid}] button:has-text('Send back')").click()
    toast(pg)
    check(sql(f"select status from temple_visit where id={vid}") == "open", "sent back → open")
    check(sql(f"select coalesce(sum(qty),0) from stock_movement where temple_visit_id={vid} and kind='sold' and reversed_by is null") == "0", "sold movements undone")
    ctx.close()
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/temple")
    check("1 Gita missing" in pg.inner_text("main"), "devotee sees the reason")
    rows = pg.locator("[data-testid=settle-lines] tbody tr")
    rows.nth(0).locator("input").fill("2")
    rows.nth(1).locator("input").fill("2")
    pg.fill("#cash", str(price * 3))
    pg.locator("button:has-text('Give back')").click()
    toast(pg)
    ctx.close()
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/temple?status=settled")
    pg.locator(f"[data-testid=visit-{vid}] button:has-text('received')").click()
    toast(pg)
    check(sql(f"select status from temple_visit where id={vid}") == "confirmed", "confirmed by Temple Store Sevak")
    pg.screenshot(path=f"{SHOTS}/04-store-list-desktop.png", full_page=True)
    check(not errs, f"no page errors store {errs}")
    ctx.close()

    print("6. Counted for the Dham and the person (Sector Sevak)")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/temple")
    t = pg.locator("[data-testid=temple-tiles]").inner_text()
    check("3" in t, f"Sector Sevak tiles show sold 3 ({t[:80]!r})")
    go(pg, f"/distribution/{hyd}?period=today")
    m = pg.inner_text("main")
    check("Govinda Sharma" in m, "Who Distributed lists Govinda")
    pg.screenshot(path=f"{SHOTS}/05-sector-temple-desktop.png", full_page=True)
    ctx.close()
    check(stock() == stock0, "Dham + devotee stock still unchanged")

    print("7. Same-day rule: an open visit from yesterday is overdue and blocks a new one")
    y = str(datetime.date.fromisoformat(sql("select (now() at time zone 'Asia/Kolkata')::date")) - datetime.timedelta(days=1))
    old = sql(f"insert into temple_visit (devotee_id, dham_id, visit_date, created_by) values ('{gov}', {hyd}, '{y}', '{gov}') returning id").splitlines()[0]
    sql(f"insert into temple_visit_line (visit_id, book_id, taken_qty, price_paise) values ({old}, {bg_en}, 1, {price * 100})")
    sql(f"insert into stock_movement (kind, book_id, qty, from_holder, to_holder, movement_date, created_by, temple_visit_id) values ('temple_take', {bg_en}, 1, 'temple', 'tv:{old}', '{y}', '{gov}', {old})")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/dashboard")
    check("overdue" in pg.locator("[data-testid=temple-card]").inner_text().lower(), "Home card says overdue")
    go(pg, "/temple")
    check(pg.locator("[data-testid=visit-overdue]").count() == 1, "overdue note on the visit")
    pg.screenshot(path=f"{SHOTS}/06-devotee-overdue-phone.png", full_page=True)
    pg.locator("[data-testid=cancel-visit]").click()
    pg.locator("button:has-text('Yes, cancel it')").click()
    toast(pg)
    check(sql(f"select status from temple_visit where id={old}") == "cancelled", "open visit cancelled")
    check(sql(f"select count(*) from stock_movement where temple_visit_id={old} and kind='correction'") == "1", "taken copies reversed")
    ctx.close()

    print("8. Person switch OFF hides it again")
    sql(f"update \"user\" set can_temple_sale=false where id='{gov}'")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/temple")
    check("/dashboard" in pg.url, "hidden when the person's switch is OFF")
    ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
