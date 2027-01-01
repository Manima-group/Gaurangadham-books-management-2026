"""
Festival greeting: each person sees it once, on any phone; the Chakra Sevak can turn it off and send one notification.
Needs the app on BASE_URL with demo data, and psql + DATABASE_URL. Leaves no greeting behind.
Usage:  DATABASE_URL=... python3 e2e/greeting.py   (CHROME_PATH=... for a specific browser, SHOTS=dir for screenshots)
"""
import os
import subprocess
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000").rstrip("/")
DB = os.environ["DATABASE_URL"]
CHROME = os.environ.get("CHROME_PATH") or None
SHOTS = os.environ.get("SHOTS")
ADMIN, SEVAK, DEVOTEE, CONTACT = ("9000000001", "admin123"), ("9000000002", "manager123"), ("9000000011", "devotee123"), ("9000000031", "contact123")
PHONE, SMALL, DESKTOP = {"width": 390, "height": 844}, {"width": 320, "height": 568}, {"width": 1366, "height": 900}
bad: list[str] = []


def check(ok, msg):
    print("  ✓" if ok else "  ✗", msg, flush=True)
    if not ok:
        bad.append(msg)


def sql(q):
    return subprocess.run(["psql", DB, "-tAc", q], capture_output=True, text=True, check=True).stdout.strip()


def login(b, who, size=PHONE, intro=False, before=None):
    c = b.new_context(viewport=size)
    if before:
        c.add_init_script(before)
    if not intro:
        c.add_init_script("sessionStorage.setItem('gb-intro-seen','1')")
    p = c.new_page()
    p.on("pageerror", lambda e: None if "#418" in str(e) else bad.append(f"script error: {e}"))
    p.goto(BASE + "/login")
    if intro:
        p.evaluate("sessionStorage.removeItem('gb-intro-seen')")
    p.fill('#identifier', who[0])
    p.fill('#password', who[1])
    p.keyboard.press("Enter")
    p.wait_for_url(lambda u: "/login" not in u, timeout=30000)
    return p


def sees(p, ms=8000):
    try:
        p.get_by_test_id("greeting").wait_for(timeout=ms)
        return True
    except Exception:
        return False


def shot(p, name):
    if SHOTS:
        p.wait_for_timeout(2500)
        p.screenshot(path=f"{SHOTS}/{name}.png")


