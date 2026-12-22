"""
Books by Date (/stock/by-date): page, Excel and PDF show the same numbers as the rest of the app.
Needs the app on BASE_URL with fresh demo data, and DATABASE_URL (psql) for the difficult cases it adds:
an undone entry, a return, damage, a lost book, a transfer to another devotee, a stall sale, two devotees with
the same name, a Telugu book title, paise, and enough devotees for several PDF pages.

Usage:  DATABASE_URL=... CHROME_PATH=... python3 e2e/books_by_date.py [folder to keep the files and screenshots]
Extra packages: playwright, openpyxl. With LibreOffice (soffice) and pdftotext installed it also recalculates the Excel file and reads the PDF.
"""
import os, re, shutil, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright
import openpyxl

BASE = os.environ.get("BASE_URL", "http://localhost:3000").rstrip("/")
CHROME = os.environ.get("CHROME_PATH") or None
OUT = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
os.makedirs(OUT, exist_ok=True)
bad, checks = [], 0


def ok(c, msg):
    global checks
    checks += 1
    if not c:
        bad.append(msg)
        print("  ✗", msg, flush=True)


def psql(q):
    r = subprocess.run(["psql", os.environ["DATABASE_URL"], "-v", "ON_ERROR_STOP=1", "-Atc", q], capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr)
    return [x.split("|") for x in r.stdout.strip().split("\n") if x]


num = lambda t: float(re.sub(r"[^\d.]", "", t or "") or 0)

ID = {p: psql(f"select id from \"user\" where phone='{p}'")[0][0] for p in ("9000000011", "9000000012", "9000000013", "9000000021", "9000000002")}
GOV, LAK, HARI, OTHER, SEVAK = (ID[k] for k in ("9000000011", "9000000012", "9000000013", "9000000021", "9000000002"))

if not psql("select 1 from \"user\" where id='bd-0'"):
    psql("update book set title='Bhagavad Gita As It Is / భగవద్గీత యథాతథం' where id=2")
    for i in range(12):
        name = "Govinda Sharma" if i == 0 else f"Extra Devotee {i}"
        psql(f"insert into \"user\"(id,name,email,phone,role,dham_id,approval_status,can_distribute_books) values('bd-{i}','{name}','bd{i}@x.test','80000000{i:02d}','devotee',1,'approved',true)")
        psql(f"insert into stock_movement(kind,book_id,qty,from_holder,to_holder,dham_id,devotee_id,movement_date,created_by) values('assign_devotee',{i % 3 + 1},{i + 3},'dham:1','devotee:bd-{i}',1,'bd-{i}','2026-12-{i % 9 + 3:02d}','{SEVAK}')")
    mv = lambda kind, book, qty, frm, to, dev, extra="": psql(
        f"insert into stock_movement(kind,book_id,qty,from_holder,to_holder,dham_id,devotee_id,movement_date,created_by) values('{kind}',{book},{qty},'{frm}','{to}',1,{dev},'2026-12-15','{SEVAK}') returning id")[0][0]
    a = mv("assign_devotee", 3, 77, "dham:1", f"devotee:{GOV}", f"'{GOV}'")
    c = mv("correction", 3, 77, f"devotee:{GOV}", "dham:1", f"'{GOV}'")
    psql(f"update stock_movement set reversed_by={c} where id={a}")
    mv("returned", 1, 2, f"devotee:{GOV}", "dham:1", f"'{GOV}'")
    mv("damaged", 1, 1, f"devotee:{GOV}", "damaged", f"'{GOV}'")
    m = mv("lost", 2, 1, f"devotee:{GOV}", "lost", f"'{GOV}'")
    psql(f"insert into lost_charge(devotee_id,dham_id,book_id,qty,amount_paise,movement_id,created_by) values('{GOV}',1,2,1,25050,{m},'{SEVAK}')")
    mv("transfer_out", 1, 3, f"devotee:{GOV}", "transit:9999", f"'{GOV}'")
    mv("transfer_in", 1, 3, "transit:9999", f"devotee:{LAK}", f"'{LAK}'")
    mv("sold", 1, 1, f"devotee:{LAK}", "sold", f"'{LAK}'")  # a stall sale: no daily report
    psql(f"insert into money_submission(devotee_id,dham_id,amount_paise,method,submission_date,status) values('bd-1',1,5050,'cash','2026-12-15','submitted'),('bd-1',1,99900,'cash','2026-12-15','disputed')")


