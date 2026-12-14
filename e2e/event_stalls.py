"""Event Stalls (phase 1): events, stalls, teams — whole flow from each person's view, phone and desktop.

Needs the app with fresh demo data (Hyderabad Dham: Sector Sevak 9000000002, devotees Govinda / Lakshmi / Hari / Sita)
and the SQL docs/event-stalls-migration.sql run on the database:
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/event_stalls.py
Checks the switch OFF leaves the app unchanged, then: create event, add stalls, put devotees on, in-charge, move,
take off, the Not-on-any-stall numbers on every view, the devotee's own view, the devotee page history, finish, switch OFF.
"""
import os, re, subprocess
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/event-stalls-shots")
CHROME = os.environ.get("CHROME_PATH")
ADMIN, SECTOR, DEVOTEE = ("9000000001", "admin123"), ("9000000002", "manager123"), ("9000000011", "devotee123")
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


def menu_has(pg, label):
    """Menu links (desktop sidebar or phone menu markup) that go to /events."""
    return pg.locator("a[href='/events']").count() > 0


def toast(pg, text):
    pg.get_by_text(text).first.wait_for(timeout=15000)


def tile(pg, label):
    t = pg.locator("a", has=pg.get_by_text(label, exact=True)).first.inner_text()
    m = re.search(r"\n\s*([\d,]+)", t)
    return int(m.group(1).replace(",", "")) if m else -1


