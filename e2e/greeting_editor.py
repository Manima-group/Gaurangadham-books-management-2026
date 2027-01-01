"""
Festival greetings, Chakra Sevak's side: add from a ready festival, upload a picture, edit, use again, delete,
and the notification that goes by itself. Needs CRON_SECRET set the same for the app and this test.
Usage:  DATABASE_URL=... CRON_SECRET=... python3 e2e/greeting_editor.py
"""
import os
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

from greeting import ADMIN, BASE, CHROME, DB, DESKTOP, DEVOTEE, PHONE, SMALL, bad, check, login, sees, shot, sql

SECRET = os.environ["CRON_SECRET"]
DOCS = os.path.join(os.path.dirname(__file__), "../docs/")


def migrate(name):
    subprocess.run(["psql", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", DOCS + name], check=True, capture_output=True)


def save(p):
    p.get_by_role("button", name="Save greeting").click()


migrate("festival-greetings-migration.sql")
migrate("festival-greetings-2-migration.sql")
migrate("festival-greetings-2-migration.sql")
sql("delete from greeting; delete from greeting_photo")
today, later = sql("select current_date"), sql("select current_date + 5")
tmp = tempfile.mkdtemp()
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=CHROME)
        maker = b.new_page(viewport={"width": 2000, "height": 3000})
        maker.set_content("<body style='margin:0;height:100vh;background:linear-gradient(#f80,#08f)'>")
        maker.screenshot(path=f"{tmp}/big.png")
        open(f"{tmp}/fake.png", "w").write("not a picture")

        print("Add from a ready festival")
        p = login(b, ADMIN)
        p.goto(BASE + "/greetings")
        p.get_by_role("link", name="Janmashtami").click()
        p.get_by_test_id("greeting-form").wait_for()
        check("జన్మాష్టమి" in p.input_value("#titleTe") and "जन्माष्टमी" in p.input_value("#titleHi"), "Telugu and Hindi are filled in")
        save(p)
        p.get_by_text("Please pick a date.").first.wait_for()
        check(sql("select count(*) from greeting") == "0", "asks for the dates before saving")
        check(p.input_value("#title") == "Happy Janmashtami", "words stay after the mistake")
        p.fill("#fromDate", later)
        check(p.input_value("#toDate") == later, "Until follows From")
        p.fill("#toDate", today)
        save(p)
        p.get_by_text("can't be before").wait_for()
        check(True, "Until before From is refused")
        p.fill("#fromDate", today)
        p.fill("#toDate", later)
        p.fill("#title", "Jai Sri Krishna")
        check(p.evaluate("document.documentElement.scrollWidth <= innerWidth"), "editor fits the phone width")
        p.evaluate("scrollTo(0,0)")
        shot(p, "editor-phone")
        p.get_by_role("button", name="Preview").click()
        check(sees(p) and "Jai Sri Krishna" in p.get_by_test_id("greeting").inner_text(), "preview shows words not saved yet")
        p.get_by_test_id("greeting-close").click()
        save(p)
        p.wait_for_url(lambda u: u.endswith("/greetings"))
        p.get_by_text("Janmashtami greeting saved").first.wait_for()
        check(sql("select title || is_on from greeting") == "Jai Sri Krishnatrue", "saved and ON")
        d = login(b, DEVOTEE)
        check(sees(d) and "Jai Sri Krishna" in d.get_by_test_id("greeting").inner_text(), "devotee gets it on opening the app")

        print("Upload my own")
        p = login(b, ADMIN, DESKTOP)
        if sees(p, 5000):
            p.get_by_test_id("greeting-close").click()
        p.goto(BASE + "/greetings")
        p.get_by_role("link", name="Edit").click()
        p.get_by_test_id("greeting-form").wait_for()
        p.wait_for_load_state("networkidle")
        up = p.locator("input[type=file]")
        up.set_input_files(f"{tmp}/fake.png")
        p.get_by_text("That file is not a picture.").wait_for()
        check(True, "a file that is no picture is refused")
        up.set_input_files(f"{tmp}/big.png")
        p.get_by_text("Change my picture").wait_for()
        shot(p, "editor-desktop")
        p.get_by_text("Send the phone notification by itself").click()
        save(p)
        p.wait_for_url(lambda u: u.endswith("/greetings"))
        src = sql("select photo from greeting")
        check(src.startswith("/api/greetings/photo/") and sql("select count(*) from greeting") == "1", "picture saved on the same greeting")
        check(int(sql("select length(data) from greeting_photo")) < 900000, "big photo was made small")
        r = p.request.get(BASE + src)
        check(r.status == 200 and r.headers["content-type"] == "image/jpeg", "picture opens for people signed in")
        anon = b.new_context()
        check(anon.request.get(BASE + src).status == 401, "and not for others")
        sql(f"delete from greeting_seen where user_id in (select id from \"user\" where phone like '%{DEVOTEE[0]}')")
        d = login(b, DEVOTEE)
        check(sees(d), "devotee sees the greeting with the uploaded picture")
        shot(d, "uploaded-phone")

        print("Notification by itself")
        cron = BASE + "/api/cron/greetings"
        check(anon.request.get(cron).status == 401, "morning job is locked")
        key = {"Authorization": f"Bearer {SECRET}"}
        sql("update greeting set from_date = current_date + 1")
        n0 = int(sql("select count(*) from notification"))
        check(anon.request.get(cron, headers=key).json()["sent"] == [], "nothing before the first day")
        sql("update greeting set from_date = current_date")
        people = int(sql("select count(*) from \"user\" where is_active and approval_status = 'approved'"))
        check(anon.request.get(cron, headers=key).json()["sent"][0]["people"] == people, "sent to everyone on the first day")
        check(anon.request.get(cron, headers=key).json()["sent"] == [], "never twice")
        check(int(sql("select count(*) from notification")) == n0 + people, "one notification each")

        print("Use again and delete")
        p.goto(BASE + "/greetings")
        shot(p, "list-desktop")
        p.get_by_role("link", name="Use again").click()
        p.get_by_test_id("greeting-form").wait_for()
        check(p.input_value("#title") == "Jai Sri Krishna" and p.input_value("#fromDate") == "", "copies everything except the dates")
        p.fill("#fromDate", later)
        save(p)
        p.wait_for_url(lambda u: u.endswith("/greetings"))
        check(sql("select count(*) || '-' || count(distinct photo) || '-' || count(notified_at) from greeting") == "2-1-1", "new greeting with the same picture, its notification not sent")
        for left in (1, 0):
            p.goto(BASE + "/greetings")
            p.get_by_role("button", name="Delete").first.click()
            p.get_by_role("button", name="Yes, delete").click()
            p.get_by_text("greeting deleted.").first.wait_for()
            check(sql("select count(*) from greeting") == str(left), f"deleted, {left} left")
            check(sql("select count(*) from greeting_photo") == str(left), "picture kept while used" if left else "picture removed with the last one")

        print("Who may use it")
        d.goto(BASE + "/greetings/new")
        check(d.get_by_test_id("greeting-form").count() == 0, "a devotee can't open the editor")

        print("Second database step not run yet")
        sql("drop table greeting_auto_push; drop table greeting_photo")
        s = login(b, ADMIN, SMALL)
        s.goto(BASE + "/greetings/new?ready=kartik")
        s.wait_for_load_state("networkidle")
        s.fill("#fromDate", later)
        s.locator("input[type=file]").set_input_files(f"{tmp}/big.png")
        s.get_by_text("Change my picture").wait_for()
        save(s)
        s.get_by_text("one small database step").first.wait_for()
        check(sql("select count(*) from greeting") == "0", "upload asks for the SQL")
        s.get_by_role("button", name="Flower altar").click()
        save(s)
        s.wait_for_url(lambda u: u.endswith("/greetings"))
        check(sql("select photo from greeting") == "/greetings/flower-altar.webp", "ready pictures work without it")
        check(s.evaluate("document.documentElement.scrollWidth <= innerWidth"), "list fits a small phone")
        b.close()
finally:
    migrate("festival-greetings-2-migration.sql")
    sql("delete from greeting")
print("\n✗ " + "\n✗ ".join(bad) if bad else "\nAll good")
sys.exit(1 if bad else 0)
