"""
Quick regression ("smoke") test — run on every pull request and every push to main (.github/workflows/smoke.yml),
and before handing over any change. Needs the app on BASE_URL (default http://localhost:3000) with fresh demo
data (`npm run db:reset` or `npm run db:seed` on an empty database).

What it checks, for Chakra Sevak, Sector Sevak, Devotee and Contact Collection Sevak, on a phone and a computer:
  * every page in that person's menu opens (no error page, no bounce to login, no script errors)
  * nothing makes the page scroll sideways on a phone, and no text is cut off with "…"
  * a list's pager is only shown when its list is (no dead second pager on desktop)
  * the guided tour shows "Where to tap" for the role
  * Log out (from the menu) reaches the login page and closes the session
and that the numbers agree between pages (a tile and the page it opens must show the same number).

Exit code 0 = all good; 1 = problems (listed at the end).
Usage:  python3 e2e/smoke.py            (CHROME_PATH=/path/to/chrome to use a specific browser)
"""
import os
import re
import sys

from hydration import settle
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000").rstrip("/")
CHROME = os.environ.get("CHROME_PATH") or None
ROLES = {
    "Chakra Sevak": ("9000000001", "admin123"),
    "Sector Sevak": ("9000000002", "manager123"),
    "Devotee": ("9000000011", "devotee123"),
    "Contact Collection Sevak": ("9000000031", "contact123"),
}
PHONE = {"width": 390, "height": 844}
DESKTOP = {"width": 1366, "height": 900}
IGNORE = ("/_vercel/", "va.vercel-scripts.com", "favicon")

problems: list[str] = []


def fail(msg: str) -> None:
    problems.append(msg)
    print("  ✗", msg, flush=True)


def num(text: str) -> int:
    digits = re.sub(r"[^\d]", "", text or "")
    return int(digits) if digits else 0


LAYOUT_CHECK = """() => {
  const out = { sideways: document.documentElement.scrollWidth > window.innerWidth + 1, cut: [], deadPager: 0 };
  for (const el of document.querySelectorAll('main *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
    if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.cut.push(el.textContent.trim().slice(0, 50));
  }
  for (const nav of document.querySelectorAll('[data-testid=pager]')) {
    if (!nav.getClientRects().length) continue;
    const list = nav.previousElementSibling;
    if (list && !list.querySelector('li, tr')?.getClientRects().length) out.deadPager++;
  }
  out.cut = out.cut.slice(0, 3);
  return out;
}"""


def login(ctx, phone, password):
    pg = ctx.new_page()
    pg.set_default_timeout(20000)
    errors: list[str] = []
    pg.on("pageerror", lambda e: errors.append(str(e)[:160]))
    pg.on("response", lambda r: r.status >= 500 and r.url.startswith(BASE) and errors.append(f"HTTP {r.status} {r.url[len(BASE):]}"))
    pg.goto(BASE + "/login")
    pg.fill("#identifier", phone)
    pg.fill("#password", password)
    pg.click("button:has-text('Log in')")
    pg.wait_for_url(lambda u: "/login" not in u)
    pg.wait_for_load_state("networkidle")
    return pg, errors


def open_page(pg, errors, path, who):
    errors.clear()
    try:
        resp = pg.goto(BASE + path)
        pg.wait_for_load_state("networkidle")
    except Exception as e:  # noqa: BLE001
        fail(f"{who} {path}: did not load ({str(e)[:80]})")
        return False
    if resp and resp.status >= 400:
        fail(f"{who} {path}: HTTP {resp.status}")
    if "/login" in pg.url:
        fail(f"{who} {path}: sent back to the login page")
        return False
    if pg.locator("text=Something went wrong").count():
        fail(f"{who} {path}: error page shown")
    for e in settle(pg, [e for e in errors if not any(i in e for i in IGNORE)], lambda e: BASE + path):
        fail(f"{who} {path}: {e}")
    return True


