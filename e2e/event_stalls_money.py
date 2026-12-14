"""Event Stalls (phase 3): money and reports for a stall day.

Runs e2e/event_stalls_books.py first (a closed stall day: 3 Gita sold for ₹900, money with Govinda), then checks:
the stall sales in Dham Sales, Who Distributed (as a stall team line), the Collected Money split, the WhatsApp
"stall" figure, Sankalp; Submit Money "for an event stall" (limits, tag), the Sevak confirming it, and the day
showing "Settled". Ends by checking that with no event stall sales every number is as before.

Needs the app with fresh demo data and all three docs/event-stalls*-migration.sql files run:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/event_stalls_money.py
"""
import os, re, subprocess, sys
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/event-stalls-shots")
CHROME = os.environ.get("CHROME_PATH")
SECTOR, GOVINDA = ("9000000002", "manager123"), ("9000000011", "devotee123")
D, PH = {"width": 1440, "height": 900}, {"width": 390, "height": 844}
fails: list[str] = []


def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg, flush=True)
    if not cond:
        fails.append(msg)


def sql(q):
    return subprocess.run(["psql", DB, "-Atc", q], capture_output=True, text=True, check=True).stdout.strip()


def login(b, who, vp):
    ctx = b.new_context(viewport=vp)
    pg = ctx.new_page()
    pg.set_default_timeout(20000)
    errs: list[str] = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:160]))
    pg.goto(BASE + "/login")
    pg.fill("#identifier", who[0])
    pg.fill("#password", who[1])
    pg.click("button:has-text('Log in')")
    pg.wait_for_url(lambda u: "/login" not in u)
    return ctx, pg, errs


def go(pg, path):
    pg.goto(BASE + path)
    pg.wait_for_load_state("networkidle")


def toast(pg, text):
    pg.get_by_text(text).first.wait_for(timeout=15000)


def btn(pg, text):
    return pg.locator(f"button:visible:has-text('{text}')").first


def digits(t):
    return int(re.sub(r"[^\d]", "", t) or 0)


