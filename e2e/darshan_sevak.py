# Darshan Sevak (view only), Chakra view: create with date, sees all pages, every save locked on screen and refused on server (real form + JS posts), downloads, own password, expiry. Local demo2 DB, port 3100.
import re, subprocess, sys, datetime
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; VPHONE="9222200001"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c,x=""): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n+(f"  [{x}]" if not c and x!="" else ""))
def login(b, ph, pw):
    c=b.new_context(viewport={"width":1280,"height":900}); p=c.new_page()
    p.goto(B+"/login"); p.fill("#identifier",ph); p.fill("#password",pw); p.click("button:has-text('Log in')")
    p.wait_for_url(re.compile(r"/(dashboard|welcome)"), timeout=20000); p.wait_for_load_state("networkidle"); return p
def wipe():
    ids="(select id from \"user\" where phone='%s')"%VPHONE
    sql(f"delete from session where user_id in {ids}; delete from account where user_id in {ids}; delete from activity_log where user_id in {ids}; delete from notification where user_id in {ids}; delete from \"user\" where phone='{VPHONE}';")
wipe()
until=(datetime.date.today()+datetime.timedelta(days=20)).isoformat()
with sync_playwright() as pw:
    b=pw.chromium.launch()
    # ---- Chakra Sevak creates a Darshan Sevak
    a=login(b,"9000000001","admin123"); a.goto(B+"/people?role=viewer"); a.wait_for_load_state("networkidle")
    check("people page has Darshan Sevaks tab", "Darshan Sevaks" in a.inner_text("body"))
    a.select_option("#role","viewer")
    check("Access until field shown, no Dham field", a.locator("[data-testid=access-until]").count()==1 and a.locator("#dhamId").count()==0)
    a.fill("#pname","Darshan Test"); a.locator("#phone").press_sequentially(VPHONE); a.fill("#password","view123")
    a.click("button:has-text('Add Darshan Sevak')"); a.wait_for_timeout(1500)
    check("server asks for the date when missing", sql(f"select count(*) from \"user\" where phone='{VPHONE}'")=="0")
    a.fill("[data-testid=access-until]", until); a.click("button:has-text('Add Darshan Sevak')"); a.wait_for_timeout(2500)
    row=sql(f"select role, access_until, coalesce(dham_id::text,'null') from \"user\" where phone='{VPHONE}'")
    check("Darshan Sevak saved: role viewer, date, no Dham", row==f"viewer|{until}|null", row)
    a.goto(B+"/people?role=viewer"); a.wait_for_load_state("networkidle")
    check("list shows View only + Until badges", "View only" in a.inner_text("body") and "Until" in a.inner_text("body"))
    # ---- Darshan Sevak logs in
    v=login(b,VPHONE,"view123")
    if "/welcome" in v.url:
        btn=v.locator("form button").last; btn.click(); v.wait_for_url(re.compile("/dashboard")); v.wait_for_load_state("networkidle")
    check("welcome tour can be finished (self action allowed)", "/dashboard" in v.url, v.url)
    check("gold banner shown", v.locator("[data-testid=ro-banner]").count()==1 and "view only" in v.inner_text("[data-testid=ro-banner]"))
    check("header says Darshan Sevak", "Darshan Sevak" in v.inner_text("header"))
    check("sees All Dhams like Chakra Sevak", "All Dhams" in v.inner_text("header"))
    pages=["/dashboard","/dham","/reports","/money","/closing","/sankalp","/stock","/stock/sources","/books","/people","/people/requests","/people/registration","/dhams","/drives","/returns","/transfers","/central","/activity","/availability","/distribution","/contacts","/setup","/dham-settings","/stalls","/monitor","/feedback"]
    bad=[]
    for pth in pages:
        r=v.goto(B+pth); v.wait_for_load_state("networkidle")
        body=v.inner_text("body")
        if (r and r.status>=400) or "Something went wrong" in body or "denied=1" in v.url or "/login" in v.url: bad.append(f"{pth}:{r.status if r else '?'}:{v.url}")
    check(f"opens all {len(pages)} Chakra Sevak pages without error", not bad, bad)
    # screen lock
    v.goto(B+"/people?role=devotee"); v.wait_for_load_state("networkidle"); v.wait_for_timeout(500)
    enabled=v.evaluate("()=>{const isF=f=>{const a=f.getAttribute('action');return (f.getAttribute('method')||'get').toLowerCase()==='get'&&((a!=null&&a!==''&&!a.startsWith('javascript:'))||f.getAttribute('role')==='search')}; return [...document.querySelectorAll('main form')].filter(f=>!isF(f)).flatMap(f=>[...f.querySelectorAll('button,input:not([type=hidden]),select,textarea')]).filter(e=>!e.disabled).length}")
    total=v.evaluate("()=>{const isF=f=>{const a=f.getAttribute('action');return (f.getAttribute('method')||'get').toLowerCase()==='get'&&((a!=null&&a!==''&&!a.startsWith('javascript:'))||f.getAttribute('role')==='search')}; return [...document.querySelectorAll('main form')].filter(f=>!isF(f)).length}")
    addform=v.evaluate("()=>{const i=document.querySelector('#pname'); return i? i.disabled : null}")
    check("add-person form (JS form) is locked too", addform is True, addform)
    check(f"people page: all save controls locked ({total} forms)", total>0 and enabled==0, enabled)
    v.goto(B+"/money"); v.wait_for_load_state("networkidle")
    sel=v.locator("main form[method=get] select, main form:not([method]) select").first
    check("filters still usable (GET form not locked)", v.evaluate("()=>{const isF=f=>{const a=f.getAttribute('action');return (f.getAttribute('method')||'get').toLowerCase()==='get'&&((a!=null&&a!==''&&!a.startsWith('javascript:'))||f.getAttribute('role')==='search')}; const fs=[...document.querySelectorAll('main form')].filter(isF); return fs.length>0 && fs.flatMap(f=>[...f.querySelectorAll('select,button')]).every(e=>!e.disabled)}"))
    unl=[]
    for pth in ["/money","/reports","/books","/dhams","/drives","/stock/receive","/central","/setup","/dham-settings","/returns","/stalls","/people/requests","/people/registration","/feedback"]:
        v.goto(B+pth); v.wait_for_load_state("networkidle"); v.wait_for_timeout(400)
        n=v.evaluate("()=>{const isF=f=>{const a=f.getAttribute('action');return (f.getAttribute('method')||'get').toLowerCase()==='get'&&((a!=null&&a!==''&&!a.startsWith('javascript:'))||f.getAttribute('role')==='search')}; return [...document.querySelectorAll('main form')].filter(f=>!isF(f)).flatMap(f=>[...f.querySelectorAll('button,input:not([type=hidden]),select,textarea')]).filter(e=>!e.disabled).length}")
        if n: unl.append(f"{pth}:{n}")
    check("14 more pages: every save control locked", not unl, unl)
    # ---- server lock: real server-action requests (plain form POST, and with the JS header), with the Darshan Sevak's own session
    def give_access_field(page):
        page.goto(B+"/people?role=manager"); page.wait_for_load_state("networkidle")
        return page.evaluate("""()=>{const f=[...document.querySelectorAll('form')].find(f=>f.innerText.includes('Give access')); const i=f&&f.querySelector('input[name^="$ACTION_ID_"]'); return i? i.name : null}""")
    snap=sql("select string_agg(id||':'||can_see_availability::text, ',') from \"user\" where role='manager'")
    sql("update \"user\" set can_see_availability=false where role='manager'")
    fld=give_access_field(v)
    check("found the real action on the page", bool(fld), fld)
    r1=v.request.post(B+"/people?role=manager", multipart={fld:"", "role":"manager","on":"1"})
    r2=v.request.post(B+"/people?role=manager", headers={"Next-Action":fld.replace("$ACTION_ID_","")}, multipart={fld:"", "role":"manager","on":"1"})
    r3=v.request.post(B+"/people?role=manager", headers={"x-gb-method":"GET"}, multipart={fld:"", "role":"manager","on":"1"})
    check("Darshan Sevak: plain form POST, JS POST and faked-method POST all changed nothing", sql("select count(*) from \"user\" where role='manager' and can_see_availability")=="0", (r1.status,r2.status,r3.status))
    fa=give_access_field(a)
    a.request.post(B+"/people?role=manager", multipart={fa:"", "role":"manager","on":"1"})
    n=sql("select count(*) from \"user\" where role='manager' and can_see_availability")
    check("control: the same request as Chakra Sevak DOES change data", n!="0", n)
    for pair in snap.split(","):
        i,vv=pair.split(":"); sql(f"update \"user\" set can_see_availability={vv} where id='{i}'")
    # deactivate someone: real togglePerson form
    target=sql("select id from \"user\" where phone='9000000013'")
    v.goto(B+"/people?role=devotee"); v.wait_for_load_state("networkidle")
    tf=v.evaluate("""(id)=>{const f=[...document.querySelectorAll('form')].find(f=>f.querySelector('input[name=id][value="'+id+'"]') && f.innerText.includes('Inactive')); const i=f&&f.querySelector('input[name^="$ACTION_ID_"]'); return i? i.name:null}""", target)
    check("found the real deactivate action", bool(tf), tf)
    if tf: v.request.post(B+"/people?role=devotee", multipart={tf:"","id":target})
    check("Darshan Sevak: deactivate request changed nothing", sql(f"select is_active from \"user\" where id='{target}'")=="t")
    # downloads allowed
    r=v.request.get(B+"/api/export/money?format=xlsx")
    check("Excel download allowed", r.status==200 and r.body()[:2]==b"PK", r.status)
    # own password change allowed
    v.goto(B+"/account"); v.wait_for_load_state("networkidle")
    v.fill("#current","view123"); v.fill("#next","view456"); v.fill("#confirm","view456"); v.click("button[type=submit]"); v.wait_for_timeout(2500)
    check("own password change allowed", "changed" in v.inner_text("body").lower() or "updated" in v.inner_text("body").lower(), v.inner_text("main")[:200])
    # no alerts
    check("no notifications for Darshan Sevak", sql(f"select count(*) from notification n join \"user\" u on u.id=n.user_id where u.phone='{VPHONE}'")=="0")
    # ---- expiry
    sql(f"update \"user\" set access_until=current_date - 1 where phone='{VPHONE}'")
    v.goto(B+"/dashboard"); v.wait_for_load_state("networkidle")
    check("after the date: open session is sent to login", "/login" in v.url, v.url)
    c2=b.new_context(); p2=c2.new_page(); p2.goto(B+"/login"); p2.fill("#identifier",VPHONE); p2.fill("#password","view456"); p2.click("button:has-text('Log in')"); p2.wait_for_timeout(2500)
    check("after the date: login refused with message", "access ended" in p2.inner_text("body").lower(), p2.inner_text("body")[:300])
    # extend → works again
    sql(f"update \"user\" set access_until=current_date + 5 where phone='{VPHONE}'")
    p2.fill("#password","view456"); p2.click("button:has-text('Log in')"); p2.wait_for_url(re.compile("/(dashboard|welcome)"), timeout=15000)
    check("after extending: can log in again", "/login" not in p2.url)
    # Chakra Sevak still works normally
    a.goto(B+"/people?role=devotee"); a.wait_for_load_state("networkidle")
    check("Chakra Sevak has no banner and unlocked forms", a.locator("[data-testid=ro-banner]").count()==0 and a.evaluate("()=>[...document.querySelectorAll('main form button')].some(e=>!e.disabled)"))
    v.goto(B+"/dashboard") 
    b.close()
wipe()
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