if __name__ == "__main__":
    subprocess.run(["psql", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", os.path.join(os.path.dirname(__file__), "../docs/festival-greetings-migration.sql")], check=True, capture_output=True)
    sql("delete from greeting_seen; update greeting set is_on = true, notified_at = null, from_date = current_date - 1, to_date = current_date + 1")
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path=CHROME)
            print("Devotee")
            p = login(b, DEVOTEE)
            check(sees(p), "sees the greeting on first open")
            box = p.get_by_test_id("greeting-ok").bounding_box()
            check(box and box["y"] + box["height"] <= PHONE["height"], "button is inside the phone screen")
            shot(p, "devotee-phone")
            p.get_by_test_id("greeting-ok").click()
            check(p.get_by_test_id("greeting").count() == 0, "closes with Hare Krishna")
            p.reload()
            check(not sees(p, 3000), "not shown again after reload")
            p2 = login(b, DEVOTEE, DESKTOP)
            check(not sees(p2, 3000), "not shown again on another device")
            check(sql("select count(*) from greeting_seen") == "1", "saved as seen once")

            print("Already logged in")
            sql("delete from greeting_seen; update greeting set is_on = false")
            p = login(b, DEVOTEE)
            check(not sees(p, 2000), "logged in before the greeting starts: nothing yet")
            sql("update greeting set is_on = true")
            p.reload()
            check(sees(p), "already logged in: pops up by itself when the app is opened")
            p.wait_for_load_state("networkidle")  # its "seen" mark is saved before we clear it
            check(sql("select count(*) from greeting_seen") == "1", "marked as seen")
            sql("delete from greeting_seen; update greeting set is_on = false")
            p = login(b, DEVOTEE, before="Date.now = ((n) => () => n() + (window.__ahead || 0))(Date.now)")
            p.wait_for_load_state("networkidle")  # the page must be listening before the app "goes to the background"
            p.wait_for_timeout(1500)
            sql("update greeting set is_on = true")
            p.evaluate("window.__ahead = 120000; document.dispatchEvent(new Event('visibilitychange'))")
            check(sees(p), "app left open: pops up when it comes back to the front")
            p.get_by_test_id("greeting-ok").click()
            p.evaluate("window.__ahead = 240000; document.dispatchEvent(new Event('visibilitychange'))")
            check(not sees(p, 2500), "and not a second time")

            print("Other roles")
            p = login(b, SEVAK, DESKTOP)
            check(sees(p), "Sector Sevak sees it on a computer")
            shot(p, "sevak-desktop")
            p.keyboard.press("Escape")
            check(p.get_by_test_id("greeting").count() == 0, "Esc closes it")
            p = login(b, CONTACT, SMALL)
            check(sees(p), "Contact Collection Sevak sees it on a small phone")
            box = p.get_by_test_id("greeting-ok").bounding_box()
            check(box and box["y"] + box["height"] <= SMALL["height"], "button is inside a small phone screen")
            shot(p, "small-phone")

            print("Chakra Sevak")
            sql("update greeting set is_on = false")
            p = login(b, ADMIN, DESKTOP)
            check(not sees(p, 3000), "nothing is shown while it is OFF")
            p.goto(BASE + "/greetings")
            row = p.get_by_test_id("greeting-row")
            check(p.get_by_test_id("greeting-seen").inner_text() == "3", "page counts the 3 people who saw it")
            row.get_by_role("button", name="Turn ON").click()
            row.get_by_role("button", name="Turn OFF").wait_for()
            check(sql("select is_on from greeting") == "t", "switch turns it on")
            if p.get_by_test_id("greeting").count() or sees(p, 3000):
                p.get_by_test_id("greeting-close").click()
            p.get_by_role("button", name="Preview").click()
            check(sees(p), "preview opens")
            p.get_by_test_id("greeting-close").click()
            shot(p, "admin-desktop")
            before = int(sql("select count(*) from notification"))
            people = int(sql("select count(*) from \"user\" where is_active and approval_status = 'approved'"))
            p.get_by_role("button", name="Send phone notification").click()
            check(int(sql("select count(*) from notification")) == before, "asks before sending")
            p.get_by_role("button", name="Yes, send").click()
            p.get_by_text("Notification sent").wait_for()
            check(int(sql("select count(*) from notification")) == before + people, "everyone gets one notification")
            check(p.get_by_role("button", name="Send phone notification").count() == 0, "can't be sent twice")

            print("Intro and dates")
            sql("delete from greeting_seen")
            p = login(b, DEVOTEE, PHONE, intro=True)
            if p.locator("#intro-splash").count():
                check(p.get_by_test_id("greeting").count() == 0, "waits for the intro")
            check(sees(p, 20000), "opens after the intro")
            sql("delete from greeting_seen; update greeting set from_date = current_date - 9, to_date = current_date - 2")
            p = login(b, DEVOTEE)
            check(not sees(p, 3000), "nothing after the last day")

            print("Database step not run yet")
            sql("drop table if exists greeting_auto_push; drop table greeting_seen; drop table greeting")
            p = login(b, ADMIN, DESKTOP)
            check(p.locator("main h1, main h2").count() > 0, "app opens as before")
            p.goto(BASE + "/greetings")
            check(p.get_by_text("not switched on in the database yet").count() == 1, "the page asks for the SQL")
            b.close()
    finally:
        subprocess.run(["psql", DB, "-q", "-f", os.path.join(os.path.dirname(__file__), "../docs/festival-greetings-migration.sql"), "-f", os.path.join(os.path.dirname(__file__), "../docs/festival-greetings-2-migration.sql")], capture_output=True)
        sql("delete from greeting")
    print("\n✗ " + "\n✗ ".join(bad) if bad else "\nAll good")
    sys.exit(1 if bad else 0)
