# Sector Sevak can make an own-Dham devotee a Co-Sevak and back; admin checkbox; pending blocked; changes recorded. Local demo2, port 3100.
import re, subprocess, sys
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; NP="9333300002"; NP2="9333300003"; NP3="9333300004"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c,x=""): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n+(f"  [{x}]" if not c and x!="" else ""))
def wipe():
    ids=f"(select id from \"user\" where phone in ('{NP}','{NP2}','{NP3}'))"
    sql(f"delete from access_audit where user_id in {ids}; delete from session where user_id in {ids}; delete from account where user_id in {ids}; delete from activity_log where user_id in {ids}; delete from notification where user_id in {ids}; delete from \"user\" where phone in ('{NP}','{NP2}','{NP3}'); update dham set max_co_sevaks=1;")
def login(p, ph, pw_):
    p.goto(B+"/login"); p.fill("#identifier",ph); p.fill("#password",pw_); p.click("button:has-text('Log in')"); p.wait_for_url(re.compile("/(dashboard|welcome)"))
wipe()
with sync_playwright() as pw:
    b=pw.chromium.launch()
    a=b.new_context(viewport={"width":1280,"height":900}).new_page(); login(a,"9000000001","admin123")
    a.goto(B+"/people?role=devotee"); a.wait_for_load_state("networkidle")
    a.fill("#pname","Helper Hari"); a.locator("#phone").press_sequentially(NP); a.select_option("#dhamId","1"); a.click("button:has-text('Add Devotee')"); a.wait_for_timeout(2500)
    nid=sql(f"select id from \"user\" where phone='{NP}'"); check("test devotee added", nid!="")
    sql(f"update \"user\" set approval_status='approved' where id='{nid}'")
    m=b.new_context(viewport={"width":1280,"height":900}).new_page(); login(m,"9000000002","manager123")
    def team(tab, val):
        m.goto(B+f"/people?role={tab}"); m.wait_for_load_state("networkidle")
        li=m.locator("li").filter(has_text="Helper Hari").first
        li.locator("summary").click()
        sel=li.locator(f"#t-{nid}")
        if not sel.count(): return False
        sel.select_option(val); li.locator("button:has-text('Save Changes')").click(); m.wait_for_timeout(2500); return True
    check("Sector Sevak sees 'Works as' on own devotee", team("devotee","cosevak"))
    check("devotee → Co-Sevak saved", sql(f"select role||':'||is_co_sevak from \"user\" where id='{nid}'")=="manager:true")
    m.goto(B+"/people?role=manager"); m.wait_for_load_state("networkidle")
    check("shows in Sector Sevaks with Co-Sevak badge", "Co-Sevak" in m.locator("li").filter(has_text="Helper Hari").first.inner_text())
    check("Co-Sevak → Devotee saved", team("manager","devotee") and sql(f"select role||':'||is_co_sevak from \"user\" where id='{nid}'")=="devotee:false")
    # --- limit (default 1) ---
    team("devotee","cosevak")
    m.goto(B+"/people?role=manager"); m.wait_for_load_state("networkidle")
    check("Sector Sevak sees '1 of 1'", m.inner_text("[data-testid=cosevak-limit-state]").strip()=="1 of 1")
    a.goto(B+"/people?role=devotee"); a.wait_for_load_state("networkidle")
    a.fill("#pname","Second Shyam"); a.locator("#phone").press_sequentially(NP2); a.select_option("#dhamId","1"); a.click("button:has-text('Add Devotee')"); a.wait_for_timeout(2500)
    n2=sql(f"select id from \"user\" where phone='{NP2}'"); sql(f"update \"user\" set approval_status='approved' where id='{n2}'")
    m.goto(B+"/people?role=devotee"); m.wait_for_load_state("networkidle")
    li=m.locator("li").filter(has_text="Second Shyam").first; li.locator("summary").click()
    li.locator(f"#t-{n2}").select_option("cosevak"); li.locator("button:has-text('Save Changes')").click(); m.wait_for_timeout(2500)
    check("2nd Co-Sevak blocked by limit", "already has 1 Co-Sevak" in m.inner_text("main") and sql(f"select role from \"user\" where id='{n2}'")=="devotee", m.inner_text("main")[:200])
    m.goto(B+"/people?role=manager"); m.wait_for_load_state("networkidle")
    m.fill("#pname","New Nitai"); m.locator("#phone").press_sequentially(NP3); m.click("button:has-text('Add Sector Sevak')"); m.wait_for_timeout(2500)
    check("adding a new Co-Sevak also blocked", "already has 1 Co-Sevak" in m.inner_text("main") and sql(f"select count(*) from \"user\" where phone='{NP3}'")=="0")
    m.goto(B+"/people?role=devotee"); m.wait_for_load_state("networkidle")
    check("Sector Sevak can't change the limit", m.goto(B+"/people?role=manager") and m.locator("select[id^=col-]").count()==0)
    a.goto(B+"/people?role=manager"); a.wait_for_load_state("networkidle")
    check("Chakra Sevak sees a row per Dham", a.locator("[data-testid^=cosevak-limit-]").count()>=2)
    a.select_option("#col-1","2"); a.locator("[data-testid=cosevak-limit-1] button:has-text('Save')").click(); a.wait_for_timeout(2500)
    check("Chakra Sevak raises Dham 1 limit to 2, Dham 2 stays 1", sql("select string_agg(max_co_sevaks::text, ',' order by id) from dham where id in (1,2)")=="2,1")
    m.goto(B+"/people?role=devotee"); m.wait_for_load_state("networkidle")
    li=m.locator("li").filter(has_text="Second Shyam").first; li.locator("summary").click()
    li.locator(f"#t-{n2}").select_option("cosevak"); li.locator("button:has-text('Save Changes')").click(); m.wait_for_timeout(2500)
    check("after raise, 2nd Co-Sevak allowed", sql(f"select role||':'||is_co_sevak from \"user\" where id='{n2}'")=="manager:true")
    sql(f"update \"user\" set role='devotee', is_co_sevak=false where id='{n2}'"); sql("update dham set max_co_sevaks=1")
    team("manager","devotee")
    sql(f"update \"user\" set approval_status='pending' where id='{nid}'")
    team("devotee","cosevak")
    check("pending devotee can't become Co-Sevak", "approve this devotee first" in m.inner_text("main") and sql(f"select role from \"user\" where id='{nid}'")=="devotee")
    sql(f"update \"user\" set approval_status='approved' where id='{nid}'")
    # other Dham manager (Keshava) has no edit on this person
    k=b.new_context().new_page(); login(k,"9000000003","manager123")
    k.goto(B+"/people?role=devotee"); k.wait_for_load_state("networkidle")
    check("other Dham's Sector Sevak can't see this devotee", "Helper Hari" not in k.inner_text("main"))
    # Sector Sevak's own main Sevak (not co-sevak) gets no 'Works as' on contact / main sevak — check Madhava can't promote himself: no edit on own row
    # admin checkbox
    a.goto(B+"/people?role=devotee"); a.wait_for_load_state("networkidle")
    li=a.locator("li").filter(has_text="Helper Hari").first; li.locator("summary").click()
    li.locator(f"#r-{nid}").select_option("manager"); li.locator("[data-testid=edit-cosevak]").check()
    li.locator("button:has-text('Save Changes')").click(); a.wait_for_timeout(2500)
    check("admin: role Sector Sevak + Co-Sevak tick saved", sql(f"select role||':'||is_co_sevak from \"user\" where id='{nid}'")=="manager:true")
    a.goto(B+"/people?role=manager"); a.wait_for_load_state("networkidle")
    li=a.locator("li").filter(has_text="Helper Hari").first; li.locator("summary").click()
    li.locator("[data-testid=edit-cosevak]").uncheck(); li.locator("button:has-text('Save Changes')").click(); a.wait_for_timeout(2500)
    check("admin: untick keeps Sector Sevak, removes Co-Sevak", sql(f"select role||':'||is_co_sevak from \"user\" where id='{nid}'")=="manager:false")
    check("all changes recorded", sql(f"select string_agg(old_value||'>'||new_value, ',' order by id) from access_audit where user_id='{nid}' and permission='role'")=="devotee>cosevak,cosevak>devotee,devotee>cosevak,cosevak>devotee,devotee>cosevak,cosevak>manager", sql(f"select string_agg(old_value||'>'||new_value, ',' order by id) from access_audit where user_id='{nid}'"))
    a.goto(B+"/people/requests"); a.wait_for_load_state("networkidle")
    check("history shows 'Sector Sevak (Co-Sevak)'", "Sector Sevak (Co-Sevak)" in a.inner_text("main"))
    # now a plain Sector Sevak: Madhava must NOT be able to edit him
    m.goto(B+"/people?role=manager"); m.wait_for_load_state("networkidle")
    li=m.locator("li").filter(has_text="Helper Hari")
    check("plain (non-Co) Sector Sevak not editable by Madhava", li.count()==0 or li.first.locator("summary").count()==0)
    b.close()
wipe()
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
