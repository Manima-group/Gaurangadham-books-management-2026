import sys
from playwright.sync_api import sync_playwright
# Needs a registration_invite row with this token in the local DB.
B="http://localhost:3100"; T="localtesttoken123456"; res=[]
def check(n,c): res.append(c); print(("PASS " if c else "FAIL ")+n)
with sync_playwright() as pw:
    b=pw.chromium.launch(); p=b.new_page(viewport={"width":390,"height":900})
    p.goto(f"{B}/register/{T}"); p.wait_for_load_state("networkidle")
    err=p.locator("div.space-y-1\\.5:has(#confirm) [data-testid=field-error]")
    p.fill("#name","Pw Test"); p.locator("#phone").press_sequentially("9333300099")
    p.fill("#password","abcdef12"); p.fill("#confirm","abcdef1")
    agree=p.locator("input[type=checkbox]").first
    if agree.count(): agree.check()
    p.locator("button:has-text('Register')").click(); p.wait_for_timeout(2500)
    check("mismatch shows server error", err.count()==1 and err.is_visible())
    p.locator("#password").press("End"); p.locator("#password").type("9"); p.wait_for_timeout(300)
    check("editing FIRST password hides it", err.count()==0 or not err.is_visible())
    p.locator("button:has-text('Register')").click(); p.wait_for_timeout(2500)
    check("next failing save shows it again", err.count()==1 and err.is_visible())
    p.locator("#confirm").press("End"); p.locator("#confirm").type("x"); p.wait_for_timeout(300)
    check("editing second password hides it", err.count()==0 or not err.is_visible())
    b.close()
print(f"{sum(res)}/{len(res)} pass"); sys.exit(0 if all(res) else 1)
