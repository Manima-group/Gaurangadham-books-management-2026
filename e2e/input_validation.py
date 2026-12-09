# Input checks: mobile (10 digits, +91/0 removed, starts 6-9), password eye, passwords match, email hint. Local demo2 DB, port 3100.
import re, subprocess, sys
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; TOK="e2eQrAutoAccessToken000001"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n)
sql("delete from session where user_id in (select id from \"user\" where phone in ('9111100003','9111100004')); delete from account where user_id in (select id from \"user\" where phone in ('9111100003','9111100004')); delete from access_audit where user_id in (select id from \"user\" where phone in ('9111100003','9111100004')); delete from \"user\" where phone in ('9111100003','9111100004'); delete from registration_attempt;")
with sync_playwright() as pw:
    br=pw.chromium.launch(); p=br.new_page(viewport={"width":390,"height":844})
    p.goto(f"{B}/register/{TOK}")
    ph=p.locator("#phone")
    ph.press_sequentially("+91 98765 43210"); check("mobile: +91 and spaces removed", ph.input_value()=="9876543210")
    check("mobile: hint says 10 digits", "10 digits" in p.inner_text("[data-testid=mobile-hint]"))
    ph.fill(""); ph.press_sequentially("98765432109999"); check("mobile: stops at 10 digits", ph.input_value()=="9876543210")
    ph.fill(""); ph.press_sequentially("12345"); check("mobile: bad start warned", "start with 6, 7, 8 or 9" in p.inner_text("[data-testid=mobile-hint]"))
    ph.fill(""); ph.press_sequentially("98abc76"); check("mobile: letters blocked", ph.input_value()=="9876")
    ph.fill(""); ph.press_sequentially("98765"); check("mobile: counts digits", "5/10" in p.inner_text("[data-testid=mobile-hint]"))
    pw_in=p.locator("#password"); pw_in.fill("secret1")
    check("password hidden first", pw_in.get_attribute("type")=="password")
    p.locator("#password").locator("xpath=following-sibling::button").click()
    check("eye shows password", pw_in.get_attribute("type")=="text")
    check("eye label changes", p.locator("#password").locator("xpath=following-sibling::button").get_attribute("aria-label")=="Hide password")
    p.locator("#password").locator("xpath=following-sibling::button").click()
    check("eye hides again", pw_in.get_attribute("type")=="password")
    p.locator("#confirm").press_sequentially("secret")
    check("match: not same yet", "not the same" in p.inner_text("[data-testid=pw-match]"))
    p.locator("#confirm").press_sequentially("1")
    check("match: same", "same" in p.inner_text("[data-testid=pw-match]") and "not" not in p.inner_text("[data-testid=pw-match]"))
    # server still blocks a bad number even if typed oddly
    p.fill("#name","Val Test"); ph.fill(""); ph.press_sequentially("1234567890"); p.check("input[name=consent]"); p.click("button[type=submit]"); p.wait_for_timeout(2500)
    check("server rejects 1234567890", "valid 10-digit" in p.inner_text("body") and "/register/" in p.url)
    ph.fill(""); ph.press_sequentially("9111100003"); p.click("button[type=submit]")
    p.wait_for_url(re.compile(r"/(dashboard|welcome)"),timeout=20000)
    check("register works with valid number", sql("select count(*) from \"user\" where phone='9111100003'")=="1")
    # login eye
    c=br.new_context(); l=c.new_page(); l.goto(f"{B}/login")
    check("login has eye", l.locator("[data-testid=pw-eye]").count()==1)
    l.fill("#identifier","9000000001"); l.fill("#password","admin123"); l.click("button:has-text('Log in')"); l.wait_for_url(re.compile(r"/dashboard"))
    check("login still works", "/dashboard" in l.url)
    # people add form: email + mobile
    l.goto(f"{B}/people/new") 
    if "/people/new" not in l.url or l.locator("#email").count()==0:
        l.goto(f"{B}/people")
    if l.locator("#email").count()==0:
        btn=l.locator("text=Add a person").first
        if btn.count(): btn.click(); l.wait_for_timeout(800)
    if l.locator("#email").count():
        l.fill("#email","ram@gmail"); l.locator("#pname").click()
        check("email: bad email warned on leave", l.locator("[data-testid=email-hint]").count()==1)
        l.fill("#email","ram@gmail.com"); l.locator("#pname").click(); l.wait_for_timeout(200)
        check("email: warning goes away", l.locator("[data-testid=email-hint]").count()==0)
        l.locator("#phone").press_sequentially("0987654321099")
        check("people add: mobile cleaned", l.locator("#phone").input_value()=="9876543210")
    else:
        check("people add form found", False)
    l.goto(f"{B}/account"); check("account has 3 eyes", l.locator("[data-testid=pw-eye]").count()==3)
    br.close()
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
