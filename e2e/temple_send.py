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
    sql("update organization set temple_sales_enabled = true")
    sql("update \"user\" set is_temple_store_sevak = true where phone like '%9000000021'")
    y = str(datetime.date.fromisoformat(sql("select (now() at time zone 'Asia/Kolkata')::date")) - datetime.timedelta(days=1))
    stock0 = dham()

    print("1. Temple Store Sevak sends 10 Gita (EN) + 5 Gita (TE) to Hyderabad, dated yesterday (phone)")
    ctx, pg, errs = login(b, STORE, PH)
    go(pg, "/dashboard")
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
    b.close()


with sync_playwright() as p:
    run(p)
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
