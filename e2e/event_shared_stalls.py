"""Event Stalls — shared stalls: the "Separate / Event shared stalls" choice on the event, Move books between stalls,
and the event total tiles. Separate events must work exactly as before (no Move, no total).

Needs the app with demo data and the event-stalls SQL files + docs/event-shared-stalls-migration.sql run:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/event_shared_stalls.py
"""
import os, re, subprocess
from playwright.sync_api import sync_playwright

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


def stock(holder, book):
    return int(sql(f"select coalesce(sum(case when to_holder='{holder}' then qty else -qty end),0) from stock_movement where (to_holder='{holder}' or from_holder='{holder}') and book_id={book}"))


def sell(pg, bg, n):
    for _ in range(n):
        pg.locator(f"[data-testid=plus-{bg}]").click()
    btn(pg, "Record sale").click()
    toast(pg, f"Sold {n} · ₹")
    pg.wait_for_load_state("networkidle")


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    sevak = sql("select id from \"user\" where phone like '%9000000002'")
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    bg = int(sql("select id from book where sku='BG-EN'"))
    today = sql("select (now() at time zone 'Asia/Kolkata')::date")
    sql("delete from event_stall_ack; delete from event_stall_close_line; delete from event_stall_sale_line; delete from event_stall_sale; delete from event_stall_issue; delete from event_stall_day;"
        "delete from event_stall_guest; delete from event_stall_member; delete from event_stall; delete from book_event;"
        f"update dham set event_stalls_enabled = (id = {hyd}); update \"user\" set onboarded = true; delete from notification where title like '%books moved:%';")
    # A separate-stalls event made the old way (column default) must stay as before.
    old = int(sql(f"insert into book_event (dham_id, name, start_date, end_date, created_by) values ({hyd}, 'Old Mela', '{today}', '{today}', '{sevak}') returning id").split()[0])
    old_s = int(sql(f"insert into event_stall (event_id, dham_id, name, created_by) values ({old}, {hyd}, 'Old stall A', '{sevak}') returning id").split()[0])
    sql(f"insert into event_stall (event_id, dham_id, name, created_by) values ({old}, {hyd}, 'Old stall B', '{sevak}')")
    shelf0 = stock(f"dham:{hyd}", bg)

    print("1. Sector Sevak creates KPRIT College with Event shared stalls and adds two stalls")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/events")
    check(pg.locator("[data-testid=stall-kind-separate]").is_checked(), "create form: Separate stalls is the default")
    pg.fill("[data-testid=event-name]", "KPRIT College")
    pg.locator("label:has([data-testid=stall-kind-shared])").click()
    btn(pg, "Create event").click()
    pg.wait_for_url(re.compile(r"/events/\d+"))
    eid = int(sql("select id from book_event where name='KPRIT College'"))
    check(sql(f"select shared_stalls from book_event where id={eid}") == "t", "saved as shared stalls")
    for name in ("Stall 1", "Stall 2"):
        go(pg, f"/events/{eid}")
        if pg.locator("[data-testid=add-stall]").count():
            pg.locator("[data-testid=add-stall]").first.click()
        pg.locator("[data-testid=stall-name]:visible").fill(name)
        btn(pg, "Add stall").click()
        toast(pg, name)
    s1 = int(sql(f"select id from event_stall where event_id={eid} and name='Stall 1'"))
    s2 = int(sql(f"select id from event_stall where event_id={eid} and name='Stall 2'"))
    sql(f"update event_stall set in_charge_id='{gov}' where id={s1}; insert into event_stall_member (event_id, stall_id, user_id, added_by) values ({eid},{s1},'{gov}','{sevak}')")
    go(pg, f"/events/{eid}")
    check(pg.get_by_text("Event shared stalls · one pool of books").count() == 1, "event page says Event shared stalls")
    check(pg.locator("[data-testid=event-total]").count() == 1, "event total tiles shown")

    print("2. Give 10 to Stall 1, sell 3, move too many (refused), move 4 to Stall 2")
    go(pg, f"/events/{eid}/stall/{s1}")
    check(pg.locator("[data-testid=move-books]").count() == 0, "no Move before the stall has books")
    pg.locator("[data-testid=give-books]").click()
    pg.locator(f"[data-testid=give-{bg}]:visible").fill("10")
    btn(pg, "Give to the stall").click()
    toast(pg, "10 copies put on Stall 1")
    go(pg, f"/events/{eid}/stall/{s1}")
    sell(pg, bg, 3)
    go(pg, f"/events/{eid}/stall/{s1}")
    pg.locator("[data-testid=move-books]").click()
    check("7 can move" in pg.locator("[data-testid=move-books]").locator("xpath=..").inner_text() or pg.get_by_text("7 can move").count() > 0, "Move form: 7 can move (10 given − 3 sold)")
    pg.locator(f"[data-testid=move-{bg}]:visible").fill("8")
    btn(pg, "Move books").click()
    toast(pg, "Only 7 can move")
    pg.locator(f"[data-testid=move-{bg}]:visible").fill("4")
    btn(pg, "Move books").click()
    toast(pg, "4 copies moved to Stall 2")
    d1 = sql(f"select id from event_stall_day where stall_id={s1} and status='open'")
    d2 = sql(f"select id from event_stall_day where stall_id={s2} and status='open'")
    check(d2 != "", "Stall 2's day opened by the move")
    check(sql(f"select sum(qty) from event_stall_issue where day_id={d1}") == "6", "Stall 1 now has 6 given (10 − 4)")
    check(sql(f"select sum(qty) from event_stall_issue where day_id={d2}") == "4", "Stall 2 has 4")
    check(stock(f"dham:{hyd}", bg) == shelf0, "Dham shelf ledger unchanged by the move")
    check(sql(f"select count(*) from notification where title like '4 books moved: Stall 1 → Stall 2%'") == "1", "Stall 1 in-charge told about the move")
    pg.screenshot(path=f"{SHOTS}/20-shared-stall-move-desktop.png", full_page=True)

    print("3. Sell 2 on Stall 2; event total shows both stalls")
    go(pg, f"/events/{eid}/stall/{s2}")
    sell(pg, bg, 2)
    go(pg, f"/events/{eid}")
    t = pg.locator("[data-testid=event-total]").inner_text()
    check("5" in t.split("Books sold")[1][:20], f"total sold 5 ({t!r})")
    check("₹1,500" in t, "total money ₹1,500 (5 × ₹300)")
    check(re.search(r"On the stalls now\D*5", t), "5 still on the stalls (3 + 2)")
    pg.screenshot(path=f"{SHOTS}/21-shared-event-total-desktop.png", full_page=True)

    print("4. Close both stalls: ledger takes off the 5 sold, nothing kept aside")
    for sid, left in ((s1, "3"), (s2, "2")):
        go(pg, f"/events/{eid}/stall/{sid}")
        pg.locator("[data-testid=close-day]").click()
        pg.locator(f"[data-testid=count-{bg}]").fill(left)
        btn(pg, "Close today").click()
        toast(pg, "closed for today")
    check(stock(f"dham:{hyd}", bg) == shelf0 - 5, "Dham shelf ledger −5 sold")
    check(sql(f"select count(*) from event_stall_issue i join event_stall_day d on d.id=i.day_id where d.status='open'") == "0", "nothing kept aside any more")
    lines = sql(f"select string_agg(given||'/'||sold||'/'||back, ',') from event_stall_close_line where day_id in ({d1},{d2})")
    check(lines in ("6/3/3,4/2/2", "4/2/2,6/3/3"), f"close lines Stall 1 6/3/3, Stall 2 4/2/2 ({lines})")
    go(pg, f"/events/{eid}")
    t = pg.locator("[data-testid=event-total]").inner_text()
    check("₹1,500" in t, "total money stays ₹1,500 after closing")

    print("5. Separate events: no Move, no total; switching KPRIT to Separate hides them")
    go(pg, f"/events/{old}")
    check(pg.locator("[data-testid=event-total]").count() == 0, "separate event: no total tiles")
    check(pg.get_by_text("Separate stalls").count() >= 1, "separate event says Separate stalls")
    go(pg, f"/events/{old}/stall/{old_s}")
    pg.locator("[data-testid=give-books]").click()
    pg.locator(f"[data-testid=give-{bg}]:visible").fill("2")
    btn(pg, "Give to the stall").click()
    toast(pg, "2 copies put on Old stall A")
    go(pg, f"/events/{old}/stall/{old_s}")
    check(pg.locator("[data-testid=move-books]").count() == 0, "separate event: no Move button")
    go(pg, f"/events/{eid}")
    pg.locator("[data-testid=edit-event]").click()
    check(pg.locator("[data-testid=stall-kind-shared]:visible").is_checked(), "edit form shows Event shared stalls chosen")
    pg.locator("label:has([data-testid=stall-kind-separate]):visible").click()
    btn(pg, "Save").click()
    toast(pg, "Event saved")
    check(sql(f"select shared_stalls from book_event where id={eid}") == "f", "changed to separate")
    go(pg, f"/events/{eid}")
    check(pg.locator("[data-testid=event-total]").count() == 0, "total tiles gone after switching to Separate")
    check(not errs, f"Sevak: no script errors {errs}")
    ctx.close()

    print("6. Phone: in-charge sees Move on a shared stall, page fits")
    sql(f"update book_event set shared_stalls=true where id={eid}")
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, f"/events/{eid}/stall/{s1}")
    pg.locator("[data-testid=give-books]").click()
    pg.locator(f"[data-testid=give-{bg}]:visible").fill("2")
    btn(pg, "Give to the stall").click()
    toast(pg, "2 copies put on Stall 1")
    ctx.close()
    ctx, pg, errs = login(b, GOVINDA, PH)
    go(pg, f"/events/{eid}/stall/{s1}")
    check(pg.locator("[data-testid=move-books]").count() == 1, "in-charge sees Move books")
    pg.locator("[data-testid=move-books]").click()
    pg.screenshot(path=f"{SHOTS}/22-shared-stall-move-phone.png", full_page=True)
    check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: stall page does not scroll sideways")
    go(pg, f"/events/{eid}")
    pg.screenshot(path=f"{SHOTS}/23-shared-event-total-phone.png", full_page=True)
    check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: event page does not scroll sideways")
    check(not errs, f"Govinda: no script errors {errs}")
    ctx.close()
    # Leave no copies kept aside for later tests (the smoke test adds up shelf + devotees).
    sql("delete from event_stall_issue where day_id in (select id from event_stall_day where status='open'); delete from event_stall_day where status='open';"
        "update dham set event_stalls_enabled=false")
    b.close()


with sync_playwright() as p:
    run(p)
print("\nFAILED:\n - " + "\n - ".join(fails) if fails else "\nALL PASSED")
raise SystemExit(1 if fails else 0)
