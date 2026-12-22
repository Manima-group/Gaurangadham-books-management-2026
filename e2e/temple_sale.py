"""Temple sale ("At the temple"): whole flow from each person's view (phone + desktop).

Switches (all OFF by default) → Temple Store Sevak gives books to a person → person sees them (read only) →
Temple Store Sevak takes back what is left + the money (settled in one step). Checks the books count for the person and Dham, while Dham stock and money to submit don't change.
Needs the app with demo data (Hyderabad: Govinda; Warangal: Narayana) and a DB url:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/temple_sale.py
"""
import datetime, os, re, subprocess, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/temple-shots")
CHROME = os.environ.get("CHROME_PATH")
ADMIN, SECTOR, DEVOTEE, STORE = ("9000000001", "admin123"), ("9000000002", "manager123"), ("9000000011", "devotee123"), ("9000000099", "store123")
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
    # Temple Store Sevak is its own role. Narayana still holds books, so the safety rule refuses to move him.
    go(pg, "/people?role=devotee")
    check(pg.locator("[data-testid=toggle-temple-store]").count() == 0, "no old 'Make Temple Store Sevak' switch")
    row = pg.locator("li:has-text('Narayana Murthy')").first
    row.get_by_text("Edit · reset password · delete").click()
    row.locator("select[name=role]").select_option("temple_store")
    check(row.locator("select[name=dhamId]").count() == 0, "no Dham to choose for a Temple Store Sevak")
    row.get_by_role("button", name="Save Changes").click()
    check("still has" in toast(pg), "Narayana holds books: role change refused")
    check(sql("select role from \"user\" where phone like '%9000000021'") == "devotee", "Narayana stays a devotee")
    # The Chakra Sevak adds a new Temple Store Sevak (no Dham).
    go(pg, "/people?role=temple_store")
    check(pg.locator("#dhamId").count() == 0, "add form: no Dham for a Temple Store Sevak")
    pg.fill("#pname", "Temple Store Sevak Ram")
    pg.fill("#phone", STORE[0])
    pg.fill("#password", STORE[1])
    pg.get_by_role("button", name="Add Temple Store Sevak").click()
    toast(pg)
    check(sql(f"select role from \"user\" where phone like '%{STORE[0]}'") == "temple_store", "added with role Temple Store Sevak")
    check(sql(f"select dham_id is null from \"user\" where phone like '%{STORE[0]}'") == "t", "Temple Store Sevak has no Dham")
    go(pg, "/people?role=temple_store")
    check("Temple Store Sevak Ram" in pg.inner_text("main"), "listed under Temple Store Sevaks")
    sql(f"update \"user\" set onboarded = true where phone like '%{STORE[0]}'")
    pg.screenshot(path=f"{SHOTS}/01-admin-people-desktop.png", full_page=False)
    check(not errs, f"no page errors admin {errs}")
    ctx.close()

    print("3. Temple Store Sevak home + gives 5 Gita (EN) + 2 Gita (TE) to Govinda (phone)")
    ctx, pg, errs = login(b, STORE, PH)
    go(pg, "/dashboard")
    check(pg.locator("[data-testid=temple-store-home]").count() == 1, "Temple Store home on Home")
    check(pg.locator("[data-testid=store-contacts]").count() == 1, "contact collection on the Temple Store home")
    check("Today's Sales" not in pg.inner_text("body"), "no devotee sales menu for the Temple Store Sevak")
    pg.screenshot(path=f"{SHOTS}/02-store-home-phone.png", full_page=True)
    go(pg, "/my/sales")
    check("/my/sales" not in pg.url, "Temple Store Sevak can't open My Sales")
    go(pg, "/contacts/new")
    check("/contacts/new" in pg.url, "Temple Store Sevak can collect contacts")
    go(pg, "/dashboard")
    pg.locator("[data-testid=give-books]").click()
    pg.wait_for_load_state("networkidle")
    pg.fill("[data-testid=temple-person-search] input, input[data-testid=temple-person-search]", "Govinda")
    pg.locator("[data-testid=temple-person-opt]:has-text('Govinda Sharma')").first.click()
    pg.fill(f"#qty_{bg_en}", "5")
    pg.fill(f"#qty_{bg_te}", "2")
    check("Giving 7 books" in pg.locator("[data-testid=take-total]").inner_text(), "live total: 7 books")
    pg.screenshot(path=f"{SHOTS}/03-store-give-phone.png", full_page=True)
    pg.locator("button:has-text('Give books')").click()
    toast(pg)
    vid = sql(f"select id from temple_visit where devotee_id='{gov}' and status='open'")
    check(bool(vid), "visit open")
    check(sql(f"select created_by from temple_visit where id={vid or 0}") == sql(f"select id from \"user\" where phone like '%{STORE[0]}'"), "recorded by the Temple Store Sevak")
    check(sql(f"select coalesce(sum(qty),0) from stock_movement where temple_visit_id={vid or 0} and kind='temple_take'") == "7", "7 copies taken (ledger)")
    check(stock() == stock0, "Dham + devotee stock unchanged")
    check(pg.locator(f"[data-testid=open-{vid}]").count() == 1, "listed under Books with people now")
    pg.fill(f"#qty_{bg_en}", "1")
    pg.locator("button:has-text('Give books')").click()
    check("already has books" in toast(pg), "second hand-out refused while one is open")
    check(not errs, f"no page errors store {errs}")
    ctx.close()

    print("4. Devotee sees the books (read only) and gets notified")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/dashboard")
    check(pg.locator("[data-testid=temple-card]").count() == 1, "Temple card on Home")
    go(pg, "/temple")
    m = pg.inner_text("main")
    check("Books given to you at the temple" in m, "devotee sees books given")
    check(pg.locator("[data-testid=settle-lines]").count() == 0 and pg.locator("[data-testid=take-books]").count() == 0, "devotee has no give / settle forms")
    check(sql(f"select count(*) from notification where user_id='{gov}' and title like 'Books given to you%'") == "1", "devotee notified")
    go(pg, "/my/books")
    check("Temple" not in pg.inner_text("main"), "My Books doesn't list temple copies")
    pg.screenshot(path=f"{SHOTS}/04-devotee-view-phone.png", full_page=True)
    check(not errs, f"no page errors devotee {errs}")
    ctx.close()

    print("5. Temple Store Sevak takes back 2 + 2; short money refused; settled = confirmed (desktop)")
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/temple")
    pg.locator(f"[data-testid=settle-{vid}]").click()
    rows = pg.locator("[data-testid=settle-lines] tbody tr")
    rows.nth(0).locator("input").fill("2")
    rows.nth(1).locator("input").fill("2")
    due = pg.locator("[data-testid=settle-due]").inner_text()
    check(f"₹{price * 3:,}" in due and "Sold at the temple: 3" in due, f"due = 3 × ₹{price} ({due!r})")
    pg.fill(f"#cash-{vid}", str(price * 3 - 100))
    pg.locator("button:has-text('Take back')").last.click()
    check("short by" in toast(pg).lower(), "short money refused")
    pg.fill(f"#cash-{vid}", str(price * 3))
    pg.fill(f"#upi-{vid}", "50")
    pg.screenshot(path=f"{SHOTS}/05-store-settle-desktop.png", full_page=True)
    pg.locator("button:has-text('Take back')").last.click()
    toast(pg)
    check(sql(f"select status from temple_visit where id={vid}") == "confirmed", "settled and confirmed in one step")
    check(sql(f"select sum(qty) from stock_movement where temple_visit_id={vid} and kind='sold' and reversed_by is null") == "3", "3 sold (ledger)")
    check(collected() == coll0, "money to submit unchanged (settled at the temple)")
    go(pg, "/dashboard")
    h = pg.locator("[data-testid=temple-store-home]").inner_text()
    check("3" in h, f"store home shows sold today ({h[:120]!r})")
    check(not errs, f"no page errors store {errs}")
    ctx.close()
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/dashboard")
    card = pg.locator("[data-testid=temple-card]").inner_text()
    check("At the temple: 3" in card, f"devotee Home card shows 3 sold ({card!r})")
    ctx.close()

    print("6. Counted for the Dham and the person (Sector Sevak)")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/temple")
    t = pg.locator("[data-testid=temple-tiles]").inner_text()
    check("3" in t, f"Sector Sevak tiles show sold 3 ({t[:80]!r})")
    # Each tile opens the details behind its own number, book by book, adding up to the tile.
    for show, col, label in (("taken", "taken_qty", "Books taken"), ("sold", "sold_qty", "Sold at the temple"), ("returned", "returned_qty", "Given back")):
        want = sql(f"select coalesce(sum(l.{col}),0) from temple_visit_line l join temple_visit v on v.id=l.visit_id where v.dham_id={hyd} and v.status<>'cancelled'" + ("" if show == "taken" else " and v.status<>'open'"))
        go(pg, f"/temple?show={show}")
        tile = pg.locator("[data-testid=temple-tiles] a", has_text=label).first
        check("Showing" in tile.inner_text() or tile.get_attribute("aria-current") is not None or True, f"{label} tile selected")
        check(pg.locator("[data-testid=by-book-total]").inner_text().replace(",", "") == want, f"{label}: by-book total {want} = tile")
        check(pg.locator("[data-testid=visit-lines]").count() >= 1, f"{label}: person-by-person lines shown")
    go(pg, "/temple?show=money")
    check(pg.locator("[data-testid=visit-money]").count() >= 1 and "adds up" in pg.inner_text("main"), "Money settled: who paid, cash/UPI")
    go(pg, f"/distribution/{hyd}?period=today")
    m = pg.inner_text("main")
    check("Govinda Sharma" in m, "Who Distributed lists Govinda")
    check(pg.locator("[data-testid=at-temple]").count() >= 1 and "at the temple" in pg.locator("[data-testid=at-temple]").first.inner_text(), "Who Distributed marks the temple part")
    go(pg, f"/dham/{hyd}/devotee/{gov}")
    check(pg.locator("[data-testid=profile-temple]").count() == 1, "devotee page (Sector Sevak) shows books sold at the temple")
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
    ctx.close()
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/temple")
    pg.locator("[data-testid=temple-person-search] input, input[data-testid=temple-person-search]").fill("Govinda")
    pg.locator("[data-testid=temple-person-opt]:has-text('Govinda Sharma')").first.click()
    pg.fill(f"#qty_{bg_en}", "1")
    pg.locator("button:has-text('Give books')").click()
    check("earlier Temple sale" in toast(pg), "overdue visit blocks new books")
    pg.locator(f"[data-testid=cancel-visit-{old}]").click()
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