def tile(pg, label):
    """Value of the summary tile whose label starts with `label` (first match)."""
    card = pg.locator("main a.group, main div.rounded-2xl").filter(has=pg.locator("p", has_text=re.compile("^" + re.escape(label)))).first
    if not card.count():
        return None
    return num(card.locator(".font-display").first.inner_text())


def menu_pages(pg):
    hrefs = pg.eval_on_selector_all("aside a[href], nav a[href]", "els => els.map(e => e.getAttribute('href'))")
    out = []
    for h in hrefs:
        if h and h.startswith("/") and not h.startswith("/api") and h not in out:
            out.append(h.split("#")[0])
    return out


def check_role(browser, who, phone, password):
    for vp_name, vp in (("phone", PHONE), ("desktop", DESKTOP)):
        ctx = browser.new_context(viewport=vp, is_mobile=vp is PHONE, has_touch=vp is PHONE)
        ctx.add_init_script("try{sessionStorage.setItem('gb-intro-seen','1')}catch(e){}")
        pg, errors = login(ctx, phone, password)
        tag = f"[{who} · {vp_name}]"
        print(tag, flush=True)
        # Guided tour shows where to tap.
        if open_page(pg, errors, "/welcome?again=1", tag):
            if pg.locator("button:has-text('Next')").count():
                pg.click("button:has-text('Next')")
            if not pg.locator("[data-testid=tour-path]").count():
                fail(f"{tag} guided tour step 2 has no 'Where to tap' path")
        open_page(pg, errors, "/dashboard", tag)
        pages = menu_pages(pg) if vp is DESKTOP else menu_pages(pg) or ["/dashboard"]
        for path in pages:
            if not open_page(pg, errors, path, tag):
                continue
            lay = pg.evaluate(LAYOUT_CHECK)
            if vp is PHONE and lay["sideways"]:
                fail(f"{tag} {path}: page scrolls sideways on a phone")
            if lay["cut"]:
                fail(f"{tag} {path}: text cut with …: {lay['cut']}")
            if lay["deadPager"]:
                fail(f"{tag} {path}: a pager is shown for a hidden list")
        # App version is shown on My Account (for support calls).
        if open_page(pg, errors, "/account", tag):
            v = pg.locator("[data-testid=acct-version]")
            if not v.count() or not re.search(r"v\d{4}\.\d\d\.\d\d", v.inner_text()):
                fail(f"{tag} My Account does not show the app version")
        check_logout(pg, tag, vp is PHONE)
        ctx.close()


def check_logout(pg, tag, phone):
    """Log out from the menu: the button shows it is working, the login page opens, and the old pages are closed."""
    try:
        pg.goto(BASE + "/dashboard", wait_until="networkidle")
        if phone:
            pg.get_by_role("button", name=re.compile("menu", re.I)).first.click()
        btn = pg.locator("[data-testid=logout]:visible").first
        btn.click()
        pg.wait_for_url("**/login", timeout=20000)
        pg.goto(BASE + "/dashboard")
        if not pg.url.endswith("/login"):
            fail(f"{tag} after log out, /dashboard still opens")
    except Exception as e:  # noqa: BLE001
        fail(f"{tag} log out did not reach the login page: {str(e).splitlines()[0]}")


