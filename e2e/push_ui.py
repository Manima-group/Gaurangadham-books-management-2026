"""Turn on / test / turn off / log out, with the browser's push service faked (headless Chromium has none here)."""
import re, subprocess, time
from playwright.sync_api import sync_playwright
B="http://localhost:3000"
def q(s): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","gaurangadham","-tAc",s],capture_output=True,text=True,env={"PGPASSWORD":"postgres"}).stdout.strip()
FAKE = """
(() => {
  let sub = null;
  const mk = () => ({ endpoint: 'https://localhost:4100/ui-phone', options: {}, toJSON: () => ({ endpoint: 'https://localhost:4100/ui-phone', keys: { p256dh: 'BGw8D9SF4OR3IWBz_gp2q55Qd1mAqMHgo1ktVkwEO4Qp5xOjobmym9x4YaP0xNMo1-rKQIxf-U9pJPN82cBK7Gs', auth: 'y6Zrf5Zcg89CYe5mSb7AvA' } }), unsubscribe: async () => { sub = null; localStorage.setItem('fake-unsub', '1'); return true; } });
  PushManager.prototype.getSubscription = async function () { return sub || (localStorage.getItem('fake-sub') && !localStorage.getItem('fake-unsub') ? (sub = mk()) : null); };
  PushManager.prototype.subscribe = async function () { localStorage.setItem('fake-sub','1'); localStorage.removeItem('fake-unsub'); return (sub = mk()); };
  Object.defineProperty(Notification, 'permission', { configurable: true, get: () => localStorage.getItem('fake-perm') || 'default' });
  Notification.requestPermission = async () => { localStorage.setItem('fake-perm', 'granted'); return 'granted'; };
  sessionStorage.setItem('gb-intro-seen','1');
})();
"""
ok=[]
def check(n,c): ok.append(c); print(("PASS " if c else "FAIL ")+n)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/opt/pw-browsers/chromium")
    c=b.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True, device_scale_factor=2); c.add_init_script(FAKE)
    g=c.new_page(); errs=[]; g.on("pageerror", lambda e: errs.append(str(e)[:150]))
    g.goto(B+"/login"); g.fill("#identifier","9000000002"); g.fill("#password","manager123"); g.click("button:has-text('Log in')"); g.wait_for_url(re.compile("dashboard")); time.sleep(1.5)
    g.screenshot(path="/home/user/pt/ui-1-dashboard.png")
    g.get_by_role("button", name="Turn on notifications").click(); time.sleep(2)
    g.screenshot(path="/home/user/pt/ui-2-on.png")
    check("subscription saved for Sector Sevak", q("select count(*) from push_subscription s join \"user\" u on u.id=s.user_id where u.phone='9000000002' and s.endpoint like '%ui-phone'")=="1")
    print("  device:", q("select device from push_subscription where endpoint like '%ui-phone'"))
    g.reload(); time.sleep(1.5)
    check("dashboard card hides once on", g.get_by_text("Get alerts on this phone").count()==0)
    g.goto(B+"/notifications"); time.sleep(1.5)
    check("notifications page shows 'on'", g.get_by_text("Pop-ups are on for this phone").count()>=1)
    open("/home/user/pt/hits.log","w").close()
    g.get_by_role("button", name="Send a test").click(); time.sleep(2)
    check("test pop-up sent", "ui-phone" in open("/home/user/pt/hits.log").read())
    g.screenshot(path="/home/user/pt/ui-3-test.png")
    g.get_by_role("button", name="Turn off").click(); time.sleep(2)
    check("turn off removes it", q("select count(*) from push_subscription where endpoint like '%ui-phone'")=="0")
    g.get_by_role("button", name="Turn on notifications").click(); time.sleep(2)
    check("turned on again", q("select count(*) from push_subscription where endpoint like '%ui-phone'")=="1")
    # another person logs in on the same phone after logout: phone is unsubscribed on the login screen
    c.clear_cookies(); g.goto(B+"/login"); time.sleep(2)
    check("login screen unsubscribes this phone", g.evaluate("localStorage.getItem('fake-unsub')")=="1")
    g.screenshot(path="/home/user/pt/ui-4-notif.png")
    print("page errors:", errs)
    # Darshan-style dismiss
    b.close()
print("SUMMARY", sum(ok), "/", len(ok))