def login(b, phone, pw, vp):
    ctx = b.new_context(viewport=vp, accept_downloads=True, is_mobile=vp["width"] < 500, has_touch=vp["width"] < 500, device_scale_factor=2)
    ctx.add_init_script("try{sessionStorage.setItem('gb-intro-seen','1')}catch(e){}")
    pg = ctx.new_page()
    pg.goto(BASE + "/login")
    pg.fill("#identifier", phone)
    pg.fill("#password", pw)
    pg.click("button:has-text('Log in')")
    pg.wait_for_url(lambda u: "/login" not in u)
    return ctx, pg


def go(pg, path):
    r = pg.goto(BASE + path, wait_until="networkidle")
    ok(r.status == 200 and not pg.locator("text=Something went wrong").count(), f"{path} opens ({r.status})")


def grid(pg):
    """{'cols': [...], 'total': [...], 'acc-left': [...]} as shown on the page."""
    texts = lambda s: [re.sub(r"\s+", " ", x).strip() for x in pg.locator(s).all_inner_texts()]
    end = lambda v: v[1:] + v[:1]  # the page shows Total first, the files show it last
    out = {"cols": texts("[data-testid=by-date-col]"), "total": end([num(x) for x in texts("[data-testid=by-date-total] td")[1:]])}
    for k in ("taken", "sold", "returned", "sent", "lost", "left", "value", "collected", "submitted", "pending"):
        out[k] = end([num(x) for x in texts(f"[data-testid=acc-{k}] td")[1:]])
    return out


def save(pg, fmt, name):
    with pg.expect_download() as d:
        pg.click(f"[data-testid=dl-{fmt}]")
    p = f"{OUT}/{name}.{fmt}"
    d.value.save_as(p)
    return p


def sheet_rows(ws):
    return {str(r[0]): r for r in ws.iter_rows(values_only=True) if r[0] is not None}