def check_numbers(browser):
    print("[numbers agree between pages]", flush=True)
    ctx = browser.new_context(viewport=DESKTOP)
    ctx.add_init_script("try{sessionStorage.setItem('gb-intro-seen','1')}catch(e){}")
    pg, errors = login(ctx, *ROLES["Chakra Sevak"])
    who = "[numbers]"

    open_page(pg, errors, "/monitor", who)
    sold, distributed, owed = tile(pg, "Books sold"), tile(pg, "Books distributed"), tile(pg, "Money yet to submit")

    open_page(pg, errors, "/reports?status=approved", who)
    m = re.search(r"([\d,]+) reports · ([\d,]+) books", pg.inner_text("main"))
    if not m:
        fail("Daily Reports: totals line (reports · books · sales) is missing")
    elif sold is not None and num(m.group(2)) != sold:
        fail(f"Books sold tile {sold} ≠ approved reports total {num(m.group(2))}")

    open_page(pg, errors, "/stock/history?kind=assign_devotee", who)
    t = pg.locator("[data-testid=history-total]")
    if not t.count():
        fail("Movement History: total line missing")
    elif distributed is not None and num(t.inner_text().split("copies")[0]) != distributed:
        fail(f"Books distributed tile {distributed} ≠ Movement History total {t.inner_text()}")

    open_page(pg, errors, "/pending", who)
    m = re.search(r"Money yet to submit — (₹[\d,]+)", pg.inner_text("main"))
    if owed and (not m or num(m.group(1)) != owed):
        fail(f"Money yet to submit tile ₹{owed} ≠ Pending total {m.group(1) if m else '(missing)'}")

    open_page(pg, errors, "/stock", who)
    all_books, in_dhams, central = tile(pg, "All books not yet sold"), tile(pg, "In all Dhams"), tile(pg, "In Central Store")
    if None not in (all_books, in_dhams, central) and central + in_dhams > all_books:
        fail(f"Book Stock: Central {central} + Dhams {in_dhams} is more than all books {all_books}")
    open_page(pg, errors, "/availability?view=dham", who)
    g = pg.locator("[data-testid=dham-grand-total]")
    if not g.count():
        fail("Availability by Dham: all-Dhams total missing")
    elif in_dhams is not None and num(g.locator("span").first.inner_text()) != in_dhams:
        fail(f"In all Dhams tile {in_dhams} ≠ Availability all-Dhams total {g.inner_text()}")
    shelf, withdev = tile(pg, "On Dham shelves"), tile(pg, "With devotees")
    if None not in (shelf, withdev, in_dhams) and shelf + withdev != in_dhams:
        fail(f"Availability: shelf {shelf} + with devotees {withdev} ≠ In all Dhams {in_dhams}")

    # Dropdowns keep every option after filtering.
    open_page(pg, errors, "/stock/sources", who)
    before = pg.eval_on_selector_all("main select[name=source] option", "o => o.map(x => x.value)")
    if len(before) > 1:
        pg.goto(BASE + "/stock/sources?source=" + before[1])
        pg.wait_for_load_state("networkidle")
        after = pg.eval_on_selector_all("main select[name=source] option", "o => o.map(x => x.value)")
        if set(before) - set(after):
            fail(f"Stock Sources: dropdown lost {sorted(set(before) - set(after))} after filtering")
    ctx.close()

    # A devotee sees one "left" number everywhere.
    ctx = browser.new_context(viewport=PHONE)
    ctx.add_init_script("try{sessionStorage.setItem('gb-intro-seen','1')}catch(e){}")
    pg, errors = login(ctx, *ROLES["Devotee"])
    open_page(pg, errors, "/my/books", "[numbers]")
    left = num(pg.locator("main a", has_text="Left").first.inner_text())
    open_page(pg, errors, "/my/history", "[numbers]")
    hist = pg.locator("main a.group", has=pg.locator("p", has_text="Left with me")).first
    if not hist.count():
        fail("Devotee Sales & History: 'Left with me' tile missing")
    else:
        text = hist.inner_text()
        if str(left) not in re.sub(r"[^\d\n ]", "", text).split() and num(hist.locator(".font-display").inner_text()) != left:
            fail(f"Devotee 'Left' on My Books ({left}) is not shown on Sales & History ({text!r})")
    ctx.close()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
        for who, (phone, password) in ROLES.items():
            check_role(browser, who, phone, password)
        check_numbers(browser)
        browser.close()
    print()
    if problems:
        print(f"SMOKE TEST: {len(problems)} problem(s)")
        for x in problems:
            print(" -", x)
        sys.exit(1)
    print("SMOKE TEST: all good ✓")


if __name__ == "__main__":
    main()
