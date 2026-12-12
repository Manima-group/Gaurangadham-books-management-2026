# WhatsApp webhook: signed replies + statuses saved, bad signature refused, auto-reply once per day, mute, inbox UI. Local demo2, port 3100,
# server started with WHATSAPP_APP_SECRET=testsecret WHATSAPP_VERIFY_TOKEN=vt123 WHATSAPP_PHONE_NUMBER_ID=111.
import hmac, hashlib, json, re, subprocess, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
B="http://localhost:3100"; SECRET=b"testsecret"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c,x=""): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n+(f"  [{x}]" if not c and x!="" else ""))
def post(payload, sign=True):
    body=json.dumps(payload).encode()
    h={"Content-Type":"application/json"}
    if sign: h["X-Hub-Signature-256"]="sha256="+hmac.new(SECRET, body, hashlib.sha256).hexdigest()
    req=urllib.request.Request(B+"/api/whatsapp/webhook", data=body, headers=h, method="POST")
    try: return urllib.request.urlopen(req).status
    except urllib.error.HTTPError as e: return e.code
def msg(mid, frm, text, pid="111"):
    return {"entry":[{"changes":[{"field":"messages","value":{"metadata":{"phone_number_id":pid},"contacts":[{"wa_id":frm,"profile":{"name":"WA Name"}}],
        "messages":[{"id":mid,"from":frm,"timestamp":str(int(time.time())),"type":"text","text":{"body":text}}]}}]}]}
def status(mid, st):
    return {"entry":[{"changes":[{"field":"messages","value":{"metadata":{"phone_number_id":"111"},"statuses":[{"id":mid,"status":st,"timestamp":str(int(time.time()))}]}}]}]}
sql("delete from whatsapp_inbox; delete from whatsapp_contact; update whatsapp_settings set auto_reply_on=false;")
gov=sql("select id from \"user\" where phone='9000000011'")
sql("insert into whatsapp_settings(id) values (1) on conflict do nothing")
sql(f"delete from whatsapp_recipient where user_id='{gov}'")
sql(f"insert into whatsapp_recipient(user_id,is_active,added_by,last_sent_at,last_result,last_message_id,last_status,last_status_at) values ('{gov}',true,'{gov}',now(),'ok','wamid.REP1','sent',now())")

check("unsigned post refused (401)", post(msg("wamid.U1","919000000011","fake"), sign=False)==401)
check("nothing saved from unsigned", sql("select count(*) from whatsapp_inbox")=="0")
check("signed reply accepted", post(msg("wamid.M1","919000000011","Hare Krishna, got it"))==200)
check("reply saved and linked to Govinda", sql("select coalesce(user_id,'')||'|'||body from whatsapp_inbox where wa_message_id='wamid.M1'")==f"{gov}|Hare Krishna, got it")
post(msg("wamid.M1","919000000011","Hare Krishna, got it"))
check("same message twice saved once", sql("select count(*) from whatsapp_inbox where wa_message_id='wamid.M1'")=="1")
post(msg("wamid.OTHER","919000000011","other number id", pid="999"))
check("message for another phone number id ignored", sql("select count(*) from whatsapp_inbox where wa_message_id='wamid.OTHER'")=="0")
post(msg("wamid.M2","917777777777","Who is this?"))
check("unknown number saved with WhatsApp name", sql("select coalesce(user_id,'none')||'|'||profile_name from whatsapp_inbox where wa_message_id='wamid.M2'")=="none|WA Name")

# statuses
post(status("wamid.REP1","delivered")); check("status → delivered", sql(f"select last_status from whatsapp_recipient where user_id='{gov}'")=="delivered")
post(status("wamid.REP1","read")); post(status("wamid.REP1","delivered"))
check("late 'delivered' after 'read' does not step back", sql(f"select last_status from whatsapp_recipient where user_id='{gov}'")=="read")

# auto-reply: off → no claim; on → claimed once per 24h; muted → none
check("auto-reply OFF: no reply time set", sql("select count(*) from whatsapp_contact where last_auto_reply_at is not null")=="0")
sql("update whatsapp_settings set auto_reply_on=true")
post(msg("wamid.M3","919000000011","again"))
t1=sql("select last_auto_reply_at from whatsapp_contact where phone='919000000011'")
check("auto-reply ON: first reply claims an answer", t1!="")
for i in range(5): post(msg(f"wamid.LOOP{i}","919000000011",f"loop {i}"))
check("5 more replies within 24h: no second answer (no loop)", sql("select last_auto_reply_at from whatsapp_contact where phone='919000000011'")==t1)
sql("update whatsapp_contact set last_auto_reply_at=now()-interval '25 hours' where phone='919000000011'")
post(msg("wamid.M4","919000000011","next day"))
check("after 24h: answers again", sql("select last_auto_reply_at > now()-interval '1 minute' from whatsapp_contact where phone='919000000011'")=="t")

with sync_playwright() as pw:
    b=pw.chromium.launch(); a=b.new_page(viewport={"width":1280,"height":900})
    a.goto(B+"/login"); a.fill("#identifier","9000000001"); a.fill("#password","admin123"); a.click("button:has-text('Log in')"); a.wait_for_url(re.compile("/(dashboard|welcome)"))
    a.goto(B+"/whatsapp-report"); a.wait_for_load_state("networkidle")
    body=a.inner_text("main")
    check("Replies card shows messages", a.locator("[data-testid=wa-reply]").count()>=8 and "Hare Krishna, got it" in body)
    check("Replies title counts new", re.search(r"Replies \(\d+ new\)", body) is not None)
    check("Govinda row shows 👁 Read", "Read" in a.locator("[data-testid=wa-status]").first.inner_text())
    row=a.locator("[data-testid=wa-reply]").filter(has_text="Who is this?").first
    row.locator("[data-testid=wa-mute]").click(); a.wait_for_timeout(2500)
    check("Mute saved", sql("select is_muted from whatsapp_contact where phone='917777777777'")=="t")
    sql("update whatsapp_contact set last_auto_reply_at=null where phone='917777777777'")
    post(msg("wamid.M5","917777777777","still there?"))
    check("muted number gets no auto-reply", sql("select coalesce(last_auto_reply_at::text,'none') from whatsapp_contact where phone='917777777777'")=="none")
    a.goto(B+"/whatsapp-report"); a.wait_for_load_state("networkidle")
    a.click("button:has-text('Mark all as seen')"); a.wait_for_timeout(2500)
    check("Mark all as seen", sql("select count(*) from whatsapp_inbox where seen_at is null")=="0")
    a.select_option("#autoReplyOn","off"); a.click("button:has-text('Save auto-reply')"); a.wait_for_timeout(2500)
    check("auto-reply switched OFF from page", sql("select auto_reply_on from whatsapp_settings where id=1")=="f")
    a.goto(B+"/whatsapp-report"); a.wait_for_load_state("networkidle")
    a.screenshot(path="/tmp/e2e/wa_inbox.png", full_page=True)
    # Sector Sevak can't open the page
    m=b.new_page(); m.goto(B+"/login"); m.fill("#identifier","9000000002"); m.fill("#password","manager123"); m.click("button:has-text('Log in')"); m.wait_for_url(re.compile("/(dashboard|welcome)"))
    m.goto(B+"/whatsapp-report"); check("Sector Sevak can't see replies", "Hare Krishna, got it" not in m.content())
    b.close()
sql(f"delete from whatsapp_inbox; delete from whatsapp_contact; delete from whatsapp_recipient where user_id='{gov}'")
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
