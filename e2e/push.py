"""Phone pop-up notifications (Web Push). Phase given as argv[1]:
  nokeys  - server started WITHOUT VAPID keys: no card, everything works as before.
  notable - keys set but push_subscription table missing: card shows, app still works.
  full    - keys + table: subscribe, server sends to a mock push service on every notify(), SW shows the pop-up.
"""
import re, subprocess, sys, time
from playwright.sync_api import sync_playwright
B = "http://localhost:3000"
PHASE = sys.argv[1]
def q(s): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","gaurangadham","-tAc",s],capture_output=True,text=True,env={"PGPASSWORD":"postgres"}).stdout.strip()
def login(pg, phone, pw):
    pg.goto(B+"/login"); pg.fill("#identifier",phone); pg.fill("#password",pw); pg.click("button:has-text('Log in')")
    pg.wait_for_url(re.compile("/(dashboard|welcome)"))
    if "/welcome" in pg.url: pg.click("text=Skip the tour"); pg.wait_for_url(re.compile("/dashboard"))
res = []
def check(name, ok): res.append((name, bool(ok))); print(("PASS " if ok else "FAIL ") + name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/opt/pw-browsers/chromium")
    mctx = b.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True)
    mctx.add_init_script("sessionStorage.setItem('gb-intro-seen','1')")
    mctx.grant_permissions(["notifications"], origin=B)
    mg = mctx.new_page(); errs=[]; mg.on("pageerror", lambda e: errs.append(str(e)[:150]))
    login(mg, "9000000002", "manager123")
    mg.goto(B+"/notifications"); mg.wait_for_load_state("networkidle"); time.sleep(1)
    card = mg.get_by_role("region", name="Phone notifications")
    if PHASE == "nokeys":
        check("no pop-up card without keys", card.count() == 0)
    else:
        check("pop-up card shown", card.count() == 1)
        mg.goto(B+"/dashboard"); mg.wait_for_load_state("networkidle"); time.sleep(1)
        check("dashboard card shown", mg.get_by_text("Get alerts on this phone").count() == 1)
        mg.screenshot(path="/home/user/pt/dash-card.png")
        mg.get_by_role("button", name="Turn on notifications").click(); time.sleep(4)
        toasts = mg.locator("[role=status],[role=alert]").all_inner_texts()
        print("  toast after Turn on:", [t.replace("\n"," ")[:90] for t in toasts])
        mg.screenshot(path=f"/home/user/pt/turn-on-{PHASE}.png")
        if PHASE == "full":
            real = q("select count(*) from push_subscription")
            print("  real browser subscriptions saved:", real, "(0 = headless Chromium can't reach Google's push service here)")

    # devotee hands over money -> Sector Sevak is notified (bell + pop-up)
    dctx = b.new_context(viewport={"width":390,"height":844}, is_mobile=True)
    dctx.add_init_script("sessionStorage.setItem('gb-intro-seen','1')")
    dv = dctx.new_page(); dv.on("pageerror", lambda e: errs.append(str(e)[:150]))
    if PHASE == "full":
        pk, au = open("/home/user/pt/keys.txt").read().split()
        mid = q("select id from \"user\" where phone='9000000002'")
        q(f"insert into push_subscription(user_id,endpoint,p256dh,auth,device) values ('{mid}','https://localhost:4100/ok-1','{pk}','{au}','mock phone'),('{mid}','https://localhost:4100/gone-1','{pk}','{au}','old phone') on conflict do nothing")
        other = q("select id from \"user\" where phone='9000000003'")
        q(f"insert into push_subscription(user_id,endpoint,p256dh,auth) values ('{other}','https://localhost:4100/other-mgr','{pk}','{au}') on conflict do nothing")
        open("/home/user/pt/hits.log","w").close()
    n0 = int(q("select count(*) from notification n join \"user\" u on u.id=n.user_id where u.phone='9000000002'"))
    login(dv, "9000000011", "devotee123")
    dv.goto(B+"/my/money"); dv.fill("#amount","150"); dv.click("button:has-text('Submit Money')")
    dv.wait_for_timeout(4000)
    n1 = int(q("select count(*) from notification n join \"user\" u on u.id=n.user_id where u.phone='9000000002'"))
    check("money submit still works + bell notification saved", n1 == n0 + 1)
    if PHASE == "full":
        time.sleep(2)
        hits = open("/home/user/pt/hits.log").read().strip().splitlines()
        print("  mock push service got:", hits)
        check("pop-up sent to Sector Sevak's phone (encrypted aes128gcm, VAPID signed)", any('"/ok-1"' in h and "aes128gcm" in h and "vapid" in h for h in hits))
        check("no pop-up to another Dham's Sevak", not any("other-mgr" in h for h in hits))
        check("uninstalled phone (410) forgotten", q("select count(*) from push_subscription where endpoint like '%gone-1'") == "0")
        check("working phone kept + last_used set", q("select count(*) from push_subscription where endpoint like '%ok-1' and last_used_at is not null") == "1")

        # service worker shows the pop-up and opens the right page on tap
        # (headless Chromium has no real push service, so fire the same event the phone would get, inside the service worker)
        sw = mctx.service_workers[0] if mctx.service_workers else mctx.wait_for_event("serviceworker", timeout=15000)
        print("  SW:", sw.url, sw.evaluate("""() => { try { self.dispatchEvent(new PushEvent('push', { data: JSON.stringify({title:'New daily report from Govinda', body:'11 Dec · 24 books', url:'/reports'}) })); return 'dispatched'; } catch (e) { return String(e); } }"""))
        time.sleep(2)
        shown = mg.evaluate("navigator.serviceWorker.ready.then(r=>r.getNotifications()).then(n=>n.map(x=>[x.title,x.body,x.data&&x.data.url]))")
        print("  pop-ups on the phone:", shown)
        check("service worker shows the pop-up", any(s[0] == "New daily report from Govinda" and s[2] == "/reports" for s in shown))

        # logging out unsubscribes this phone
        q("delete from push_subscription where endpoint like 'https://localhost:4100/%'")
    print("page errors:", errs)
    b.close()
print("SUMMARY", PHASE, sum(ok for _, ok in res), "/", len(res))
