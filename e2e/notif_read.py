"""Opening a notification marks it read and lowers the bell count; /n/<id> (phone pop-up tap) does the same."""
import re, subprocess, time
from playwright.sync_api import sync_playwright
B="http://localhost:3000"
def q(s): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","gaurangadham","-tAc",s],capture_output=True,text=True,env={"PGPASSWORD":"postgres"}).stdout.strip()
ok=[]
def check(n,c): ok.append(bool(c)); print(("PASS " if c else "FAIL ")+n)
uid = q("select id from \"user\" where phone='9000000002'")
q(f"update notification set is_read=true where user_id='{uid}'")
q(f"insert into notification(user_id,title,body,link) values ('{uid}','Test A with link','body a','/reports'),('{uid}','Test B no link',null,null),('{uid}','Test C popup','body c','/money')")
ids = dict(l.split("|")[::-1] for l in q(f"select id,title from notification where user_id='{uid}' and title like 'Test %'").splitlines())
def badge(pg):
    t = pg.locator("header a[aria-label^='Notifications'], a[aria-label^='Notifications']").first.get_attribute("aria-label")
    m = re.search(r"(\d+) unread", t or ""); return int(m.group(1)) if m else 0
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/opt/pw-browsers/chromium")
    c=b.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True, device_scale_factor=2); c.add_init_script("sessionStorage.setItem('gb-intro-seen','1')")
    g=c.new_page(); errs=[]; g.on("pageerror", lambda e: errs.append(str(e)[:150]))
    g.goto(B+"/login"); g.fill("#identifier","9000000002"); g.fill("#password","manager123"); g.click("button:has-text('Log in')"); g.wait_for_url(re.compile("dashboard"))
    g.goto(B+"/notifications"); g.wait_for_load_state("networkidle")
    check("bell shows 3 unread", badge(g)==3)
    g.screenshot(path="/home/user/pt/nr-1.png")
    time.sleep(1.5)  # let the page finish starting up
    g.get_by_role("link", name=re.compile("Test A with link")).click(); g.wait_for_url(re.compile("/reports")); time.sleep(1)
    check("A opened its page", "/reports" in g.url)
    check("A marked read in DB", q(f"select is_read from notification where id={ids['Test A with link']}")=="t")
    check("bell count dropped to 2 on arrival", badge(g)==2)
    g.go_back(); g.wait_for_load_state("networkidle"); time.sleep(1)
    g.get_by_role("button", name=re.compile("Test B no link")).click(); time.sleep(2)
    check("B (no page) marked read on tap", q(f"select is_read from notification where id={ids['Test B no link']}")=="t")
    check("bell count 1", badge(g)==1)
    g.screenshot(path="/home/user/pt/nr-2.png")
    g.goto(B+f"/n/{ids['Test C popup']}"); g.wait_for_load_state("networkidle")
    check("pop-up tap link opens /money", "/money" in g.url)
    check("C marked read", q(f"select is_read from notification where id={ids['Test C popup']}")=="t")
    check("bell count 0", badge(g)==0)
    q("insert into notification(user_id,title) select id,'other' from \"user\" where phone='9000000003'")
    other = q("select max(id) from notification where title='other'")
    g.goto(B+f"/n/{other}"); g.wait_for_load_state("networkidle")
    check("someone else's notification not touched", q(f"select is_read from notification where id={other}")=="f" and "/notifications" in g.url)
    print("page errors:", errs); b.close()
q("delete from notification where title like 'Test %' or title='other'")
print("SUMMARY", sum(ok), "/", len(ok))
