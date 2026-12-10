# Role-change safety: blocked when books / money / open transfers would get stuck; Devotee <-> Sector Sevak allowed; changes recorded. Local demo2 DB, port 3100.
import re, subprocess, sys
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; NP="9333300001"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c,x=""): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n+(f"  [{x}]" if not c and x!="" else ""))
def wipe():
    ids=f"(select id from \"user\" where phone='{NP}')"
    sql(f"delete from access_audit where user_id in {ids}; delete from session where user_id in {ids}; delete from account where user_id in {ids}; delete from activity_log where user_id in {ids}; delete from notification where user_id in {ids}; delete from \"user\" where phone='{NP}';")
wipe()
gov=sql("select id from \"user\" where phone='9000000011'")
sql(f"delete from access_audit where user_id='{gov}' and permission='role'")
with sync_playwright() as pw:
    b=pw.chromium.launch(); a=b.new_page(viewport={"width":1280,"height":900})
    a.goto(B+"/login"); a.fill("#identifier","9000000001"); a.fill("#password","admin123"); a.click("button:has-text('Log in')"); a.wait_for_url(re.compile("/dashboard"))
    def edit_role(pid, name, role, tab="devotee"):
        a.goto(B+f"/people?role={tab}"); a.wait_for_load_state("networkidle")
        li=a.locator("li").filter(has_text=name).first
        li.locator("summary").click()
        li.locator(f"#r-{pid}").select_option(role)
        li.locator("button:has-text('Save Changes')").click(); a.wait_for_timeout(2500)
        return li
    # 1) Govinda holds books → Contact Collection Sevak is blocked
    li=edit_role(gov,"Govinda Sharma","contact")
    body=a.inner_text("main")
    check("Govinda (has books) → Contact Sevak blocked with a clear message", "books in hand" in body and "Govinda Sharma still has" in body, body[:300])
    check("role unchanged after block", sql(f"select role from \"user\" where id='{gov}'")=="devotee")
    # 2) devotee → Sector Sevak allowed (keeps book access), then back
    edit_role(gov,"Govinda Sharma","manager")
    check("Govinda → Sector Sevak allowed", sql(f"select role from \"user\" where id='{gov}'")=="manager")
    edit_role(gov,"Govinda Sharma","devotee", tab="manager")
    check("Govinda → back to Devotee allowed", sql(f"select role from \"user\" where id='{gov}'")=="devotee")
    check("both role changes recorded in access history", sql(f"select string_agg(old_value||'>'||new_value, ',' order by id) from access_audit where user_id='{gov}' and permission='role'")=="devotee>manager,manager>devotee")
    # 3) fresh devotee with nothing → Contact Sevak allowed
    a.goto(B+"/people?role=devotee"); a.wait_for_load_state("networkidle")
    a.fill("#pname","Empty Hands"); a.locator("#phone").press_sequentially(NP); a.select_option("#dhamId","1"); a.click("button:has-text('Add Devotee')"); a.wait_for_timeout(2500)
    nid=sql(f"select id from \"user\" where phone='{NP}'")
    edit_role(nid,"Empty Hands","contact")
    check("devotee with nothing in hand → Contact Sevak allowed", sql(f"select role from \"user\" where id='{nid}'")=="contact")
    a.goto(B+"/people/requests"); a.wait_for_load_state("networkidle")
    check("history shows 'Role: Devotee → Contact Collection Sevak'", "Role: Devotee" in a.inner_text("main") and "Contact Collection Sevak" in a.inner_text("main"))
    # 4) money only: give a fresh devotee ₹50 pending → blocked to Chakra Sevak
    sql(f"update \"user\" set role='devotee' where id='{nid}'")
    rep=sql(f"insert into daily_report(devotee_id,dham_id,report_date,status,sales_paise,collected_paise,total_sold) values ('{nid}',1,current_date,'approved',5000,5000,1) returning id")
    li=edit_role(nid,"Empty Hands","admin")
    body=a.inner_text("main")
    check("money not handed over → Chakra Sevak blocked", "₹50 not yet handed over" in body and sql(f"select role from \"user\" where id='{nid}'")=="devotee", body[:300])
    sql(f"delete from daily_report where id={rep.splitlines()[0] if rep else 0}")
    b.close()
sql(f"delete from access_audit where user_id='{gov}' and permission='role'")
wipe()
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