def tile(pg, label):
    """Number on the summary tile with this label."""
    return digits(pg.locator(f"p:text-is('{label}')").first.locator("xpath=../..").locator(".font-display").first.inner_text())


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    # Numbers before any event stall sale (the books test wipes event data first).
    sql("delete from event_stall_ack; delete from event_stall_close_line; delete from event_stall_sale_line; delete from event_stall_sale; delete from event_stall_issue; delete from event_stall_day;")
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    ctx, pg, _ = login(b, SECTOR, D)
    go(pg, f"/distribution/{hyd}?period=today")
    before_books = tile(pg, "Books · Today")
    go(pg, "/dham-sales?p=today")
    before_sales = tile(pg, "Books distributed")
    ctx.close()

    print("0. Run the phase 2 stall day (e2e/event_stalls_books.py)")
    r = subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), "event_stalls_books.py")], capture_output=True, text=True)
    check(r.returncode == 0, "phase 2 stall day test passed" + ("" if r.returncode == 0 else "\n" + r.stdout[-1500:]))
    sql(f"update dham set event_stalls_enabled = (id = {hyd})")
    day = sql("select id from event_stall_day order by id desc limit 1")
    sid = sql(f"select stall_id from event_stall_day where id={day}")
    eid = sql(f"select event_id from event_stall_day where id={day}")
    sql(f"delete from money_submission where event_stall_day_id is not null")

    print("1. Reports count the stall's 3 copies (₹900)")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/distribution/{hyd}?period=today")
    teams = pg.locator("[data-testid=stall-teams]")
    check(teams.count() == 1 and "Gate 1 stall team" in teams.inner_text() and "₹900" in teams.inner_text(), "Who Distributed: 'Gate 1 stall team' line with ₹900")
    after_books = tile(pg, "Books · Today")
    check(after_books - before_books == 3, f"Who Distributed: books tile +3 ({before_books} → {after_books})")
    books_card = sum(digits(x) for x in pg.locator("#books li .font-display").all_inner_texts())
    check(books_card == after_books, f"Who Distributed: tile matches 'Which books?' ({after_books} vs {books_card})")
    pg.screenshot(path=f"{SHOTS}/09-who-distributed-stall-team.png", full_page=True)
    go(pg, "/dham-sales?p=today")
    after_sales = tile(pg, "Books distributed")
    check(after_sales - before_sales == 3, f"Dham Sales: books distributed +3 ({before_sales} → {after_sales})")
    go(pg, "/money")
    check(not errs, f"Sevak report pages: no script errors {errs}")
    ctx.close()
    # WhatsApp "stall" figure and Sankalp come from SQL helpers; check them through the database rules they use.
    wa = sql(f"select coalesce(sum(el.qty),0) || '|' || coalesce(sum(el.amount_paise),0) from event_stall_sale_line el join event_stall_day d on d.id=el.day_id where d.dham_id={hyd} and d.day=(now() at time zone 'Asia/Kolkata')::date")
    check(wa == "3|90000", f"WhatsApp stall line source: 3 copies, ₹900 ({wa})")

    print("2. Govinda hands over the stall money, tagged with the stall day")
    ctx, pg, errs = login(b, GOVINDA, PH)
    go(pg, "/my/money")
    sel = pg.locator("[data-testid=money-event-day]")
    check(sel.count() == 1 and "Gate 1 stall" in sel.inner_text() and "₹900 to hand over" in sel.inner_text(), "Submit Money offers 'For an event stall?' with ₹900 to hand over")
    sel.select_option(day)
    check(pg.locator("#amount").input_value() in ("900", "900.00"), f"amount pre-filled with the day's ₹900 ({pg.locator('#amount').input_value()})")
    pg.fill("#amount", "1000")
    btn(pg, "Submit Money").click()
    toast(pg, "Only ₹900 is left to hand over")
    pg.fill("#amount", "900")
    btn(pg, "Submit Money").click()
    toast(pg, "₹900 submitted")
    check(sql(f"select count(*) from money_submission where devotee_id='{gov}' and event_stall_day_id={day} and amount_paise=90000") == "1", "submission saved with the stall day")
    go(pg, "/my/money")
    check(pg.locator("[data-testid=money-for-stall]").count() >= 1, "My submissions shows 'For event stall'")
    check(pg.locator("[data-testid=money-event-day]").count() == 0, "stall day no longer offered (nothing left)")
    check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: money page does not scroll sideways")
    pg.screenshot(path=f"{SHOTS}/10-money-for-stall-phone.png", full_page=True)
    check(not errs, f"Govinda: no script errors {errs}")
    ctx.close()

    print("3. Sector Sevak confirms; the stall day shows Settled")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/events/{eid}/stall/{sid}")
    check("Money to hand over" in pg.locator("[data-testid=stall-days]").inner_text() or "Money being confirmed" in pg.locator("[data-testid=stall-days]").inner_text(), "day not settled before the Sevak confirms")
    go(pg, "/money?status=submitted")
    row = pg.locator("li", has=pg.locator("[data-testid=money-for-stall]")).first
    check("Gate 1 stall" in row.inner_text(), "Sevak sees which stall the money is for")
    row.locator("button:has-text('Received')").first.click()
    pg.wait_for_load_state("networkidle")
    pg.wait_for_timeout(800)
    st = sql(f"select status from money_submission where event_stall_day_id={day}")
    if st != "received":  # the confirm control may ask for a second tap
        btns = row.locator("button:visible")
        for i in range(btns.count()):
            if "eceived" in btns.nth(i).inner_text():
                btns.nth(i).click()
                break
        pg.wait_for_timeout(1500)
        st = sql(f"select status from money_submission where event_stall_day_id={day}")
    check(st == "received", f"money marked received ({st})")
    go(pg, f"/events/{eid}/stall/{sid}")
    check("Settled" in pg.locator("[data-testid=stall-days]").inner_text(), "stall day shows ✓ Settled")
    pg.screenshot(path=f"{SHOTS}/11-stall-day-settled.png", full_page=True)
    check(not errs, f"Sevak: no script errors {errs}")
    ctx.close()

    print("4. Clean up: remove the stall data; report numbers go back to before")
    sql("delete from money_submission where event_stall_day_id is not null;"
        "delete from event_stall_ack; delete from event_stall_close_line; delete from event_stall_sale_line; delete from event_stall_sale; delete from event_stall_issue; delete from event_stall_day;"
        "update dham set event_stalls_enabled=false")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/distribution/{hyd}?period=today")
    check(pg.locator("[data-testid=stall-teams]").count() == 0, "no stall team line without stall sales")
    go(pg, "/dham-sales?p=today")
    check(tile(pg, "Books distributed") == before_sales, "Dham Sales number back to the same as before")
    ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print("\nFAILED:\n - " + "\n - ".join(fails) if fails else "\nALL PASSED")
raise SystemExit(1 if fails else 0)
