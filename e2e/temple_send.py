"""Temple Store → Dhams, step 1: the Temple Store Sevak sends books to a Dham; its Sector Sevak accepts.

Checks the Dham stock changes only on acceptance, copies are Temple Store lots linked to the send and dated on the
Temple Store Sevak's date, differences need a note, a send not yet accepted can be cancelled.
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/temple_send.py
"""
import datetime, os, subprocess, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/temple-send-shots")
CHROME = os.environ.get("CHROME_PATH")
SECTOR, STORE = ("9000000002", "manager123"), ("9000000021", "devotee123")
D, PH = {"width": 1440, "height": 900}, {"width": 390, "height": 844}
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


def toast(pg):
    pg.wait_for_timeout(1800)
    return pg.inner_text("body")


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    bg_en = int(sql("select id from book where sku='BG-EN'"))
    bg_te = int(sql("select id from book where sku='BG-TE'"))
    dham = lambda: int(sql(f"select coalesce(sum(case when to_holder='dham:{hyd}' then qty else -qty end),0) from stock_movement where to_holder='dham:{hyd}' or from_holder='dham:{hyd}'"))
    sql("update \"user\" set onboarded = true where phone like '%90000000%'")
    # Temple sale stays OFF: Temple Store → Dhams must work without it.
    assert sql("select temple_sales_enabled from organization limit 1") == "f"
    sql("update \"user\" set role = 'temple_store', dham_id = null where phone like '%9000000021'")
    y = str(datetime.date.fromisoformat(sql("select (now() at time zone 'Asia/Kolkata')::date")) - datetime.timedelta(days=1))
    stock0 = dham()

    print("1. Temple Store Sevak sends 10 Gita (EN) + 5 Gita (TE) to Hyderabad, dated yesterday (phone)")
    ctx, pg, errs = login(b, STORE, PH)
    go(pg, "/dashboard")
    check(pg.locator("[data-testid=temple-sale-off-note]").count() == 1, "Temple sale OFF: note shown, sending still offered")
    check(pg.locator("[data-testid=give-books]").count() == 0, "no 'Give books' while Temple sale is OFF")
    pg.locator("[data-testid=send-to-dham]").click()
    pg.wait_for_load_state("networkidle")
    pg.select_option("#send-dham", str(hyd))
    pg.fill("#send-date", y)
    pg.fill("#send-place", "Marathon")
    pg.fill(f"#send_{bg_en}", "10")
    pg.fill(f"#send_{bg_te}", "5")
    check("Sending 15 books" in pg.locator("[data-testid=send-total]").inner_text(), "live total 15")
    pg.screenshot(path=f"{SHOTS}/01-store-send-phone.png", full_page=True)
    pg.locator("button:has-text('Send to Dham')").click()
    toast(pg)
    sid = sql(f"select id from temple_send where dham_id={hyd} and status='on_the_way' order by id desc limit 1")
    check(bool(sid), "send recorded")
    check(sql(f"select send_date from temple_send where id={sid or 0}") == y, "dated on the Temple Store Sevak's date")
    check(dham() == stock0, "Dham stock unchanged before acceptance")
    go(pg, "/temple/dhams")
    check(pg.locator(f"[data-testid=send-{sid}]").count() == 1, "listed under sends")
    check("15" in pg.locator("[data-testid=send-tiles]").inner_text(), "tile: 15 waiting")
    go(pg, "/temple/dhams?status=on_the_way")
    check(pg.locator("[data-testid=send-by-book-total]").inner_text() == "15", "Waiting tile → by book, adds up to 15")
    go(pg, "/temple/dhams")
    # a second send, then cancelled
    pg.select_option("#send-dham", str(hyd))
    pg.fill(f"#send_{bg_en}", "3")
    pg.locator("button:has-text('Send to Dham')").click()
    toast(pg)
    sid2 = sql(f"select max(id) from temple_send where dham_id={hyd}")
    go(pg, "/temple/dhams")
    pg.locator(f"[data-testid=cancel-send-{sid2}]").click()
    pg.locator(f"[data-testid=send-{sid2}] button:has-text('Yes, cancel it')").click()
    toast(pg)
    check(sql(f"select status from temple_send where id={sid2}") == "cancelled", "second send cancelled")
    check(not errs, f"no page errors store {errs}")
    ctx.close()

    print("2. Sector Sevak sees it on Home and accepts: 10 EN arrived, 4 TE (note needed)")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/dashboard")
    check(pg.locator("[data-testid=temple-send-card]").count() == 1, "Home card: books to accept")
    go(pg, "/temple/from-store")
    rows = pg.locator(f"[data-testid=accept-lines-{sid}] tbody tr")
    for i in range(rows.count()):
        if "Telugu" in rows.nth(i).inner_text() or "తెలుగు" in rows.nth(i).inner_text():
            rows.nth(i).locator("input").fill("4")
    pg.locator(f"[data-testid=waiting-{sid}] button:has-text('Accept')").click()
    check("check the numbers" in toast(pg).lower(), "difference without a note refused")
    pg.fill(f"#accept-note-{sid}", "1 Telugu Gita missing")
    pg.screenshot(path=f"{SHOTS}/02-sector-accept-desktop.png", full_page=True)
    pg.locator(f"[data-testid=waiting-{sid}] button:has-text('Accept')").click()
    toast(pg)
    check(sql(f"select status from temple_send where id={sid}") == "partly_received", "accepted with differences")
    check(dham() == stock0 + 14, f"Dham stock +14 ({dham() - stock0})")
    check(sql(f"select count(*) from stock_lot where temple_send_id={sid} and source='temple_store'") == "2", "2 Temple Store lots linked to the send")
    check(sql(f"select distinct movement_date from stock_movement where reference='TSD-{int(sid):05d}'") == y, "movements dated on the send date")
    check(not errs, f"no page errors sector {errs}")
    ctx.close()

    print("3. Temple Store Sevak sees the difference")
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/temple/dhams?status=partly_received")
    t = pg.inner_text("main")
    check("1 Telugu Gita missing" in t and "4 arrived" in t, "difference + note shown")
    check(sql(f"select count(*) from notification where title like 'TSD-{int(sid):05d} accepted%'") == "1", "Temple Store Sevak notified")
    pg.screenshot(path=f"{SHOTS}/03-store-diff-desktop.png", full_page=True)
    ctx.close()

    print("4. 3 Gita (EN) from the send are sold: their money goes 'To Temple Store', not Central")
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    price = int(sql(f"select price_paise from book where id={bg_en}"))
    lot = sql(f"select id from stock_lot where temple_send_id={sid} and book_id={bg_en}")
    today = sql(f"select d::date from generate_series(current_date - 60, current_date, interval '1 day') d where not exists (select 1 from daily_report r where r.devotee_id='{gov}' and r.report_date=d::date) limit 1")
    rid = sql(f"insert into daily_report (devotee_id, dham_id, report_date, status, total_sold, sales_paise, collected_paise) values ('{gov}', {hyd}, '{today}', 'approved', 3, {3*price}, {3*price}) returning id").splitlines()[0]
    sql(f"insert into daily_report_line (report_id, book_id, opening_qty, sold_qty, price_paise, amount_paise) values ({rid}, {bg_en}, 3, 3, {price}, {3*price})")
    sql(f"insert into stock_movement (kind, book_id, qty, from_holder, to_holder, movement_date, created_by, lot_id, report_id, dham_id) values ('sold', {bg_en}, 3, 'dham:{hyd}', 'sold', '{today}', '{gov}', {lot}, {rid}, {hyd})")
    rs = lambda p: f"₹{p // 100:,}"
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/money")
    tile = pg.locator("[data-testid=split-temple]")
    check(tile.count() == 1 and rs(3 * price) in tile.inner_text(), f"Sector Sevak money: To Temple Store {rs(3*price)}")
    pg.screenshot(path=f"{SHOTS}/04-sector-money-desktop.png", full_page=True)

    print("5. Sector Sevak gives back 5 Gita (EN) to the Temple Store (on the way until confirmed)")
    go(pg, "/returns")
    pg.evaluate("document.querySelectorAll('input[name^=central_],input[name^=temple_],input[name^=dcentral_],input[name^=dtemple_]').forEach(i=>{i.value=''})")
    pg.fill(f"[data-testid=temple_{bg_en}]", "5")
    pg.locator("button:has-text('Send these back')").click()
    toast(pg)
    ret = sql(f"select id from dham_return where dham_id={hyd} and target='temple' order by id desc limit 1")
    check(sql(f"select status from dham_return where id={ret or 0}") == "on_the_way", "Temple return on the way")
    check(dham() == stock0 + 14 - 3 - 5, f"Dham stock -5 ({dham() - stock0})")
    go(pg, "/temple/from-store")
    a = pg.locator("[data-testid=dham-temple-account]").inner_text()
    check(rs(3 * price) in a, f"Dham account shows due ({a!r})")
    check(not errs, f"no page errors sector {errs}")
    ctx.close()

    print("6. Temple Store Sevak confirms the return, records a payment; balance shown")
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/temple/dhams")
    pg.locator(f"[data-testid=ret-{ret}] button:has-text('Confirm received')").click()
    toast(pg)
    check(sql(f"select status from dham_return where id={ret}") == "received", "return confirmed")
    check(sql(f"select coalesce(sum(qty),0) from stock_movement where reference='return:{ret}' and to_holder='temple'") == "5", "5 copies back at the Temple Store")
    go(pg, "/temple/accounts")
    row = pg.locator(f"[data-testid=acct-{hyd}]").inner_text()
    check("14" in row and rs(3 * price) in row, f"account row: accepted 14, due ({row!r})")
    pg.select_option("#pay-dham", str(hyd))
    pg.fill("#pay-cash", str(2 * price // 100))
    pg.locator("button:has-text('Record payment')").click()
    toast(pg)
    go(pg, "/temple/accounts")
    row = pg.locator(f"[data-testid=acct-{hyd}]").inner_text()
    check(rs(price) in row.split("\n")[-1] or rs(price) in row, f"balance = one copy ({row!r})")
    pg.screenshot(path=f"{SHOTS}/05-store-accounts-desktop.png", full_page=True)
    go(pg, "/dashboard")
    check(rs(price) in pg.locator("[data-testid=temple-store-home]").inner_text(), "store home: balance from Dhams")
    check(not errs, f"no page errors store {errs}")
    ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
