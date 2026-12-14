"""Event Stalls (phase 2): a full stall day — books from the Dham store and a devotee's own books, Quick Sell, Undo,
Close today with a missing copy, the proportional split back to each owner, the ledger, money, helpers not registered.

Needs the app with fresh demo data and docs/event-stalls-migration.sql + docs/event-stalls-books-migration.sql run:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/event_stalls_books.py
"""
import os, re, subprocess
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/event-stalls-shots")
CHROME = os.environ.get("CHROME_PATH")
SECTOR, GOVINDA, LAKSHMI = ("9000000002", "manager123"), ("9000000011", "devotee123"), ("9000000012", "devotee123")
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


def stock(holder, book):
    return int(sql(f"select coalesce(sum(case when to_holder='{holder}' then qty else -qty end),0) from stock_movement where (to_holder='{holder}' or from_holder='{holder}') and book_id={book}"))


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    sevak = sql("select id from \"user\" where phone like '%9000000002'")
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    lak = sql("select id from \"user\" where phone like '%9000000012'")
    bg = int(sql("select id from book where sku='BG-EN'"))
    today = sql("select (now() at time zone 'Asia/Kolkata')::date")
    sql("delete from event_stall_ack; delete from event_stall_close_line; delete from event_stall_sale_line; delete from event_stall_sale; delete from event_stall_issue; delete from event_stall_day;"
        "delete from event_stall_guest; delete from event_stall_member; delete from event_stall; delete from book_event;"
        f"update dham set event_stalls_enabled = (id = {hyd});")
    eid = int(sql(f"insert into book_event (dham_id, name, place, start_date, end_date, created_by) values ({hyd}, 'Gita Jayanti Mela', 'NTR Stadium', '{today}', ('{today}'::date + 2), '{sevak}') returning id").split()[0])
    sid = int(sql(f"insert into event_stall (event_id, dham_id, name, in_charge_id, created_by) values ({eid}, {hyd}, 'Gate 1 stall', '{gov}', '{sevak}') returning id").split()[0])
    sid2 = int(sql(f"insert into event_stall (event_id, dham_id, name, created_by) values ({eid}, {hyd}, 'Food court stall', '{sevak}') returning id").split()[0])
    sql(f"insert into event_stall_member (event_id, stall_id, user_id, added_by) values ({eid},{sid},'{gov}','{sevak}'),({eid},{sid},'{lak}','{sevak}')")
    shelf0, gov0 = stock(f"dham:{hyd}", bg), stock(f"devotee:{gov}", bg)
    page = f"/events/{eid}/stall/{sid}"

    print("1. Sector Sevak gives 8 × Bhagavad Gita (English) from the Dham store; adds a helper")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/events/{eid}")
    check(pg.locator(f"[data-testid=stall-today-{sid}]").inner_text().startswith("No books"), "stall card: no books yet")
    pg.locator(f"[data-testid=open-stall-{sid}]").click()
    pg.wait_for_url(re.compile(r"/stall/\d+"))
    pg.locator("[data-testid=give-books]").click()
    pg.locator(f"[data-testid=give-{bg}]:visible").fill("8")
    btn(pg, "Give to the stall").click()
    toast(pg, "8 copies put on Gate 1 stall")
    check(sql(f"select count(*) from event_stall_day where stall_id={sid} and status='open'") == "1", "today's stall day opened")
    check(stock(f"dham:{hyd}", bg) == shelf0, "Dham shelf stock unchanged in the ledger (kept aside, not moved)")
    # helper not registered
    go(pg, f"/events/{eid}")
    pg.locator(f"[data-testid=add-guest-{sid}]").click()
    pg.locator("[data-testid=guest-name]:visible").fill("Ramesh")
    pg.locator("[data-testid=guest-phone]:visible").fill("9000000013")
    btn(pg, "Add helper").click()
    toast(pg, "is registered with this mobile number")
    pg.locator("[data-testid=guest-phone]:visible").fill("9876500001")
    btn(pg, "Add helper").click()
    toast(pg, 'Ramesh added to "Gate 1 stall".')
    go(pg, f"/events/{eid}")
    check(pg.locator("[data-testid=guest-row]").count() == 1, "helper shows in the team")
    gid = sql(f"select id from event_stall_guest where event_id={eid} and removed_at is null")
    pg.locator(f"[data-testid=guest-{gid}]").click()
    btn(pg, "Move").click()
    toast(pg, 'Ramesh moved to "Food court stall".')
    check(sql(f"select stall_id from event_stall_guest where event_id={eid} and removed_at is null") == str(sid2), "helper moved, history row kept")
    go(pg, f"/events/{eid}?tab=people")
    check("Ramesh" in pg.locator("[data-testid=guests-list]").inner_text(), "People tab lists the helper")
    check(not errs, f"Sevak: no script errors {errs}")
    ctx.close()

    print("2. Govinda (in-charge, phone) brings 2 of his own, sells 3 cash")
    ctx, pg, errs = login(b, GOVINDA, PH)
    go(pg, "/events")
    pg.locator("[data-testid=open-my-stall]").click()
    pg.wait_for_url(re.compile(r"/stall/\d+"))
    pg.wait_for_load_state("networkidle")
    pg.locator("[data-testid=bring-books]").click()
    pg.locator(f"[data-testid=give-{bg}]:visible").fill(str(gov0 + 5))
    btn(pg, "Bring to the stall").click()
    toast(pg, "You don't have that many free copies.")
    pg.locator(f"[data-testid=give-{bg}]:visible").fill("2")
    btn(pg, "Bring to the stall").click()
    toast(pg, "2 copies put on Gate 1 stall")
    go(pg, page)
    check("10" in pg.locator("[data-testid=stall-books]").inner_text(), "stall shows 10 Gita (8 Dham + 2 Govinda)")
    for _ in range(3):
        pg.locator(f"[data-testid=plus-{bg}]").click()
    check("900" in pg.locator("[data-testid=sell-total]").inner_text(), "running total ₹900 for 3 × ₹300")
    btn(pg, "Record sale").click()
    toast(pg, "Sold 3 · ₹900")
    pg.wait_for_load_state("networkidle")
    pg.screenshot(path=f"{SHOTS}/06-stall-sell-phone.png", full_page=True)
    check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: stall page does not scroll sideways")
    check(not errs, f"Govinda: no script errors {errs}")
    ctx.close()

    print("3. Lakshmi sells 2 by UPI; Govinda (in-charge) undoes it")
    ctx, pg, errs = login(b, LAKSHMI, PH)
    go(pg, page)
    pg.locator(f"[data-testid=plus-{bg}]").click()
    pg.locator(f"[data-testid=plus-{bg}]").click()
    pg.locator("label:has([data-testid=sell-mode-upi])").click()
    btn(pg, "Record sale").click()
    toast(pg, "Sold 2 · ₹600")
    ctx.close()
    ctx, pg, errs = login(b, GOVINDA, D)
    go(pg, page)
    lsale = sql(f"select id from event_stall_sale where stall_id={sid} and operator_id='{lak}' and reversal_of is null")
    pg.locator(f"[data-testid=undo-{lsale}]").click()
    btn(pg, "Undo sale").click()
    toast(pg, "Please write why")
    pg.locator(f"[data-testid=undo-reason-{lsale}]").fill("Customer changed mind")
    btn(pg, "Undo sale").click()
    toast(pg, "Sale undone")
    check(sql(f"select sum(qty) from event_stall_sale_line where day_id=(select id from event_stall_day where stall_id={sid})") == "3", "net sold = 3 after undo")
    check(sql(f"select sum(total_paise) from event_stall_sale where recipient_id='{lak}' and stall_id={sid}") == "0", "Lakshmi's stall money nets to 0 after undo")

    print("4. Close today: 6 counted (7 expected) → 1 missing, note needed; split back to owners")
    go(pg, page)
    pg.locator("[data-testid=close-day]").click()
    pg.locator(f"[data-testid=count-{bg}]").fill("6")
    check(pg.locator("[data-testid=missing-note]").is_visible(), "form warns 1 copy missing")
    btn(pg, "Close today").click()
    toast(pg, "1 copy is missing.")
    pg.fill("[data-testid=close-note]", "One copy torn by rain")
    btn(pg, "Close today").click()
    toast(pg, "Gate 1 stall closed for today")
    day = sql(f"select id from event_stall_day where stall_id={sid}")
    lines = dict((l.split("|")[0], l.split("|")[1:]) for l in sql(f"select holder, given, sold, back, missing from event_stall_close_line where day_id={day}").splitlines())
    check(lines.get(f"dham:{hyd}") == ["8", "2", "5", "1"], f"Dham store: given 8, sold 2, back 5, missing 1 ({lines.get(f'dham:{hyd}')})")
    check(lines.get(f"devotee:{gov}") == ["2", "1", "1", "0"], f"Govinda: given 2, sold 1, back 1 ({lines.get(f'devotee:{gov}')})")
    check(stock(f"dham:{hyd}", bg) == shelf0 - 3, "Dham shelf ledger: −2 sold −1 missing")
    check(stock(f"devotee:{gov}", bg) == gov0 - 1, "Govinda's books: −1 sold")
    check(sql(f"select count(*) from stock_movement where event_stall_day_id={day}") != "0", "ledger rows tagged with the stall day")
    check(sql(f"select count(*) from event_stall_issue i join event_stall_day d on d.id=i.day_id where d.status='open'") == "0", "nothing kept aside any more")
    go(pg, page)
    check(pg.get_by_text("are back with you").count() == 1, "Govinda is asked to confirm his books are back")
    btn(pg, "I got my books back").click()
    toast(pg, "marked as received")
    pg.screenshot(path=f"{SHOTS}/07-stall-closed-desktop.png", full_page=True)
    check(not errs, f"Govinda desktop: no script errors {errs}")
    ctx.close()

    print("5. Money with Govinda counts in collected; Sevak sees the day")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/events/{eid}")
    check(pg.locator(f"[data-testid=stall-today-{sid}]").inner_text().startswith("No books"), "stall card back to: no books on the stall now")
    go(pg, page)
    t = pg.locator("[data-testid=stall-days]").inner_text()
    check("3 sold" in t and "1 missing" in t and "₹900" in t, "Days list: 3 sold, ₹900, 1 missing")
    check(sql(f"select sum(total_paise) from event_stall_sale where recipient_id='{gov}'") == "90000", "₹900 recorded as with Govinda")
    pg.screenshot(path=f"{SHOTS}/08-stall-days-desktop.png", full_page=True)
    check(not errs, f"Sevak: no script errors {errs}")
    ctx.close()
    sql("update dham set event_stalls_enabled=false")
    b.close()


with sync_playwright() as p:
    run(p)
print("\nFAILED:\n - " + "\n - ".join(fails) if fails else "\nALL PASSED")
raise SystemExit(1 if fails else 0)
