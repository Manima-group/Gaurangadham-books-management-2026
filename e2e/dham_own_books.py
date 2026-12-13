"""Dham's own books: whole flow from each person's view (phone + desktop).

A Dham receives its own copies → they are given out first → sold → counted in stock and sales,
but their money is kept by the Dham and left out of what it owes the temple.
Needs the app with demo data (Hyderabad Dham, devotee Govinda) and a DB url:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/dham_own_books.py
"""
import datetime, os, re, subprocess, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/dham-own-shots")
CHROME = os.environ.get("CHROME_PATH")
ADMIN, SECTOR, DEVOTEE = ("9000000001", "admin123"), ("9000000002", "manager123"), ("9000000011", "devotee123")
fails: list[str] = []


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


def rupees(t):
    return [int(x.replace(",", "")) for x in re.findall(r"₹([\d,]+)", t)]


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    D, PH = {"width": 1440, "height": 900}, {"width": 390, "height": 844}
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    bg_en = int(sql("select id from book where sku='BG-EN'"))
    bg_te = int(sql("select id from book where sku='BG-TE'"))
    price_en = int(sql(f"select price_paise from book where id={bg_en}")) // 100
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    used = set(sql(f"select report_date from daily_report where devotee_id='{gov}'").split())
    today = datetime.date.fromisoformat(sql("select (now() at time zone 'Asia/Kolkata')::date"))
    sale_date = next(str(today - datetime.timedelta(days=d)) for d in range(1, 8) if str(today - datetime.timedelta(days=d)) not in used)
    own_before = int(sql("select coalesce(sum(qty_received),0) from stock_lot where source='dham_own'"))

    print("1. Sector Sevak receives 4 of the Dham's own Bhagavad Gita (phone)")
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, "/stock/receive")
    pg.select_option("#bookId", str(bg_en))
    pg.fill("#qty", "4")
    pg.locator("[data-testid=source-dham_own]").click()
    check(pg.locator("[data-testid=own-note]").is_visible(), "own-books note explains money stays with the Dham")
    pg.screenshot(path=f"{SHOTS}/01-receive-own-phone.png", full_page=True)
    pg.locator("button:has-text('Review')").click()
    check("own books" in pg.inner_text("main"), "review step says own books")
    pg.locator("button:has-text('Confirm Receipt')").click()
    pg.wait_for_timeout(2000)
    lot = sql(f"select qty_received||':'||owner_dham_id from stock_lot where source='dham_own' order by id desc limit 1")
    check(lot == f"4:{hyd}", f"own lot saved with owner Dham ({lot})")
    check(sql("select count(*) from notification n join \"user\" u on u.id=n.user_id where u.role='admin' and n.title like '%own books%'") != "0", "Chakra Sevak notified")
    go(pg, "/stock")
    line = pg.locator("[data-testid=own-line]").inner_text() if pg.locator("[data-testid=own-line]").count() else ""
    check("4 Dham" in line or "4 Dham’s" in line or "4 Dham's" in line, f"Stock shows own books line ({line!r})")
    pg.screenshot(path=f"{SHOTS}/02-stock-own-line-phone.png", full_page=True)
    check(not errs, f"no page errors {errs}")
    ctx.close()

    print("2. Sector Sevak gives 3 Gitas to Govinda: own copies go first (desktop)")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/stock/assign-devotees?devotee={gov}")
    pg.fill(f"input[name=qty_{bg_en}]", "3")
    pg.locator("button:has-text('Review')").click()
    pg.locator("button:has-text('Confirm')").last.click()
    pg.wait_for_timeout(2000)
    got = sql(f"select coalesce(l.source,'legacy')||'='||sum(m.qty) from stock_movement m left join stock_lot l on l.id=m.lot_id where m.kind='assign_devotee' and m.to_holder='devotee:{gov}' and m.book_id={bg_en} and m.id > (select max(id) from stock_movement where kind='received') group by l.source order by 1")
    check(got == "dham_own=3", f"3 own copies handed out first ({got})")
    ctx.close()

    print("3. Devotee sells 2 Gita (EN) + 1 Gita (TE); sees nothing about own books")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, f"/my/sales?date={sale_date}")
    pg.fill("#venue_0_name", "QA own books test")
    pg.fill(f"input[name=sold_0_{bg_en}]", "2")
    pg.fill(f"input[name=sold_0_{bg_te}]", "1")
    pg.locator("button:has-text('Send ✓')").click()
    pg.wait_for_timeout(2500)
    rid = sql(f"select id from daily_report where devotee_id='{gov}' and report_date='{sale_date}'")
    check(bool(rid), "report saved")
    for path in ("/dashboard", "/my/books", "/my/sales"):
        go(pg, path)
        body = pg.inner_text("body").lower()
        check("own book" not in body and "dham's own" not in body and "temple store" not in body, f"devotee {path} shows no source text")
    ctx.close()
    sold = sql(f"select coalesce(l.source,'legacy')||'='||sum(m.qty) from stock_movement m left join stock_lot l on l.id=m.lot_id where m.report_id={rid} and m.kind='sold' and m.book_id={bg_en} group by l.source")
    check(sold == "dham_own=2", f"the 2 Gitas sold were own copies ({sold})")

    print("4. Sector Sevak Collected Money: own books money kept, hand back excludes it")
    for size, vp in (("desktop", D), ("phone", PH)):
        ctx, pg, errs = login(b, SECTOR, vp)
        go(pg, "/money")
        own = pg.locator("[data-testid=split-own]")
        check(own.count() == 1 and f"₹{price_en * 2:,}" in own.inner_text(), f"own books tile ₹{price_en * 2} ({size})")
        eq = pg.locator("[data-testid=split-equation]").inner_text()
        n = rupees(eq)
        check(len(n) == 4 and n[0] == n[1] + n[2] + n[3], f"books sold = hand back + own + extra ({eq!r})")
        pg.locator("#split").scroll_into_view_if_needed()
        pg.screenshot(path=f"{SHOTS}/04-sector-money-{size}.png", full_page=True)
        check(not errs, f"no page errors ({size}) {errs}")
        ctx.close()

    print("5. Chakra Sevak: own books shown per Dham, not owed; Stock + Sources split")
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/money")
    check(pg.locator("[data-testid=all-own]").count() == 1 and f"₹{price_en * 2:,}" in pg.locator("[data-testid=all-own]").inner_text(), "all-Dhams own books tile")
    check("own books (not owed)" in pg.locator("[data-testid=split-by-dham]").inner_text().lower(), "per-Dham own column")
    pg.screenshot(path=f"{SHOTS}/05-admin-money-desktop.png", full_page=True)
    go(pg, "/stock")
    check(pg.locator("[data-testid=own-line]").count() == 1, "admin Stock shows own books line")
    go(pg, "/stock/sources?source=dham_own")
    t = pg.inner_text("main")
    check("Dham's own" in t, "Stock Sources lists Dham's own")
    pg.screenshot(path=f"{SHOTS}/05-admin-sources-desktop.png", full_page=True)
    go(pg, "/stock/receive")
    check(pg.locator("[data-testid=source-dham_own]").count() == 0, "Central Store receipt offers no own-books option")
    pg.select_option("#destination", str(hyd))
    check(pg.locator("[data-testid=source-dham_own]").count() == 1, "receipt into a Dham offers own books")
    check(not errs, f"no page errors admin {errs}")
    ctx.close()

    total_own = int(sql("select coalesce(sum(qty_received),0) from stock_lot where source='dham_own'"))
    check(total_own == own_before + 4, "exactly one own receipt added")
    b.close()


with sync_playwright() as p:
    run(p)
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