def no_sideways(pg):
    return pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    sql(f"update dham set event_stalls_enabled=false; delete from event_stall_member; delete from event_stall; delete from book_event;")
    eligible = int(sql(f"select count(*) from \"user\" where dham_id={hyd} and is_active and approval_status='approved' and (role='manager' or (role='devotee' and can_distribute_books))"))

    print("1. Switch OFF: nothing new anywhere")
    for who in (SECTOR, DEVOTEE, ADMIN):
        ctx, pg, errs = login(b, who, D)
        go(pg, "/dashboard")
        check(not menu_has(pg, "Event Stalls"), f"{who[0]}: no Event Stalls in the menu")
        go(pg, "/events")
        check(pg.get_by_text("Event Stalls is turned off").count() > 0, f"{who[0]}: /events says it is off")
        if who == SECTOR:
            go(pg, "/dham-settings")
            row = pg.locator(f"[data-testid=event_stalls_enabled-{hyd}]")
            check(row.count() == 1 and row.get_by_role("button").count() == 0, "Sector Sevak sees the switch but cannot change it")
        check(not errs, f"{who[0]}: no script errors {errs}")
        ctx.close()

    print("2. Chakra Sevak turns it ON for Hyderabad")
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/dham-settings")
    pg.locator(f"[data-testid=event_stalls_enabled-{hyd}] button:has-text('Turn ON')").click()
    toast(pg, "Event Stalls: ON")
    check(sql(f"select event_stalls_enabled from dham where id={hyd}") == "t", "saved ON")
    go(pg, "/dashboard")
    check(menu_has(pg, "Event Stalls"), "Chakra Sevak menu now has Event Stalls")
    ctx.close()

    print("3. Sector Sevak (phone): create event, add stalls")
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, "/dashboard")
    check(menu_has(pg, "Event Stalls"), "Sector Sevak menu has Event Stalls")
    go(pg, "/events")
    pg.fill("[data-testid=event-name]", "Gita Jayanti Mela")
    pg.fill("#ev-place", "NTR Stadium")
    pg.click("button:has-text('Create event')")
    pg.wait_for_url(re.compile(r"/events/\d+"))
    pg.wait_for_load_state("networkidle")
    eid = int(re.search(r"/events/(\d+)", pg.url).group(1))
    check(pg.locator("[data-testid=stall-name]").is_visible(), "new event shows the add-stall form open")
    pg.fill("[data-testid=stall-name]", "Gate 1 stall")
    pg.click("button:has-text('Add stall')")
    toast(pg, 'Stall "Gate 1 stall" added.')
    pg.wait_for_load_state("networkidle")
    pg.fill("[data-testid=stall-name]", "gate 1 STALL")
    pg.locator("button:visible:has-text('Add stall')").last.click()
    toast(pg, "A stall with this name is already in this event.")
    pg.fill("[data-testid=stall-name]", "Food court stall")
    pg.locator("button:visible:has-text('Add stall')").last.click()
    toast(pg, 'Stall "Food court stall" added.')
    s1 = int(sql(f"select id from event_stall where event_id={eid} and name='Gate 1 stall'"))
    s2 = int(sql(f"select id from event_stall where event_id={eid} and name='Food court stall'"))
    go(pg, f"/events/{eid}")
    check(pg.locator("[data-testid=add-stall]").count() == 1 and not pg.locator("[data-testid=stall-name]").is_visible(), "with stalls, adding sits behind + Add stall")
    check(tile(pg, "Not on any stall") == eligible, f"Not on any stall = {eligible} before anyone is put on")
    check(no_sideways(pg), "phone: event page does not scroll sideways")
    pg.screenshot(path=f"{SHOTS}/01-event-empty-phone.png", full_page=True)

    print("4. Put devotees on stalls (one by one and several at once)")
    gov = sql("select id from \"user\" where phone like '%9000000011'")
    lak = sql("select id from \"user\" where phone like '%9000000012'")
    hari = sql("select id from \"user\" where phone like '%9000000013'")
    sita = sql("select id from \"user\" where phone like '%9000000014'")
    sel = pg.locator(f"[data-testid=pick-stall-{gov}]")
    sel.select_option(str(s1))
    sel.locator("xpath=..").locator("button:has-text('Put on')").click()
    toast(pg, "Govinda Sharma put on")
    pg.wait_for_load_state("networkidle")
    # Several at once onto Food court
    pg.locator(f"[data-testid=add-people-{s2}]").click()
    pg.locator(f"[data-testid=tick-{lak}]:visible").check()
    pg.locator(f"[data-testid=tick-{hari}]:visible").check()
    pg.locator("button:visible:has-text('Add 2 to Food court stall')").click()
    toast(pg, "2 devotees put on")
    go(pg, f"/events/{eid}")
    check(tile(pg, "Devotees on stalls") == 3, "3 devotees on stalls")
    check(tile(pg, "Not on any stall") == eligible - 3, f"Not on any stall = {eligible - 3}")
    check(pg.locator("[data-testid=not-assigned-row]").count() == eligible - 3, "Not-on-any-stall list matches the tile")

    print("5. In-charge, move, take off")
    pg.locator(f"[data-testid=member-{lak}]").click()
    pg.locator("button:visible:has-text('Make in-charge of Food court stall')").click()
    toast(pg, "Lakshmi Reddy is now in-charge")
    check(sql(f"select in_charge_id from event_stall where id={s2}") == lak, "Lakshmi saved as in-charge")
    go(pg, f"/events/{eid}")
    check("1 / 2" in pg.locator("a", has=pg.get_by_text("In-charge chosen", exact=True)).first.inner_text(), "In-charge chosen tile: 1 / 2")
    # move Lakshmi to Gate 1 → Food court loses its in-charge
    pg.locator(f"[data-testid=member-{lak}]").click()
    mv = pg.locator(f"[data-testid=pick-stall-{lak}]")
    mv.select_option(str(s1))
    mv.locator("xpath=..").locator("button:has-text('Move')").click()
    toast(pg, "Lakshmi Reddy put on")
    check(sql(f"select stall_id from event_stall_member where user_id='{lak}' and removed_at is null") == str(s1), "Lakshmi moved to Gate 1")
    check(sql(f"select coalesce(in_charge_id,'') from event_stall where id={s2}") == "", "Food court has no in-charge after she moved")
    check(sql(f"select count(*) from event_stall_member where user_id='{lak}' and event_id={eid}") == "2", "history keeps her old stall")
    go(pg, f"/events/{eid}")
    pg.locator(f"[data-testid=member-{gov}]").click()
    pg.locator("button:visible:has-text('Make in-charge of Gate 1 stall')").click()
    toast(pg, "Govinda Sharma is now in-charge")
    go(pg, f"/events/{eid}")
    pg.locator(f"[data-testid=member-{hari}]").click()
    pg.locator("button:visible:has-text('Take off this stall')").click()
    toast(pg, "Hari Krishna Rao taken off the stall")
    go(pg, f"/events/{eid}")
    check(tile(pg, "Devotees on stalls") == 2 and tile(pg, "Not on any stall") == eligible - 2, "numbers follow the changes")
    check(no_sideways(pg), "phone: no sideways scroll with teams")
    pg.screenshot(path=f"{SHOTS}/02-teams-phone.png", full_page=True)
    check(not errs, f"Sector Sevak phone: no script errors {errs}")
    ctx.close()

    print("6. People tab (desktop): who is where, who is not, history")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/events/{eid}")
    pg.screenshot(path=f"{SHOTS}/03-teams-desktop.png", full_page=True)
    pg.locator("a", has=pg.get_by_text("Not on any stall", exact=True)).first.click()
    pg.wait_for_url(re.compile(r"show=off"))
    pg.wait_for_load_state("networkidle")
    n = pg.locator("[data-testid=people-row]").count()
    check(n == eligible - 2, f"Not on any stall tile opens exactly that many people ({n})")
    go(pg, f"/events/{eid}?tab=people")
    pg.fill("[data-testid=people-search]", "Lakshmi") if pg.locator("[data-testid=people-search]").count() else None
    t = pg.locator("[data-testid=people-row]", has_text="Lakshmi Reddy").inner_text()
    check("Gate 1 stall" in t and "Earlier: Food court stall" in t, "Lakshmi: now Gate 1, earlier Food court")
    pg.screenshot(path=f"{SHOTS}/04-people-desktop.png", full_page=True)
    go(pg, f"/dham/{hyd}/devotee/{lak}")
    h = pg.locator("[data-testid=event-stall-history]").inner_text()
    check("Gita Jayanti Mela" in h and "Gate 1 stall" in h and "Food court stall" in h, "devotee page shows her event stalls")
    check(not errs, f"Sector Sevak desktop: no script errors {errs}")
    ctx.close()

    print("7. Devotee (in-charge) sees their stall and team; another devotee can't open it")
    ctx, pg, errs = login(b, DEVOTEE, PH)
    go(pg, "/events")
    check(pg.get_by_text("You are the in-charge").count() == 1, "Govinda sees he is in-charge")
    pg.click("a:has-text('See all stalls')")
    pg.wait_for_load_state("networkidle")
    check(pg.get_by_text("Lakshmi Reddy").count() > 0, "team shows Lakshmi")
    check(pg.locator("[data-testid^=member-]").count() == 0 and pg.locator("[data-testid=add-stall]").count() == 0, "devotee view has no change buttons")
    pg.screenshot(path=f"{SHOTS}/05-devotee-phone.png", full_page=True)
    check(not errs, f"devotee: no script errors {errs}")
    ctx.close()
    ctx, pg, errs = login(b, ("9000000014", "devotee123"), PH)
    r = pg.goto(BASE + f"/events/{eid}")
    check(r.status == 404, "Sita (never on a stall) can't open the event")
    ctx.close()

    print("8. Finish the event, then switch OFF")
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, f"/events/{eid}")
    pg.locator("[data-testid=finish-event]").click()
    pg.locator("button:visible:has-text('Yes, finish event')").click()
    toast(pg, "Event finished.")
    check(sql(f"select count(*) from event_stall_member where event_id={eid} and removed_at is null") == "0", "everyone taken off")
    ctx.close()
    ctx, pg, errs = login(b, ADMIN, D)
    go(pg, "/dham-settings")
    pg.locator(f"[data-testid=event_stalls_enabled-{hyd}] button:has-text('Turn OFF')").click()
    toast(pg, "Event Stalls: OFF")
    ctx.close()
    ctx, pg, errs = login(b, SECTOR, D)
    go(pg, "/dashboard")
    check(not menu_has(pg, "Event Stalls"), "OFF again: menu item gone")
    go(pg, f"/events/{eid}")
    check(pg.get_by_text("Event Stalls is turned off").count() > 0, "OFF again: event page says it is off, data kept")
    go(pg, f"/dham/{hyd}/devotee/{lak}")
    check(pg.locator("[data-testid=event-stall-history]").count() == 0, "OFF again: devotee page card hidden")
    ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print("\nFAILED:\n - " + "\n - ".join(fails) if fails else "\nALL PASSED")
raise SystemExit(1 if fails else 0)