def recalc(path):
    d = tempfile.mkdtemp()
    subprocess.run(["soffice", f"-env:UserInstallation=file://{d}/p", "--headless", "--convert-to", "xlsx", "--outdir", d, path], capture_output=True, timeout=100)
    return openpyxl.load_workbook(f"{d}/{os.path.basename(path)}", data_only=True)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    ctx, pg = login(b, "9000000002", "manager123", {"width": 1366, "height": 900})

    # --- the grid against the database ledger and other pages
    go(pg, "/stock/by-date")
    g = grid(pg)
    pg.screenshot(path=f"{OUT}/desktop-all.png", full_page=True)
    ok(len(set(c.lower() for c in g["cols"])) == len(g["cols"]), "every devotee column has a different name")
    ok("Narayana Murthy" not in g["cols"], "no devotee of another Dham")
    ok(sum(g["total"][:-1]) == g["total"][-1], "total row adds up")
    holding = psql("select u.id, coalesce(sum(case when m.to_holder='devotee:'||u.id then qty else -qty end),0) from \"user\" u join stock_movement m on 'devotee:'||u.id in (m.from_holder,m.to_holder) where u.dham_id=1 group by 1")
    waiting = dict(psql("select r.devotee_id, sum(l.sold_qty) from daily_report_line l join daily_report r on r.id=l.report_id where r.status='submitted' and r.dham_id=1 group by 1"))
    ok(g["left"][-1] == sum(int(q) for _, q in holding) - sum(int(x) for x in waiting.values()), f"books left {g['left'][-1]} = what devotees really hold, less sales waiting for approval")
    for k, key in (("sold", "sold"), ("returned", "returned"), ("money", "submitted"), ("value", "value"), ("taken", "taken")):
        go(pg, f"/stock/by-date?show={k}")
        t = grid(pg)
        ok(t["total"][-1] == t[key][-1], f"{k}: grid total {t['total'][-1]} = account {t[key][-1]}")

    # --- one devotee against the devotee's own page and Collected Money
    for uid, nm in ((GOV, "Govinda"), (LAK, "Lakshmi")):
        go(pg, f"/stock/by-date?devotee={uid}")
        one = grid(pg)
        if uid == GOV:
            pg.screenshot(path=f"{OUT}/desktop-one.png", full_page=True)
        go(pg, f"/dham/1/devotee/{uid}")
        ok(pg.locator("[data-testid=by-date-link]").count() == 1, "devotee page links to Books by Date")
        rem = sum(num(x) for x in pg.locator("[data-testid=remaining]").all_inner_texts())
        dam = sum(num(x) for x in pg.locator("[data-testid=damaged]").all_inner_texts())
        ok(one["left"][-1] == rem - dam - int(waiting.get(uid, 0)), f"{nm}: left {one['left'][-1]} = devotee page {rem} - damaged {dam} - waiting {waiting.get(uid, 0)}")
        with pg.expect_download() as d:
            pg.evaluate("() => { const a = document.createElement('a'); a.href = '/api/export/money?format=xlsx'; a.download = ''; document.body.append(a); a.click(); }")
        d.value.save_as(f"{OUT}/money.xlsx")
        rows = [r for r in openpyxl.load_workbook(f"{OUT}/money.xlsx").worksheets[0].iter_rows(values_only=True)]
        head = next(r for r in rows if r[0] == "Devotee")
        cand = [dict(zip(head, r)) for r in rows if str(r[0]).startswith(nm)]
        ok(any(c["Collected"] == one["collected"][-1] and c["Submitted"] == one["submitted"][-1] and c["Yet to submit"] == one["pending"][-1] for c in cand), f"{nm}: money matches Collected Money")

    # --- dates and book filters
    go(pg, "/stock/by-date?preset=custom&from=2026-12-15&to=2026-12-15&show=returned")
    f = grid(pg)
    ok(f["total"][-1] == 2 and f["left"][-1] != 0, "one day: 2 returned, account unchanged by dates")
    ok(pg.locator("[data-testid=by-date] tbody tr").count() == 1, "one day: one row")
    go(pg, "/stock/by-date?book=2&show=taken")
    want = int(psql("select sum(qty) from stock_movement where kind='assign_devotee' and reversed_by is null and book_id=2 and dham_id=1")[0][0])
    ok(grid(pg)["total"][-1] == want, f"one book: {want} taken")
    go(pg, "/stock/by-date?preset=custom&from=2020-01-01&to=2020-01-02")
    ok(pg.locator("text=nothing in these dates").count() == 1, "empty dates: a clear message")
    save(pg, "xlsx", "empty"); save(pg, "pdf", "empty")
    for q in ("?devotee=nope&book=abc&show=constructor&from=bad&preset=zzz", f"?devotee={OTHER}", "?dham=2"):
        go(pg, "/stock/by-date" + q)
        ok(grid(pg)["cols"] == g["cols"], f"{q}: falls back to the Sevak's own Dham, all devotees")

    # --- the filter form
    go(pg, "/stock/by-date")
    pg.select_option("select[name=devotee]", GOV)
    pg.click("button:has-text('Apply')")
    pg.wait_for_url(re.compile("devotee="))
    ok(pg.locator("h1", has_text="Govinda Sharma").count() == 1, "Apply opens the chosen devotee")

    # --- Excel: saved answers = page, and LibreOffice agrees after recalculating
    for q, name in (("", "all"), (f"?devotee={GOV}", "one"), ("?show=money", "money-all"), (f"?show=money&devotee={GOV}", "money-one"), ("?book=2", "book2"), ("?show=value&preset=custom&from=2026-12-10&to=2026-12-16", "value-days")):
        go(pg, "/stock/by-date" + q)
        scr = grid(pg)
        path = save(pg, "xlsx", name)
        wb = openpyxl.load_workbook(path, data_only=True)
        ws = wb.worksheets[0]
        r = sheet_rows(ws)
        n = len(scr["total"])
        ok([float(x or 0) for x in r["Total (dates shown)"][1:n + 1]] == scr["total"], f"{name}.xlsx totals = page")
        ok(float(r["Books left"][n]) == scr["left"][-1], f"{name}.xlsx books left = page")
        ok(abs(float(r["Yet to submit (₹)"][n]) - scr["pending"][-1]) < 0.01, f"{name}.xlsx yet to submit = page")
        if shutil.which("soffice"):
            rc, diff, cells = recalc(path), 0, 0
            for s in wb.sheetnames:
                for line in wb[s].iter_rows():
                    for c in line:
                        if isinstance(c.value, (int, float)):
                            cells += 1
                            diff += abs(c.value - (rc[s][c.coordinate].value or 0)) > 0.001
            ok(diff == 0 and cells > 20, f"{name}.xlsx: {diff} of {cells} cells change when Excel recalculates")
    if shutil.which("soffice"):
        # Use the yellow boxes: choose another value, recalculate, compare with the page.
        def pick(sheet, show, second):
            w = openpyxl.load_workbook(f"{OUT}/all.xlsx")
            w[sheet]["B4"], w[sheet]["B5"] = show, second
            t = f"{tempfile.mkdtemp()}/t.xlsx"
            w.save(t)
            return sheet_rows(recalc(t)[sheet])["Total (dates shown)"]
        for show, k in (("Books sold", "sold"), ("Sale value (₹)", "value"), ("Money submitted (₹)", "money")):
            go(pg, f"/stock/by-date?show={k}")
            ok([float(x or 0) for x in pick("All devotees", show, "All books")[1:]] == grid(pg)["total"], f"Excel box Show = {show} gives the page's numbers")
        go(pg, "/stock/by-date?book=2")
        ok(pick("All devotees", "Books taken", "Bhagavad Gita As It Is / భగవద్గీత యథాతథం (Telugu)")[-1] == grid(pg)["total"][-1], "Excel box Book works with a Telugu title")
        go(pg, f"/stock/by-date?devotee={LAK}")
        ok(pick("One devotee", "Books taken", "Lakshmi Reddy")[-1] == grid(pg)["total"][-1], "Excel box Devotee works")
    und = [r for r in openpyxl.load_workbook(f"{OUT}/all.xlsx")["All entries"].iter_rows(values_only=True) if r[2] and "Undone" in r[2]]
    ok(any(r[4] == 77 for r in und), "the undone 77 books are listed in All entries")

    # --- PDF
    for q, name in (("", "all"), (f"?devotee={GOV}", "one"), ("?show=value", "value")):
        go(pg, "/stock/by-date" + q)
        scr = grid(pg)
        path = save(pg, "pdf", name)
        if shutil.which("pdftotext"):
            t = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True).stdout
            lines = [l for l in t.split("\n") if re.match(r"\s*Total\s+[₹\d]", l)]
            got = [num(x) for l in lines for x in l.split()[1:]]
            ok(got == scr["total"], f"{name}.pdf totals = page")
            ok("Page 1 of" in t and "భ" not in t, f"{name}.pdf footer, readable book names")

    ctx.close()

    # --- who may open it
    ctx, pg = login(b, "9000000001", "admin123", {"width": 1366, "height": 900})
    go(pg, "/stock/by-date?dham=2")
    ok("Narayana Murthy" in grid(pg)["cols"] and pg.locator("select[name=dham]").count() == 1, "Chakra Sevak can pick a Dham")
    ctx.close()
    ctx, pg = login(b, "9000000011", "devotee123", {"width": 390, "height": 844})
    pg.goto(BASE + "/stock/by-date")
    ok("/stock/by-date" not in pg.url, "a devotee can't open it")
    ok(pg.request.get(BASE + "/api/export/books-by-date?format=xlsx").status == 403, "a devotee can't download it")
    ctx.close()

    # --- phone
    ctx, pg = login(b, "9000000002", "manager123", {"width": 390, "height": 844})
    for q, name in (("", "all"), (f"?devotee={GOV}", "one")):
        go(pg, "/stock/by-date" + q)
        ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"phone {name}: page does not slide sideways")
        pg.screenshot(path=f"{OUT}/phone-{name}.png", full_page=True)
    go(pg, "/stock/by-date")
    pg.locator("[data-testid=by-date]").evaluate("t => t.parentElement.scrollLeft = 300")
    box = pg.locator("[data-testid=by-date] tbody td").first.bounding_box()
    ok(0 <= box["x"] < 60, "phone: dates stay in place when the table slides")
    pg.locator("[data-testid=by-date]").scroll_into_view_if_needed()
    pg.screenshot(path=f"{OUT}/phone-slid.png")
    ctx.close()
    b.close()

print(f"\nBOOKS BY DATE: {checks - len(bad)} of {checks} checks pass")
sys.exit(1 if bad else 0)
