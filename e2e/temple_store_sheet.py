"""Import the Temple Store's own Excel sheet (the format they already send for each Dham).

Title row "GEETA MARTHON 17.12.26 / MOULALI FINAL DR.REKHA MTJI", then SL.NO. | DESCRIPTION | CARTOONS | TOTAL BOOKS | REMARKS,
short names like "BG ( E)", "POCKET BG (TEL)", "SMALL BOOKS @40/-", and a TOTAL row. The preview fills the date from the title,
asks for the Dham when the title names none the app knows, shows every line's matched book + code, lets the Sevak change a
book, checks the sheet's TOTAL, and prices come from the app's list (₹50 small books, not the sheet's @40). Runs with Temple sale OFF.
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/temple_store_sheet.py
"""
import os, subprocess, sys
import openpyxl
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/temple-sheet-shots")
CHROME = os.environ.get("CHROME_PATH")
STORE = ("9000000021", "devotee123")
D, PH = {"width": 1440, "height": 900}, {"width": 390, "height": 844}
fails: list[str] = []

# The real sheet (photo sent 2026-12-22), typed in as it is.
LINES = [("BG ( E)", 2, 40), ("RAMAYAN (T)", 4, 80), ("RAMAYAN €", 3, 55), ("KRISHNA (T)", 4, 96), ("KRISHNA ( E)", 4, 80),
         ("MAHABHARAT (TEL)", 1, 20), ("MAHABHARAT (ENG)", 1, 20), ("BAASIC OF BHGAVAT GEETA ( ENG)", 1, 60),
         ("BAASIC OF BHGAVAT GEETA ( TEL)", 1, 60), ("POCKET BG (TEL)", 1, 40), ("SMALL BOOKS @40/-", 0, 100)]
EXPECT = {"BG ( E)": "BG-EN", "RAMAYAN (T)": "R-TE", "RAMAYAN €": "R-EN", "KRISHNA (T)": "K-TE", "KRISHNA ( E)": "K-EN",
          "MAHABHARAT (TEL)": "M-T", "MAHABHARAT (ENG)": "M-E", "BAASIC OF BHGAVAT GEETA ( ENG)": "BSCBG-EN",
          "BAASIC OF BHGAVAT GEETA ( TEL)": "BSCBG-TE", "POCKET BG (TEL)": "BGP-TE", "SMALL BOOKS @40/-": "SMALL"}
BOOKS = [("BSCBG-EN", "Basic Bhagavad Gita", "English", 21000), ("BSCBG-TE", "Basic Bhagavad Gita / బేసిక్ భగవద్గీత", "Telugu", 21000),
         ("BGP-EN", "Bhagavad Gita Pocket", "English", 23000), ("BGP-TE", "Bhagavad Gita Pocket / భగవద్గీత పాకెట్", "Telugu", 20000),
         ("K-EN", "Krishna", "English", 30000), ("K-TE", "Krishna / కృష్ణ", "Telugu", 30000), ("M-E", "Mahabharata", "English", 65000),
         ("M-T", "Mahabharata / మహాభారతం", "Telugu", 55000), ("R-EN", "Ramayana", "English", 30000), ("R-TE", "Ramayana / రామాయణం", "Telugu", 30000),
         ("SMALL", "SMALL BOOK", "Eng/Tel/Hin", 5000)]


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


def sheet(path, total=651):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws.append([])
    ws.append(["", "GEETA MARTHON  17.12.26 / MOULALI  FINAL DR.REKHA MTJI"])
    ws.merge_cells("B2:F2")
    ws.append(["", "SL.NO.", "DESCRIPTION", "CARTOONS", "TOTAL BOOKS", "REMARKS"])
    ws.append([])
    for i, (d, c, q) in enumerate(LINES, 1):
        ws.append(["", i, d, c, q, None])
    ws.append([])
    ws.append(["", None, "TOTAL", None, total, None])
    wb.save(path)


def upload(pg, path):
    go(pg, "/temple/import")
    pg.set_input_files("[data-testid=sends-file]", path)
    pg.click("[data-testid=sends-check]")
    pg.wait_for_selector("[data-testid=sends-preview]")
    pg.wait_for_timeout(500)


