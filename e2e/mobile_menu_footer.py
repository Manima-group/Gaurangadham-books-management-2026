import re
from playwright.sync_api import sync_playwright
B="http://localhost:3100"
with sync_playwright() as pw:
    b=pw.chromium.launch()
    for h in (900, 640):
        p=b.new_page(viewport={"width":390,"height":h})
        p.goto(B+"/login"); p.fill("#identifier","9000000001"); p.fill("#password","admin123"); p.click("button:has-text('Log in')"); p.wait_for_url(re.compile("/(dashboard|welcome)"))
        p.goto(B+"/dashboard"); p.wait_for_load_state("networkidle")
        p.locator("button:has-text('☰')").first.click(); p.wait_for_timeout(600)
        f=p.locator("[data-testid=menu-footer]").bounding_box()
        print(h, "footer bottom", round(f["y"]+f["height"]), "viewport", h)
        p.screenshot(path=f"/tmp/e2e/menu_{h}.png")
        p.locator("[data-testid=menu-scroll]").evaluate("e=>e.scrollTop=9999"); p.wait_for_timeout(300)
        f2=p.locator("[data-testid=menu-footer]").bounding_box()
        print(h, "after scroll footer y", round(f2["y"]), "same:", round(f2["y"])==round(f["y"]))
        p.close()
    b.close()
