"""Dham's own book prices: whole flow from each person's view (desktop + phone).

Needs the app with demo data (Hyderabad Dham, devotee Govinda holding BG-EN and BG-TE) and a DB url:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/dham_prices.py
Optional SALE_DATE (YYYY-MM-DD, within the last 15 days, no report yet for the devotee).
"""
import os, re, subprocess, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/dham-prices-shots")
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


def panel_text(pg):
    pg.locator("[data-testid=prices-button]").click()
    pg.locator("[data-testid=prices-panel] [data-testid=price-row]").first.wait_for()
    pg.wait_for_timeout(600)  # quiet refresh of a cached list
    t = pg.locator("[data-testid=prices-panel]").inner_text()
    return t


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    D, PH = {"width": 1440, "height": 900}, {"width": 390, "height": 844}
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    bg_en = int(sql("select id from book where sku='BG-EN'"))
    bg_te = int(sql("select id from book where sku='BG-TE'"))
    # clean start
    sql(f"update dham set own_prices_allowed=false where id={hyd}; delete from dham_book_price where dham_id={hyd};")
    used = set(sql("select r.report_date from daily_report r join \"user\" u on u.id=r.devotee_id where u.phone like '%9000000011'").split())
    import datetime
    today = datetime.date.fromisoformat(sql("select (now() at time zone 'Asia/Kolkata')::date"))
    sale_date = os.environ.get("SALE_DATE") or next(str(today - datetime.timedelta(days=d)) for d in range(1, 8) if str(today - datetime.timedelta(days=d)) not in used)

    print("1. Sector Sevak can't turn it on, page says it's off")
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, "/dham-settings")
    row = pg.locator(f"[data-testid=own_prices_allowed-{hyd}]")
    check("OFF" in row.inner_text() and "Only the Chakra Sevak" in row.inner_text(), "Sector sees OFF + only Chakra Sevak note")
    check(row.locator("button").count() == 0, "Sector has no Turn ON button")
    go(pg, "/dham-settings/prices")
    check("turned off" in pg.inner_text("main"), "prices page says turned off")
    ctx.close()

    print("2. Chakra Sevak turns it ON for Hyderabad")
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/dham-settings")
    pg.locator(f"[data-testid=own_prices_allowed-{hyd}] button:has-text('Turn ON')").click()
    pg.wait_for_timeout(1500)
    check(sql(f"select own_prices_allowed from dham where id={hyd}") == "t", "switch saved ON")
    pg.screenshot(path=f"{SHOTS}/02-admin-dham-settings.png", full_page=True)
    ctx.close()

    print("3. Sector Sevak sets prices; lower than official is blocked")
    for size, vp in (("phone", PH), ("desktop", D)):
        ctx, pg, errs = login(b, SECTOR, vp)
        go(pg, "/dham-settings")
        pg.locator("[data-testid=open-dham-prices]").click()
        pg.wait_for_url("**/dham-settings/prices")
        pg.wait_for_load_state("networkidle")
        vis = lambda sku: pg.locator(f"[data-testid=dham-price-{sku}]:visible")
        if size == "phone":
            vis("BG-HI").fill("200")
            check("Lower than official" in pg.inner_text("main"), "live hint: lower than official")
            pg.locator("button:has-text('Save Dham prices')").click()
            pg.wait_for_timeout(1500)
            check("lower than the official" in pg.inner_text("body").lower(), "server blocks price below official")
            check(sql(f"select count(*) from dham_book_price where dham_id={hyd}") == "0", "nothing saved on error")
            vis("BG-HI").fill("")
            pg.screenshot(path=f"{SHOTS}/03-sector-prices-error-phone.png", full_page=True)
        vis("BG-EN").fill("350")
        vis("BG-TE").fill("300")
        check("+₹50" in pg.inner_text("main"), "extra per copy shows +₹50")
        pg.locator("button:has-text('Save Dham prices')").click()
        pg.wait_for_timeout(1800)
        got = sql(f"select string_agg(b.sku||'='||p.price_paise, ',' order by b.sku) from dham_book_price p join book b on b.id=p.book_id where p.dham_id={hyd}")
        check(got == "BG-EN=35000,BG-TE=30000", f"saved prices ({size}): {got}")
        pg.screenshot(path=f"{SHOTS}/03-sector-prices-{size}.png", full_page=True)
        check(not errs, f"no page errors ({size}) {errs}")
        ctx.close()

    print("4. Devotee sees green Dham prices + official; sale uses Dham price")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/dashboard")
    t = panel_text(pg)
    check("₹350" in t and "Official ₹300" in t, "price list: ₹350 with Official ₹300")
    check("Hyderabad" in t and "Collect the green price" in t, "Dham note shown")
    pg.screenshot(path=f"{SHOTS}/04-devotee-price-list-phone.png")
    pg.keyboard.press("Escape")
    go(pg, f"/my/sales?date={sale_date}")
    main = pg.inner_text("main")
    check("(official ₹300)" in main and "(official ₹250)" in main, "sales form shows Dham price with official")
    pg.fill("#venue_0_name", "QA Dham price test")
    pg.fill(f"input[name=sold_0_{bg_en}]", "2")
    pg.fill(f"input[name=sold_0_{bg_te}]", "1")
    split = pg.locator("[data-testid=sale-split]").inner_text()
    check("₹1,000" in split and "₹850" in split and "₹150" in split, f"split: collect 1,000 = 850 back + 150 extra ({split!r})")
    pg.locator("[data-testid=sale-split]").scroll_into_view_if_needed()
    pg.screenshot(path=f"{SHOTS}/04-devotee-sale-split-phone.png")
    pg.locator("button:has-text('Send ✓')").click()
    pg.wait_for_timeout(2500)
    rid = sql(f"select r.id from daily_report r join \"user\" u on u.id=r.devotee_id where u.phone like '%9000000011' and r.report_date='{sale_date}'")
    check(bool(rid), "report saved")
    if rid:
        lines = sql(f"select string_agg(book_id||':'||sold_qty||'@'||price_paise||'/'||coalesce(official_price_paise::text,'-'), ',' order by book_id) from daily_report_line where report_id={rid}")
        check(lines == f"{bg_en}:2@35000/30000,{bg_te}:1@30000/25000", f"lines store Dham + official price: {lines}")
        check(sql(f"select sales_paise from daily_report where id={rid}") == "100000", "report value ₹1,000")
    check(not errs, f"no page errors devotee {errs}")
    ctx.close()

    print("5. Sector Sevak Collected Money: hand back + Dham extra")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/money")
    check(pg.locator("[data-testid=split-dham-extra]").count() == 1, "split card shown")
    ex = pg.locator("[data-testid=split-dham-extra]").inner_text()
    check("₹150" in ex, f"Dham extra ₹150 ({ex!r})")
    eq = pg.locator("[data-testid=split-equation]").inner_text()
    nums = [int(x.replace(",", "")) for x in re.findall(r"₹([\d,]+)", eq)]
    check(len(nums) == 3 and nums[0] == nums[1] + nums[2], f"books sold = hand back + Dham extra ({eq!r})")
    if rid:
        go(pg, f"/reports/{rid}")
        check("official ₹300" in pg.inner_text("main") and "Dham extra" in pg.inner_text("main"), "report detail shows official price + Dham extra note")
    go(pg, "/money")
    pg.screenshot(path=f"{SHOTS}/05-sector-money-desktop.png", full_page=True)
    ctx.close()
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, "/money")
    pg.locator("#split").scroll_into_view_if_needed()
    pg.screenshot(path=f"{SHOTS}/05-sector-money-phone.png", full_page=True)
    check(not errs, f"no page errors sector money {errs}")
    ctx.close()

    print("6. Chakra Sevak: tag + Dham extra per Dham, official prices only in list")
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/money")
    tbl = pg.locator("[data-testid=split-by-dham]").inner_text()
    check("Dham has its own prices" in tbl and "₹150" in tbl, "Chakra Sevak sees tag + ₹150 Dham extra")
    pg.screenshot(path=f"{SHOTS}/06-admin-money-desktop.png", full_page=True)
    t = panel_text(pg)
    check("Official ₹" not in t and "₹350" not in t.split("Bhagavad Gita As It Is")[1][:120], "Chakra Sevak price list shows official prices only")
    pg.keyboard.press("Escape")
    ctx.close()

    print("7. Official price raised above the Dham price → official wins")
    sql(f"update book set price_paise=32000 where id={bg_te}")
    ctx, pg, errs = login(b, DEVOTEE, D)
    go(pg, "/dashboard")
    t = panel_text(pg)
    seg = t.split("Bhagavad Gita As It Is")[1][:200]
    check("₹320" in seg and "Official ₹320" not in seg, "BG-TE shows official ₹320, not the old ₹300 Dham price")
    pg.keyboard.press("Escape")
    ctx.close()
    sql(f"update book set price_paise=25000 where id={bg_te}")

    print("8. Chakra Sevak turns it OFF → official prices again")
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/dham-settings")
    pg.locator(f"[data-testid=own_prices_allowed-{hyd}] button:has-text('Turn OFF')").click()
    pg.wait_for_timeout(1500)
    ctx.close()
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/dashboard")
    t = panel_text(pg)
    check("Official ₹" not in t and "Collect the green price" not in t, "devotee back to official prices")
    pg.keyboard.press("Escape")
    go(pg, f"/my/sales?date={sale_date}&edit=1")
    check("(official ₹" not in pg.inner_text("main"), "sales form back to official prices")
    ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print("\nFAILED:\n" + "\n".join(fails) if fails else "\nALL PASSED")
sys.exit(1 if fails else 0)