def settle(pg):
    pg.wait_for_timeout(400)
    pg.wait_for_function("() => !document.querySelector('[data-testid=sends-check]')?.disabled")
    pg.wait_for_timeout(300)


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    for sku, title, lang, price in BOOKS:
        sql(f"insert into book (sku, title, language, price_paise) values ('{sku}', '{title}', '{lang}', {price}) on conflict (sku) do nothing")
    sql("update \"user\" set onboarded = true where phone like '%90000000%'")
    sql("update \"user\" set role = 'temple_store', dham_id = null where phone like '%9000000021'")
    assert sql("select temple_sales_enabled from organization limit 1") == "f"
    hyd = sql("select id from dham where name like 'Hyderabad%'")
    f = "/tmp/moulali.xlsx"
    sheet(f)

    print("1. Upload the Temple Store's own sheet: date from the title, Dham asked, every book matched (phone)")
    ctx, pg, errs = login(b, STORE, PH)
    go(pg, "/temple/import")
    check(pg.locator("[data-testid=store-sheet-help]").count() == 1, "page says the Temple Store's own sheet can be uploaded")
    upload(pg, f)
    sec = pg.locator("[data-testid='sheet-Sheet1']")
    check(sec.count() == 1, "the sheet is shown as one send")
    check(pg.locator("[data-testid=sheet-date]").input_value() == "2026-12-17", "date 17.12.26 read from the title")
    check(pg.locator("[data-testid=sheet-dham]").input_value() == "", "MOULALI is not a Dham in the app: asks to choose")
    check("GEETA MARTHON / MOULALI FINAL DR.REKHA MTJI" in sec.inner_text(), "title kept as the occasion")
    for d, sku in EXPECT.items():
        row = sec.locator("tr", has_text=d).first
        check(sku in row.inner_text(), f"“{d}” → {sku}")
    check(pg.locator("[data-testid=sheet-copies]").inner_text().replace(",", "") == "651", "651 books, same as the sheet")
    check(pg.locator("[data-testid=sheet-total-ok]").count() == 1, "TOTAL row checked: same")
    small = sec.locator("tr", has_text="SMALL BOOKS").first
    check("₹50" in small.inner_text() and "sheet price" not in small.inner_text(), "small books at the app's ₹50 (not the sheet's @40)")
    check(pg.locator("[data-testid=sends-confirm]").count() == 0, "can't import before the Dham is chosen")
    pg.screenshot(path=f"{SHOTS}/01-preview-phone.png", full_page=True)

    print("2. Choose the Dham; change one book by hand; confirm")
    pg.select_option("[data-testid=sheet-dham]", hyd)
    settle(pg)
    check(pg.locator("[data-testid=sheet-dham]").input_value() == hyd, "Hyderabad Dham chosen")
    pocket = sec.locator("tr", has_text="POCKET BG").first
    bgp_en = sql("select id from book where sku='BGP-EN'")
    pocket.locator("[data-testid=line-book]").select_option(bgp_en)
    settle(pg)
    check("BGP-EN" in sec.locator("tr", has_text="POCKET BG").first.inner_text(), "picked book replaces the guess")
    check("651" in pg.locator("[data-testid=sends-count]").inner_text().replace(",", ""), "summary: 1 send, 651 books")
    pg.screenshot(path=f"{SHOTS}/02-ready-phone.png", full_page=True)
    pg.click("[data-testid=sends-confirm]")
    pg.wait_for_selector("[data-testid=sends-done]")
    sid = sql(f"select id from temple_send where dham_id={hyd} and send_date='2026-12-17' order by id desc limit 1")
    check(bool(sid), "send saved for Hyderabad on 17-12-2026")
    check(sql(f"select sum(qty_sent) from temple_send_line where send_id={sid or 0}") == "651", "651 books in the send")
    check(sql(f"select l.price_paise from temple_send_line l join book b on b.id=l.book_id where l.send_id={sid or 0} and b.sku='SMALL'") == "5000", "small books at the app's ₹50")
    check(sql(f"select l.qty_sent from temple_send_line l join book b on b.id=l.book_id where l.send_id={sid or 0} and b.sku='BGP-EN'") == "40", "the hand-picked book was saved")
    check(sql(f"select place from temple_send where id={sid or 0}") == "GEETA MARTHON / MOULALI FINAL DR.REKHA MTJI", "occasion saved")
    check(sql(f"select status from temple_send where id={sid or 0}") == "on_the_way", "waits for the Sector Sevak to accept")

    print("3. A sheet whose TOTAL doesn't add up is flagged; a Dham named in the title is found (desktop)")
    ctx.close()
    ctx, pg, errs2 = login(b, STORE, D)
    sql("update dham set name = 'Moulali Dham' where name like 'Warangal%'")
    sheet(f, total=650)
    upload(pg, f)
    check(pg.locator("[data-testid=sheet-total-diff]").count() == 1, "TOTAL 650 vs 651 rows: warning shown")
    wgl = sql("select id from dham where name = 'Moulali Dham'")
    check(pg.locator("[data-testid=sheet-dham]").input_value() == wgl, "MOULALI in the title → Moulali Dham")
    pg.screenshot(path=f"{SHOTS}/03-desktop.png", full_page=True)
    sql("update dham set name = 'Warangal Dham' where name = 'Moulali Dham'")
    check(not errs and not errs2, f"no page errors {errs + errs2}")
    ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print(f"\n{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
