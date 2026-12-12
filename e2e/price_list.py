"""Book prices panel: every role, phone + desktop.

Run against a started app with demo data:
  BASE_URL=http://localhost:3000 python3 e2e/price_list.py
Screenshots go to SHOTS (default /tmp/price-list-shots).
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
SHOTS = os.environ.get("SHOTS", "/tmp/price-list-shots")
CHROME = os.environ.get("CHROME_PATH")
ROLES = [("admin", "9000000001", "admin123"), ("sector", "9000000002", "manager123"), ("devotee", "9000000011", "devotee123")]
SIZES = [("desktop", {"width": 1440, "height": 900}), ("phone", {"width": 390, "height": 844})]
fails: list[str] = []


def check(cond, msg):
    if not cond:
        fails.append(msg)
        print("  FAIL", msg)


def run(p):
    os.makedirs(SHOTS, exist_ok=True)
    b = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
    for role, phone, pw in ROLES:
        for size, vp in SIZES:
            who = f"{role}/{size}"
            print(who)
            ctx = b.new_context(viewport=vp, device_scale_factor=1)
            pg = ctx.new_page()
            errors: list[str] = []
            pg.on("pageerror", lambda e: errors.append(str(e)[:160]))
            pg.goto(BASE + "/login")
            pg.fill("#identifier", phone)
            pg.fill("#password", pw)
            pg.click("button:has-text('Log in')")
            pg.wait_for_url(lambda u: "/login" not in u)
            pg.goto(BASE + "/dashboard")
            pg.wait_for_load_state("networkidle")
            # Home card
            card = pg.locator("[data-testid=home-prices]")
            check(card.count() == 1, f"{who}: Home price card missing")
            if card.count():
                card.locator("[data-testid=price-row]").first.wait_for()
                check(card.locator("[data-testid=price-row]").count() == 3, f"{who}: Home card should show 3 books")
                card.scroll_into_view_if_needed()
                pg.screenshot(path=f"{SHOTS}/{role}-{size}-home.png", full_page=True)
            # Top-bar button on another page too
            btn = pg.locator("[data-testid=prices-button]")
            check(btn.is_visible(), f"{who}: ₹ Prices button not visible")
            pg.evaluate("window.scrollTo(0,0)")
            btn.click()
            panel = pg.locator("[data-testid=prices-panel]")
            panel.locator("[data-testid=price-row]").first.wait_for()
            n_all = panel.locator("[data-testid=price-row]").count()
            check(n_all >= 10, f"{who}: expected ≥10 book rows, got {n_all}")
            txt = panel.inner_text()
            check("₹300" in txt and "₹250" in txt, f"{who}: Gita prices not shown")
            check("భగవద్గీత యథాతథం" in txt and "श्रीमद्भगवद्गीता यथारूप" in txt, f"{who}: native names missing")
            pg.screenshot(path=f"{SHOTS}/{role}-{size}-panel.png")
            # Telugu search
            panel.locator("[data-testid=prices-search]").fill("భగవ")
            n_te = panel.locator("[data-testid=price-row]").count()
            check(n_te == 3, f"{who}: Telugu search భగవ should find 3 Gita books, got {n_te}")
            pg.screenshot(path=f"{SHOTS}/{role}-{size}-search-te.png")
            # Hindi + English + code search
            for q, exp in (("कृष्ण", 1), ("ramayana", 1), ("bg-hi", 1), ("zzzz", 0)):
                panel.locator("[data-testid=prices-search]").fill(q)
                got = panel.locator("[data-testid=price-row]").count()
                check(got == exp, f"{who}: search {q!r} expected {exp}, got {got}")
            check(panel.locator("[data-testid=prices-empty]").count() == 1, f"{who}: empty state missing")
            panel.locator("[data-testid=prices-search]").fill("")
            # Hindi chip: only Hindi + all-language prices
            panel.locator("button:has-text('हिंदी')").click()
            chips_hi = panel.locator("[data-testid=price-chip]").all_inner_texts()
            check(all(("हिंदी" in c) or ("All languages" in c) or ("Eng/Tel/Hin" in c) for c in chips_hi), f"{who}: Hindi chip shows other languages")
            pg.screenshot(path=f"{SHOTS}/{role}-{size}-hindi.png")
            panel.locator("button:has-text('All')").first.click()
            # Esc closes; button opens again; × closes
            pg.keyboard.press("Escape")
            check(pg.locator("[data-testid=prices-panel]").count() == 0, f"{who}: Esc did not close")
            pg.goto(BASE + ("/my/sales" if role == "devotee" else "/money"))
            pg.wait_for_load_state("networkidle")
            pg.locator("[data-testid=prices-button]").click()
            pg.locator("[data-testid=prices-panel] [data-testid=price-row]").first.wait_for()
            pg.locator("[data-testid=prices-close]").click()
            check(pg.locator("[data-testid=prices-panel]").count() == 0, f"{who}: × did not close")
            check(not errors, f"{who}: page errors {errors}")
            ctx.close()
    b.close()


with sync_playwright() as p:
    run(p)
print("\nFAILED:\n" + "\n".join(fails) if fails else "\nALL PASSED")
sys.exit(1 if fails else 0)
