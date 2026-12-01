"""E2E: main Admin label + protection. Local DB only, after the wipe + docs/main-admin-migration.sql. Never production."""
import re, subprocess, sys
from playwright.sync_api import sync_playwright, expect

B = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
def q(s): return subprocess.run(["psql", "-h", "localhost", "-U", "postgres", "-d", "gaurangadham", "-tAc", s], capture_output=True, text=True).stdout.strip()
res = []
def check(n, ok):
    res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + n)
def login(b, u, pw):
    c = b.new_context(viewport={"width": 1280, "height": 900}); c.add_init_script("sessionStorage.setItem('gb-intro-seen','1')")
    pg = c.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)[:150]))
    pg.goto(B + "/login"); pg.fill("#identifier", u); pg.fill("#password", pw); pg.click("button:has-text('Log in')")
    pg.wait_for_url(re.compile("/(dashboard|welcome)"))
    if "/welcome" in pg.url: pg.click("text=Skip the tour"); pg.wait_for_url(re.compile("/dashboard"))
    pg.wait_for_load_state("networkidle"); return pg
def seen(pg, pat, t=15000):
    try: expect(pg.get_by_text(re.compile(pat)).first).to_be_visible(timeout=t); return True
    except Exception: return False

q("delete from \"user\" where phone='9111111111'")
with sync_playwright() as p:
    b = p.chromium.launch()
    a = login(b, "9666750500", "admin123")
    check("header shows Admin", seen(a, r"^Admin( ·|$)") or "Admin ·" in a.inner_text("body"))
    a.goto(B + "/account"); a.wait_for_load_state("networkidle")
    check("My Account role = Admin", a.locator("dd", has_text=re.compile(r"^Admin$")).count() >= 1)
    a.goto(B + "/people?role=admin"); a.wait_for_load_state("networkidle")
    a.fill("#pname", "Test Chakra"); a.fill("#phone", "9111111111"); a.select_option("#role", "admin"); a.fill("#password", "chakra123")
    a.click("button:has-text('Add Chakra Sevak')")
    check("Admin creates a Chakra Sevak", seen(a, "Test Chakra"))
    check("new person is not main admin", q("select is_main_admin from \"user\" where phone='9111111111'") == "f")
    check("new Chakra Sevak is not Co-Sevak", q("select is_co_sevak from \"user\" where phone='9111111111'") == "f")

    c = login(b, "9111111111", "chakra123")
    body = c.inner_text("body")
    check("Chakra Sevak header says Chakra Sevak", "Chakra Sevak" in body)
    check("no Co-Sevak shown to new Chakra Sevak", "Co-Sevak" not in body)
    c.goto(B + "/people?role=admin"); c.wait_for_load_state("networkidle")
    row = c.locator("li", has_text="9666750500")
    check("Admin row shows Admin badge", row.get_by_text("Admin", exact=True).count() >= 1)
    check("no Inactive/Edit controls on Admin row", row.get_by_text("Mark as Inactive").count() == 0 and row.get_by_text("Edit · reset password · delete").count() == 0)
    check("Admin still active", q("select is_active from \"user\" where phone='9666750500'") == "t")
    check("no page errors", not a.errs and not c.errs)
    b.close()
q("delete from \"user\" where phone='9111111111'")
print(f"{sum(res)}/{len(res)} passed"); sys.exit(0 if all(res) else 1)
