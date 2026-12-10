# Darshan Sevak view levels: Sector view (one Dham) and Devotee view (watch one devotee; own notifications stay own; watched record untouched). Local demo2 DB, port 3100.
import re, subprocess, sys, datetime
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; SP="9222200011"; DP="9222200012"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c,x=""): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n+(f"  [{x}]" if not c and x!="" else ""))
def login(b, ph, pw, expect=r"/(dashboard|welcome)"):
    c=b.new_context(viewport={"width":1280,"height":900}); p=c.new_page()
    p.goto(B+"/login"); p.fill("#identifier",ph); p.fill("#password",pw); p.click("button:has-text('Log in')")
    p.wait_for_url(re.compile(expect), timeout=20000); p.wait_for_load_state("networkidle")
    if "/welcome" in p.url: p.locator("form button").last.click(); p.wait_for_url(re.compile("/dashboard")); p.wait_for_load_state("networkidle")
    return p
def wipe():
    for ph in (SP,DP):
        ids=f"(select id from \"user\" where phone='{ph}')"
        sql(f"delete from session where user_id in {ids}; delete from account where user_id in {ids}; delete from activity_log where user_id in {ids}; delete from notification where user_id in {ids}; delete from \"user\" where phone='{ph}';")
FIL="""const isF=f=>{const a=f.getAttribute('action');return (f.getAttribute('method')||'get').toLowerCase()==='get'&&((a!=null&&a!==''&&!a.startsWith('javascript:'))||f.getAttribute('role')==='search')};"""
def unlocked(p): return p.evaluate("()=>{%s return [...document.querySelectorAll('main form')].filter(f=>!isF(f)).flatMap(f=>[...f.querySelectorAll('button,input:not([type=hidden]),select,textarea')]).filter(e=>!e.disabled).length}" % FIL)
wipe()
until=(datetime.date.today()+datetime.timedelta(days=10)).isoformat()
gov=sql("select id from \"user\" where phone='9000000011'")
with sync_playwright() as pw:
    b=pw.chromium.launch()
    a=login(b,"9000000001","admin123")
    def add(name, phone, level, pick):
        a.goto(B+"/people?role=viewer"); a.wait_for_load_state("networkidle")
        a.select_option("#role","viewer"); a.select_option("[data-testid=view-as]", level)
        if level=="manager": a.select_option("[data-testid=view-dham]", pick)
        if level=="devotee": a.select_option("[data-testid=view-user]", pick)
        a.fill("#pname",name); a.locator("#phone").press_sequentially(phone); a.fill("#password","view123"); a.fill("[data-testid=access-until]",until)
        a.click("button:has-text('Add Darshan Sevak')"); a.wait_for_timeout(2500)
    # validation: devotee view without devotee
    a.goto(B+"/people?role=viewer"); a.select_option("#role","viewer"); a.select_option("[data-testid=view-as]","devotee")
    a.fill("#pname","No Pick"); a.locator("#phone").press_sequentially(DP); a.fill("#password","view123"); a.fill("[data-testid=access-until]",until)
    a.click("button:has-text('Add Darshan Sevak')"); a.wait_for_timeout(2000)
    check("Devotee view needs a devotee chosen", sql(f"select count(*) from \"user\" where phone='{DP}'")=="0")
    add("Sector Viewer", SP, "manager", "1")
    add("Devotee Viewer", DP, "devotee", gov)
    check("Sector view saved (view_as manager, Dham 1)", sql(f"select view_as||'|'||dham_id from \"user\" where phone='{SP}'")=="manager|1")
    check("Devotee view saved (watches Govinda, no Dham)", sql(f"select view_as||'|'||view_user_id||'|'||coalesce(dham_id::text,'null') from \"user\" where phone='{DP}'")==f"devotee|{gov}|null")
    a.goto(B+"/people?role=viewer"); a.wait_for_load_state("networkidle"); t=a.inner_text("main")
    check("list shows level badges", "Sector view · Madhuradham" in t and "Watching Govinda Sharma" in t, t[:400])
    # ---------- Sector view
    s=login(b,SP,"view123")
    check("Sector: banner says Sector Sevak view · Madhuradham", "Sector Sevak view · Madhuradham" in s.inner_text("[data-testid=ro-banner]"))
    check("Sector: header shows own name + Madhuradham", "Sector" in s.inner_text("header") and "Madhuradham" in s.inner_text("header"))
    s.goto(B+"/people"); s.wait_for_load_state("networkidle"); t=s.inner_text("main")
    check("Sector: sees only own Dham's devotees", "Govinda Sharma" in t and "Narayana Murthy" not in t, t[:300])
    s.goto(B+"/money"); s.wait_for_load_state("networkidle")
    check("Sector: money page is Dham-only (no By-Dham table)", s.locator("[data-testid=extra-by-dham]").count()==0)
    bad=[]
    for pth in ["/dashboard","/reports","/money","/closing","/sankalp","/stock","/people","/people/requests","/returns","/transfers","/contacts","/dham-sales","/dham-settings"]:
        r=s.goto(B+pth); s.wait_for_load_state("networkidle")
        if (r and r.status>=400) or "Something went wrong" in s.inner_text("body") or "/login" in s.url: bad.append(f"{pth}:{s.url}")
    check("Sector: Sector Sevak pages open without error", not bad, bad)
    s.goto(B+"/dhams"); s.wait_for_load_state("networkidle")
    check("Sector: Chakra-only page refused (Manage Dhams)", "denied" in s.url or "/dashboard" in s.url, s.url)
    s.goto(B+"/people"); s.wait_for_load_state("networkidle"); s.wait_for_timeout(500)
    check("Sector: save controls locked", unlocked(s)==0, unlocked(s))
    target=sql("select id from \"user\" where phone='9000000013'")
    tf=s.evaluate("""(id)=>{const f=[...document.querySelectorAll('form')].find(f=>f.querySelector('input[name=id][value="'+id+'"]') && f.innerText.includes('Inactive')); const i=f&&f.querySelector('input[name^="$ACTION_ID_"]'); return i? i.name:null}""", target)
    if tf: s.request.post(B+"/people", multipart={tf:"","id":target})
    check("Sector: real deactivate request refused", bool(tf) and sql(f"select is_active from \"user\" where id='{target}'")=="t", tf)
    # ---------- Devotee view
    vid=sql(f"select id from \"user\" where phone='{DP}'")
    g=login(b,"9000000011","devotee123"); g.goto(B+"/my/money"); g.wait_for_load_state("networkidle")
    gmoney=g.inner_text("main").split("Remaining")[0][-200:]
    g.goto(B+"/my/books"); g.wait_for_load_state("networkidle"); gbooks=g.inner_text("main")
    gsnap=sql(f"select coalesce(feedback_at::text,'-')||'|'||onboarded||'|'||login_count||'|'||is_active||'|'||can_distribute_books from \"user\" where id='{gov}'")
    sql(f"insert into notification(user_id,title,is_read) values ('{gov}','test for govinda',false)")
    sql(f"insert into notification(user_id,title,is_read) values ('{vid}','test for viewer',false)")
    d=login(b,DP,"view123")
    check("Devotee: banner says watching Govinda Sharma", "watching Govinda Sharma" in d.inner_text("[data-testid=ro-banner]"))
    check("Devotee: greeting is the viewer's own name", "Hare Krishna, Devotee" in d.inner_text("header"), d.inner_text("header")[:120])
    d.goto(B+"/my/books"); d.wait_for_load_state("networkidle")
    check("Devotee: My Books shows Govinda's books", d.inner_text("main")==gbooks)
    d.goto(B+"/my/money"); d.wait_for_load_state("networkidle")
    check("Devotee: money page shows Govinda's numbers", gmoney in d.inner_text("main"))
    bad=[]
    for pth in ["/dashboard","/my/sales","/my/books","/my/money","/my/reports","/my/history","/transfers","/contacts/mine","/sankalp"]:
        r=d.goto(B+pth); d.wait_for_load_state("networkidle")
        if (r and r.status>=400) or "Something went wrong" in d.inner_text("body") or "/login" in d.url: bad.append(f"{pth}:{d.url}")
    check("Devotee: devotee pages open without error", not bad, bad)
    d.goto(B+"/money"); d.wait_for_load_state("networkidle")
    check("Devotee: Sector/Chakra page refused", "/money" not in d.url or "denied" in d.url, d.url)
    d.goto(B+"/my/sales"); d.wait_for_load_state("networkidle"); d.wait_for_timeout(600)
    check("Devotee: sales form locked", unlocked(d)==0, unlocked(d))
    d.goto(B+"/notifications"); d.wait_for_load_state("networkidle")
    nt=d.inner_text("main")
    check("Devotee: sees own notifications, not Govinda's", "test for viewer" in nt and "test for govinda" not in nt)
    d.click("button:has-text('Mark all as read')"); d.wait_for_timeout(1500)
    check("Devotee: 'mark all read' touched only own notifications", sql(f"select is_read from notification where user_id='{gov}' and title='test for govinda'")=="f" and sql(f"select is_read from notification where user_id='{vid}' and title='test for viewer'")=="t")
    d.goto(B+"/account"); d.wait_for_load_state("networkidle")
    check("Devotee: account shows own name/phone + level", "Devotee Viewer" in d.inner_text("main") and DP in d.inner_text("main") and "watching Govinda" in d.inner_text("[data-testid=acct-role]"))
    check("Devotee: Govinda's record untouched (feedback/onboarded/logins/access)", sql(f"select coalesce(feedback_at::text,'-')||'|'||onboarded||'|'||login_count||'|'||is_active||'|'||can_distribute_books from \"user\" where id='{gov}'")==gsnap)
    r=d.request.get(B+"/api/export/money?format=xlsx")
    check("Devotee: Chakra-level export refused", r.status in (302,303,307,401,403,404) or r.body()[:2]!=b"PK", r.status)
    # watched devotee deactivated → viewer cut off
    sql(f"update \"user\" set is_active=false where id='{gov}'")
    d.goto(B+"/dashboard"); d.wait_for_load_state("networkidle")
    check("Devotee: watched devotee inactive → logged out", "/login" in d.url, d.url)
    c2=b.new_context(); p2=c2.new_page(); p2.goto(B+"/login"); p2.fill("#identifier",DP); p2.fill("#password","view123"); p2.click("button:has-text('Log in')"); p2.wait_for_timeout(2500)
    check("Devotee: login explains the watched devotee is not active", "no longer active" in p2.inner_text("body"))
    sql(f"update \"user\" set is_active=true where id='{gov}'")
    # ---------- edit level via form: Sector → Chakra
    a.goto(B+"/people?role=viewer"); a.wait_for_load_state("networkidle")
    sid=sql(f"select id from \"user\" where phone='{SP}'")
    li=a.locator("li").filter(has_text="Sector Viewer").first
    li.locator("summary").click()
    li.locator(f"#e{sid}-va").select_option("admin")
    li.locator("button:has-text('Save Changes')").click(); a.wait_for_timeout(2000)
    check("edit: Sector view changed to Chakra view", sql(f"select view_as||'|'||coalesce(dham_id::text,'null') from \"user\" where id='{sid}'")=="admin|null")
    s2=login(b,SP,"view123")
    check("edit: now sees all Dhams", "Chakra Sevak view" in s2.inner_text("[data-testid=ro-banner]") and "All Dhams" in s2.inner_text("header"))
    b.close()
sql("delete from notification where title in ('test for govinda','test for viewer')")
wipe()
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
