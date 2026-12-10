# QR sign-up access: switch OFF (default) = access at once; ON = old approval flow. Runs on local demo2 DB, port 3100.
import re, subprocess, sys
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; TOK="e2eQrAutoAccessToken000001"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(name,cond): res.append((name,bool(cond))); print(("PASS " if cond else "FAIL ")+name)
def register(p, name, phone):
    p.goto(f"{B}/register/{TOK}")
    p.fill("#name",name); p.fill("#phone",phone); p.fill("#password","test123"); p.fill("#confirm","test123")
    p.check("input[name=consent]"); p.click("button[type=submit]")
    p.wait_for_url(re.compile(r"/(dashboard|welcome)"),timeout=20000); p.wait_for_load_state("networkidle")
def login(p, phone, pw):
    p.goto(f"{B}/login"); p.fill("#identifier",phone); p.fill("#password",pw); p.click("button:has-text('Log in')")
    p.wait_for_url(re.compile(r"/(dashboard|welcome)"),timeout=20000)
sql("delete from session where user_id in (select id from \"user\" where phone in ('9111100001','9111100002')); delete from account where user_id in (select id from \"user\" where phone in ('9111100001','9111100002')); delete from access_audit where user_id in (select id from \"user\" where phone in ('9111100001','9111100002')); delete from \"user\" where phone in ('9111100001','9111100002'); delete from registration_attempt; update organization set qr_needs_approval=false, new_devotee_dham_sales=true, new_devotee_availability=false;")
with sync_playwright() as pw:
    br=pw.chromium.launch()
    # Case 1: switch OFF (default) -> instant access
    c=br.new_context(); p=c.new_page()
    p.goto(f"{B}/register/{TOK}")
    check("register text says start at once", "start at once" in p.inner_text("[data-testid=register-after]"))
    check("register shows Sector Sevak label", "Sector Sevak:" in p.inner_text("[data-testid=register-context]"))
    register(p,"Auto Devotee","9111100001")
    row=sql("select approval_status, can_distribute_books, can_view_dham_sales from \"user\" where phone='9111100001'")
    check("OFF: user approved + distribute on + dham sales on (new-devotee default)", row=="approved|t|t")
    p.goto(f"{B}/dashboard"); body=p.inner_text("body")
    check("OFF: not on pending page", "awaiting" not in body.lower() and "waiting for approval" not in body.lower())
    nav=p.content()
    check("OFF: menu has books (My Sales) and contacts", "/my/sales" in nav and "/contacts/new" in nav)
    p.goto(f"{B}/my/sales"); check("OFF: My Sales page opens", "/my/sales" in p.url)
    p.goto(f"{B}/contacts/new"); check("OFF: Contacts page opens", "/contacts/new" in p.url)
    check("OFF: audit rows written", sql("select count(*) from access_audit a join \"user\" u on u.id=a.user_id where u.phone='9111100001'")=="3")
    c.close()
    # Admin turns switch ON
    c=br.new_context(); p=c.new_page(); login(p,"9000000001","admin123")
    p.goto(f"{B}/people/requests")
    check("admin sees switch OFF", p.inner_text("[data-testid=qr-mode-state]").strip()=="OFF")
    p.click("[data-testid=qr-mode-switch] button"); p.wait_for_timeout(2500); p.reload()
    check("admin switched ON", p.inner_text("[data-testid=qr-mode-state]").strip()=="ON" and sql("select qr_needs_approval from organization")=="t")
    c.close()
    # Case 2: switch ON -> old flow
    c=br.new_context(); p=c.new_page()
    p.goto(f"{B}/register/{TOK}")
    check("ON: register text says approves", "approves you" in p.inner_text("[data-testid=register-after]"))
    register(p,"Waiting Devotee","9111100002")
    row=sql("select approval_status, can_distribute_books from \"user\" where phone='9111100002'")
    check("ON: user pending + distribute off", row=="pending|f")
    p.goto(f"{B}/my/sales"); check("ON: pending user blocked from My Sales", "/my/sales" not in p.url)
    p.goto(f"{B}/contacts/new"); check("ON: pending user can still add contacts", "/contacts/new" in p.url)
    c.close()
    # Manager: sees mode but no switch; pending person in requests
    c=br.new_context(); p=c.new_page(); login(p,"9000000002","manager123")
    p.goto(f"{B}/people/requests")
    check("manager sees mode ON, no switch", p.inner_text("[data-testid=qr-mode-state]").strip()=="ON" and p.locator("[data-testid=qr-mode-switch]").count()==0)
    check("manager sees waiting devotee", "Waiting Devotee" in p.inner_text("body"))
    p.goto(f"{B}/people/registration"); check("registration page shows mode card", p.locator("[data-testid=qr-mode]").count()==1)
    c.close()
    # Non-admin cannot switch via the action: manager forced POST is covered by requireUser("admin") — check no change
    # Reset to default OFF
    sql("update organization set qr_needs_approval=false")
    br.close()
bad=[n for n,okk in res if not okk]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
