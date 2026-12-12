# Field error ("Already registered") hides when the field is edited, and shows again if the next save fails.
import re, sys
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; res=[]
def check(n,c): res.append(c); print(("PASS " if c else "FAIL ")+n)
with sync_playwright() as pw:
    b=pw.chromium.launch(); p=b.new_page(viewport={"width":1280,"height":900})
    p.goto(B+"/login"); p.fill("#identifier","9000000001"); p.fill("#password","admin123"); p.click("button:has-text('Log in')"); p.wait_for_url(re.compile("/(dashboard|welcome)"))
    p.goto(B+"/people?role=devotee"); p.wait_for_load_state("networkidle")
    err=p.locator("div.space-y-1\\.5:has(#phone) [data-testid=field-error]")
    p.fill("#pname","Dup Test"); p.select_option("#dhamId","1"); p.locator("#phone").press_sequentially("9000000002")
    p.click("button:has-text('Add Devotee')"); p.wait_for_timeout(2500)
    check("save with used number shows 'Already registered'", err.count()==1 and err.is_visible() and "Already registered" in err.inner_text())
    p.locator("#phone").fill(""); p.locator("#phone").press("Backspace"); p.wait_for_timeout(300)
    check("clearing the number hides it", err.count()==0 or not err.is_visible())
    p.locator("#phone").press_sequentially("9000000003"); p.click("button:has-text('Add Devotee')"); p.wait_for_timeout(2500)
    check("saving another used number shows it again", err.count()==1 and err.is_visible())
    p.locator("#phone").fill("");  p.locator("#phone").press_sequentially("98"); p.wait_for_timeout(300)
    check("typing a new number hides it", err.count()==0 or not err.is_visible())
    b.close()
print(f"\n{sum(res)}/{len(res)} pass"); sys.exit(0 if all(res) else 1)
