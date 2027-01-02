"""
Books Received (/stock/received): page, Excel and PDF show the same numbers, and they match the "Received" column of Stock Sources.
Needs the app on BASE_URL with fresh demo data, and DATABASE_URL (psql) for the cases it adds: Temple Store installments (typed in, and
accepted from a send with some copies typed in earlier), a Central batch, a transfer from another Dham, own books, and things that must
NOT count (undone, a devotee's return, a transfer inside the Dham, a return that came back short).

Usage:  DATABASE_URL=... CHROME_PATH=... python3 e2e/books_received.py [folder to keep the files and screenshots]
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
    r = subprocess.run(["psql", os.environ["DATABASE_URL"], "-v", "ON_ERROR_STOP=1", "-qAtc", q], capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr)
    return [x.split("|") for x in r.stdout.strip().split("\n") if x]


num = lambda t: int(re.sub(r"[^\d]", "", t or "") or 0)
SEVAK = psql("select id from \"user\" where phone='9000000002'")[0][0]
GOV, LAK, OTHER = (psql(f"select id from \"user\" where phone='{p}'")[0][0] for p in ("9000000011", "9000000012", "9000000021"))

if not psql("select 1 from stock_lot where reference='BR-TEST'"):
    psql("update book set title='Bhagavad Gita As It Is / భగవద్గీత యథాతథం' where id=2")

    def lot(book, qty, source, send="null"):
        own = "1" if source == "dham_own" else "null"
        return psql(f"insert into stock_lot(book_id,source,qty_received,received_into,reference,created_by,owner_dham_id,temple_send_id) values({book},'{source}',{qty},'dham:1','BR-TEST','{SEVAK}',{own},{send}) returning id")[0][0]

    def mv(kind, book, qty, frm, to, date, lot_id="null", ref="", dham=1):
        return psql(f"insert into stock_movement(kind,book_id,qty,from_holder,to_holder,dham_id,movement_date,reference,created_by,lot_id) values('{kind}',{book},{qty},'{frm}','{to}',{dham},'{date}',nullif('{ref}',''),'{SEVAK}',{lot_id}) returning id")[0][0]

    early = lot(1, 30, "temple_store")
    mv("received", 1, 30, "external", "dham:1", "2026-12-16", early, "Bill 101")
    mv("received", 3, 20, "external", "dham:1", "2026-12-16", lot(3, 20, "temple_store"), "Bill 101")
    # A send of 50 + 25; 30 of the first book were typed in before, so accepting added only 20 + 25.
    send = psql(f"insert into temple_send(dham_id,send_date,status,sent_by) values(1,'2026-12-20','received','{SEVAK}') returning id")[0][0]
    line = psql(f"insert into temple_send_line(send_id,book_id,qty_sent,price_paise,qty_received,qty_matched) values({send},1,50,30000,50,30) returning id")[0][0]
    psql(f"insert into temple_send_line(send_id,book_id,qty_sent,price_paise,qty_received) values({send},2,25,25000,25)")
    psql(f"insert into temple_send_match(line_id,lot_id,qty) values({line},{early},30)")
    mv("received", 1, 20, "external", "dham:1", "2026-12-20", lot(1, 20, "temple_store", send), f"TSD-{int(send):05d}")
    mv("received", 2, 25, "external", "dham:1", "2026-12-20", lot(2, 25, "temple_store", send), f"TSD-{int(send):05d}")
    way = psql(f"insert into temple_send(dham_id,send_date,status,sent_by) values(1,'2026-12-27','on_the_way','{SEVAK}') returning id")[0][0]
    psql(f"insert into temple_send_line(send_id,book_id,qty_sent,price_paise) values({way},1,12,30000)")
    mv("assign_dham", 4, 60, "transit:c7", "dham:1", "2026-12-22", "null", "central:7")
    # From another Dham: one book over two source lots (shown once).
    t = psql(f"insert into dham_transfer(from_dham_id,to_dham_id,from_holder,to_holder,status,requested_by) values(2,1,'dham:2','dham:1','completed','{SEVAK}') returning id")[0][0]
    mv("transfer_in", 5, 6, f"transit:{t}", "dham:1", "2026-12-24", "null", f"transfer:{t}")
    mv("transfer_in", 5, 4, f"transit:{t}", "dham:1", "2026-12-24", lot(5, 4, "external_central"), f"transfer:{t}")
    mv("received", 6, 15, "external", "dham:1", "2026-12-26", lot(6, 15, "dham_own"), "Last year")
    # Must not count
    a = mv("received", 1, 777, "external", "dham:1", "2026-12-26", lot(1, 777, "temple_store"))
    c = mv("correction", 1, 777, "dham:1", "external", "2026-12-26")
    psql(f"update stock_movement set reversed_by={c} where id={a}")
    mv("returned", 1, 3, f"devotee:{GOV}", "dham:1", "2026-12-26")
    t2 = psql(f"insert into dham_transfer(from_dham_id,to_dham_id,from_holder,to_holder,status,requested_by) values(1,1,'devotee:{GOV}','devotee:{LAK}','completed','{SEVAK}') returning id")[0][0]
    mv("transfer_out", 1, 2, f"devotee:{GOV}", f"transit:{t2}", "2026-12-26")
    mv("transfer_in", 1, 2, f"transit:{t2}", f"devotee:{LAK}", "2026-12-26")
    r = psql(f"insert into dham_return(dham_id,target,status,sent_by) values(1,'central','partly_received','{SEVAK}') returning id")[0][0]
    mv("transfer_out", 2, 5, "dham:1", f"transit:r{r}", "2026-12-26")
    mv("transfer_return", 2, 1, f"transit:r{r}", "dham:1", "2026-12-26")

WANT = {"": (1250, 6), "temple": (95, 2), "central": (1130, 2), "dham": (10, 1), "own": (15, 1)}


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
    rows = [[num(x) for x in r.locator("td").all_inner_texts()[1:]] for r in pg.locator("[data-testid=installment]").all()]
    return rows, [num(x) for x in pg.locator("[data-testid=received-sum] td").all_inner_texts()[1:]]


def save(pg, fmt, name):
    with pg.expect_download() as d:
        pg.click(f"[data-testid=dl-{fmt}]")
    d.value.save_as(f"{OUT}/{name}.{fmt}")
    return f"{OUT}/{name}.{fmt}"


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    ctx, pg = login(b, "9000000002", "manager123", {"width": 1366, "height": 900})
    for src, (qty, n) in WANT.items():
        go(pg, "/stock/received" + (f"?source={src}" if src else ""))
        rows, tot = grid(pg)
        ok((tot[0], len(rows)) == (qty, n), f"{src or 'all'}: {tot[0]} copies in {len(rows)} installments, expected {qty} in {n}")
        ok(tot == [sum(c) for c in zip(*rows)] and all(r[0] == sum(r[1:]) for r in rows), f"{src or 'all'}: rows and columns add up")
        ok(f"{qty:,}" in pg.locator("[data-testid=received-tiles]").inner_text(), f"{src or 'all'}: tile shows {qty}")
        x = openpyxl.load_workbook(save(pg, "xlsx", src or "all"), data_only=True)
        sheet = [r for r in x["Installments"].iter_rows(values_only=True)]
        head = next(i for i, r in enumerate(sheet) if r[0] == "Date")
        ok([int(v or 0) for v in next(r for r in sheet if r[0] == "Total")[2:]] == tot, f"{src or 'all'}.xlsx totals = page")
        ok([[int(v or 0) for v in r[2:]] for r in sheet[head + 1:head + 1 + n]] == rows, f"{src or 'all'}.xlsx rows = page")
        ok(next(r for r in x["All entries"].iter_rows(values_only=True) if r[0] == "Total")[3] == qty, f"{src or 'all'}.xlsx All entries total")
        f = save(pg, "pdf", src or "all")
        if shutil.which("pdftotext"):
            t = subprocess.run(["pdftotext", "-layout", f, "-"], capture_output=True, text=True).stdout
            got = [num(v) for l in t.split("\n") if re.match(r"\s*Total\s+\d", l) for v in l.split()[1:]]
            ok(got == tot, f"{src or 'all'}.pdf totals {got} = page {tot}")
            ok("భ" not in t, "PDF book names are readable")
    go(pg, "/stock/received")
    pg.screenshot(path=f"{OUT}/desktop.png", full_page=True)
    ok("12 copies" in pg.locator("[data-testid=received-waiting]").inner_text(), "12 copies not accepted yet are mentioned")
    ok("30 copies" in pg.inner_text("main"), "30 copies typed in before accepting are explained")
    go(pg, "/stock/sources")
    came = 0
    while True:
        came += sum(num(r.locator("td").nth(2).inner_text()) for r in pg.locator("[data-testid=source-books] tbody tr").all())
        nxt = pg.locator("button[aria-label*='ext page' i]")
        if not nxt.count() or nxt.first.is_disabled():
            break
        nxt.first.click()
    ok(came == WANT[""][0], f"Stock Sources says {came} received")

    # --- filters
    go(pg, "/stock/received?preset=custom&from=2026-12-16&to=2026-12-20&source=temple&book=1")
    ok(grid(pg)[1] == [50, 50], "dates + source + book: 30 and 20 copies")
    go(pg, "/stock/received?preset=custom&from=2020-01-01&to=2020-01-02")
    ok(pg.locator("text=No books received for these filters").count() == 1, "empty dates: a clear message")
    save(pg, "xlsx", "empty"); save(pg, "pdf", "empty")
    for q in ("?dham=2", "?source=constructor&book=abc&from=bad&preset=zzz"):
        go(pg, "/stock/received" + q)
        ok(grid(pg)[1][0] == WANT[""][0], f"{q}: still the Sevak's own Dham, everything")
    go(pg, "/stock/received")
    pg.select_option("select[name=book]", "1")
    pg.click("button:has-text('Apply')")
    pg.wait_for_url(re.compile("book=1"))
    ok(grid(pg)[1] == [250, 250], "Apply shows the chosen book")
    for path in ("/stock", "/temple/from-store"):
        go(pg, path)
        ok(pg.locator("[data-testid=received-link]").count() == 1, f"{path} links to Books Received")
    ctx.close()

    # --- Co-Sevak on a phone
    psql(f"update \"user\" set is_co_sevak=true where id='{SEVAK}'")
    ctx, pg = login(b, "9000000002", "manager123", {"width": 390, "height": 844})
    go(pg, "/stock/received")
    ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "phone: page does not slide sideways")
    ok(grid(pg)[1][0] == WANT[""][0], "Co-Sevak sees the same total")
    pg.screenshot(path=f"{OUT}/phone.png", full_page=True)
    pg.locator("[data-testid=received]").evaluate("t => t.parentElement.scrollLeft = 300")
    ok(0 <= pg.locator("[data-testid=received] tbody td").first.bounding_box()["x"] < 60, "phone: dates stay in place")
    ctx.close()
    psql(f"update \"user\" set is_co_sevak=false where id='{SEVAK}'")

    # --- who may open it
    ctx, pg = login(b, "9000000001", "admin123", {"width": 1366, "height": 900})
    go(pg, "/stock/received?dham=2")
    ok(grid(pg)[1][0] == 480 and pg.locator("select[name=dham]").count() == 1, "Chakra Sevak can pick a Dham")
    ctx.close()
    ctx, pg = login(b, "9000000011", "devotee123", {"width": 390, "height": 844})
    pg.goto(BASE + "/stock/received")
    ok("/stock/received" not in pg.url, "a devotee can't open it")
    ok(pg.request.get(BASE + "/api/export/books-received?format=xlsx").status == 403, "a devotee can't download it")
    ctx.close()
    b.close()

print(f"\nBOOKS RECEIVED: {checks - len(bad)} of {checks} checks pass")
sys.exit(1 if bad else 0)
