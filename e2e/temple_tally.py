"""Temple Store → Dhams, step 3: earlier Sector Sevak entries are matched, past sends imported from Excel, tally.

A Sector Sevak typed in Temple Store books themselves earlier. The Temple Store Sevak imports the past send from Excel.
When the Dham accepts it, the earlier copies are matched (not added twice) and only the difference is added, dated on
the Temple Store Sevak's date. The tally page shows it matched; importing the same file again adds nothing.
  BASE_URL=http://localhost:3000 DATABASE_URL=postgres://... python3 e2e/temple_tally.py
"""
import datetime, os, subprocess, sys
import openpyxl
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
DB = os.environ.get("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/gaurangadham")
SHOTS = os.environ.get("SHOTS", "/tmp/temple-tally-shots")
CHROME = os.environ.get("CHROME_PATH")
SECTOR, STORE, ADMIN = ("9000000002", "manager123"), ("9000000021", "devotee123"), ("9000000001", "admin123")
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


def xlsx(path, rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sends"
    ws.append(["Date *", "Dham *", "Book Code", "Book Name", "Language", "Copies *", "Place / occasion", "Note"])
    for r in rows:
        ws.append(r)
    wb.save(path)


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    hyd = int(sql("select id from dham where name like 'Hyderabad%' limit 1"))
    hyd_name = sql(f"select name from dham where id={hyd}")
    bk = int(sql("select id from book where sku='BBD-TE'"))
    sql("update \"user\" set onboarded = true where phone like '%90000000%'")
    # Temple sale stays OFF: Temple Store → Dhams must work without it.
    assert sql("select temple_sales_enabled from organization limit 1") == "f"
    sql("update \"user\" set role = 'temple_store', dham_id = null where phone like '%9000000021'")
    today = datetime.date.fromisoformat(sql("select (now() at time zone 'Asia/Kolkata')::date"))
    typed_on = str(today - datetime.timedelta(days=10))
    sent_on = today - datetime.timedelta(days=12)
    dham = lambda: int(sql(f"select coalesce(sum(case when to_holder='dham:{hyd}' then qty else -qty end),0) from stock_movement where (to_holder='dham:{hyd}' or from_holder='dham:{hyd}') and book_id={bk}"))
    free0 = int(sql(f"""select coalesce(sum(l.qty_received - coalesce((select sum(qty) from temple_send_match x where x.lot_id=l.id),0)),0) from stock_lot l
        where l.source='temple_store' and l.received_into='dham:{hyd}' and l.book_id={bk} and (l.temple_send_id is null or exists (select 1 from temple_send_match x where x.lot_id=l.id))"""))

    print("1. Sector Sevak types in 8 Temple Store Beyond Birth and Death (Telugu) themselves, 10 days ago (phone)")
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, "/stock/receive")
    pg.select_option("#bookId", str(bk))
    pg.fill("#qty", "8")
    pg.locator("[data-testid=source-temple_store]").click()
    pg.fill("#date", typed_on)
    pg.locator("button:has-text('Review')").click()
    pg.locator("button:has-text('Confirm Receipt')").click()
    pg.wait_for_timeout(2000)
    lot = sql(f"select id||':'||qty_received||':'||coalesce(temple_send_id::text,'-') from stock_lot where source='temple_store' and book_id={bk} order by id desc limit 1")
    check(lot.endswith(":8:-"), f"earlier entry is a Temple Store lot with no Temple Store send ({lot})")
    lot_id = lot.split(":")[0]
    stock1 = dham()
    go(pg, "/temple/tally")
    row = pg.locator(f"[data-testid=tally-m-{hyd}-{bk}]")
    check(row.count() == 1 and str(free0 + 8) in row.inner_text(), f"tally shows {free0 + 8} not matched for the book")
    check("Needs a check" in pg.inner_text("main"), "Dham needs a check")
    pg.screenshot(path=f"{SHOTS}/01-tally-unmatched-phone.png", full_page=True)
    check(not errs, f"no page errors ({errs})")
    ctx.close()

    print("2. Temple Store Sevak imports past sends from Excel (desktop)")
    ctx, pg, errs = login(b, STORE, D)
    go(pg, "/dashboard")
    pg.locator("[data-testid=store-import]").click()
    pg.wait_for_load_state("networkidle")
    with pg.expect_download() as dl:
        pg.locator("[data-testid=sends-sample]").click()
    sample = f"{SHOTS}/sample.xlsx"
    dl.value.save_as(sample)
    wb = openpyxl.load_workbook(sample)
    check({"Sends", "Books", "Dhams"} <= set(wb.sheetnames), f"sample has Sends, Books and Dhams sheets ({wb.sheetnames})")
    bad = f"{SHOTS}/bad.xlsx"
    xlsx(bad, [[sent_on.strftime("%d-%m-%Y"), hyd_name, "BBD-TE", None, None, 10, "Marathon", None], ["31-02-2026", "Nowhere Dham", "NOPE", None, None, "x", None, None]])
    pg.set_input_files("[data-testid=sends-file]", bad)
    pg.locator("[data-testid=sends-check]").click()
    pg.wait_for_selector("[data-testid=sends-preview]")
    check(pg.locator("[data-testid=sends-bad]").count() == 1, "bad row is flagged")
    txt = pg.inner_text("[data-testid=sends-preview]")
    check("No Dham named" in txt and "No book with code" in txt and "Date not understood" in txt, "problems are explained")
    check(pg.locator("[data-testid=sends-confirm]").count() == 0, "cannot confirm with problems")
    good = f"{SHOTS}/good.xlsx"
    xlsx(good, [[sent_on.strftime("%d-%m-%Y"), hyd_name, "BBD-TE", None, None, 10, "Marathon", "old register"]])
    pg.set_input_files("[data-testid=sends-file]", good)
    pg.locator("[data-testid=sends-check]").click()
    pg.wait_for_timeout(1500)
    check("1 send · 10 books" in pg.inner_text("[data-testid=sends-count]"), "preview: 1 send of 10 books")
    pg.screenshot(path=f"{SHOTS}/02-import-preview-desktop.png", full_page=True)
    pg.locator("[data-testid=sends-confirm]").click()
    pg.wait_for_selector("[data-testid=sends-done]")
    sid = sql(f"select id from temple_send where dham_id={hyd} and status='on_the_way' and client_key like 'xl:%' order by id desc limit 1")
    check(sid != "", "send created, waiting for the Dham")
    check(sql(f"select send_date from temple_send where id={sid}") == str(sent_on), "send dated on the Excel date")
    check(dham() == stock1, "Dham stock unchanged until accepted")
    # Same file again: nothing twice.
    pg.set_input_files("[data-testid=sends-file]", good)
    pg.locator("[data-testid=sends-check]").click()
    pg.wait_for_timeout(1500)
    check("already imported" in pg.inner_text("[data-testid=sends-preview]"), "re-import is recognised")
    check(pg.locator("[data-testid=sends-confirm]").is_disabled(), "nothing new to import")
    check(not errs, f"no page errors ({errs})")
    ctx.close()

    print("3. Sector Sevak accepts: 8 earlier copies matched, 2 added (phone)")
    ctx, pg, errs = login(b, SECTOR, PH)
    go(pg, "/temple/from-store")
    hint = pg.locator(f"[data-testid=earlier-{sid}-{bk}]")
    exp_m = min(free0 + 8, 10)
    check(hint.count() == 1 and f"{exp_m} already in your Dham" in hint.inner_text(), f"accept form says {exp_m} already in the Dham")
    pg.screenshot(path=f"{SHOTS}/03-accept-earlier-phone.png", full_page=True)
    pg.locator(f"[data-testid=waiting-{sid}] button:has-text('Accept into our Dham')").click()
    pg.wait_for_timeout(2500)
    check(sql(f"select qty_received||':'||qty_matched from temple_send_line where send_id={sid}") == f"10:{exp_m}", f"line accepted 10, matched {exp_m}")
    check(dham() == stock1 + (10 - exp_m), f"only {10 - exp_m} copies added to the Dham ({dham() - stock1})")
    check(sql(f"select temple_send_id from stock_lot where id={lot_id}") != "", "earlier lot now linked to the Temple Store (its sales count to the Temple Store)")
    if 10 - exp_m:
        check(sql(f"select movement_date from stock_movement where reference='TSD-{int(sid):05d}' and kind='received'") == str(sent_on), "added copies dated on the Temple Store Sevak's date")
    go(pg, "/temple/tally")
    row = pg.locator(f"[data-testid=tally-m-{hyd}-{bk}]").inner_text()
    check("Tallied" in row if free0 + 8 <= 10 else "Needs a check" in row, f"book row state after accepting ({row!r})")
    pg.screenshot(path=f"{SHOTS}/04-tally-matched-phone.png", full_page=True)
    check(not errs, f"no page errors ({errs})")
    ctx.close()

    print("4. Chakra Sevak and Temple Store Sevak see every Dham; tiles filter (desktop)")
    for who in (ADMIN, STORE):
        ctx, pg, errs = login(b, who, D)
        go(pg, "/temple/tally")
        check(pg.locator("[data-testid=tally-tiles]").count() == 1, f"{who[0]}: tally tiles shown")
        pg.locator("[data-testid=tally-tiles]").get_by_text("Dhams tallied").click()
        pg.wait_for_url(lambda u: "show=ok" in u)
        pg.wait_for_load_state("networkidle")
        check("show=ok" in pg.url, f"{who[0]}: Tallied tile filters the list")
        pg.screenshot(path=f"{SHOTS}/05-tally-{who[0][-2:]}-desktop.png", full_page=True)
        check(not errs, f"{who[0]}: no page errors ({errs})")
        ctx.close()
    b.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        run(p)
    print("\nFAILED:\n - " + "\n - ".join(fails) if fails else "\nall passed")
    sys.exit(1 if fails else 0)
