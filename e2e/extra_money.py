# Extra money (collected above book value): admin / Sector Sevak / devotee views, Excel, sales-form hint. Local demo2 DB, port 3100.
import re, subprocess, sys
from playwright.sync_api import sync_playwright
B="http://localhost:3100"
def sql(q): return subprocess.run(["psql","-h","localhost","-U","postgres","-d","demo2","-At","-c",q],capture_output=True,text=True,env={"PGPASSWORD":"postgres","PATH":"/usr/bin:/bin"}).stdout.strip()
res=[]
def check(n,c,extra=""): res.append((n,bool(c))); print(("PASS " if c else "FAIL ")+n+(f"  [{extra}]" if not c and extra else ""))
def login(b, ph, pw):
    c=b.new_context(viewport={"width":1280,"height":900}); p=c.new_page()
    p.goto(B+"/login"); p.fill("#identifier",ph); p.fill("#password",pw); p.click("button:has-text('Log in')"); p.wait_for_url(re.compile(r"/(dashboard|welcome)")); return p
orig=sql("select id||':'||collected_paise from daily_report where id in (1,6,20) order by id").split("\n")
try:
    # Govinda (Dham1) +350 extra, Lakshmi (Dham1) -150 short, Narayana (Dham2) +100 extra
    sql("update daily_report set collected_paise=sales_paise+35000 where id=1; update daily_report set collected_paise=sales_paise-15000 where id=6; update daily_report set collected_paise=sales_paise+10000 where id=20;")
    with sync_playwright() as pw:
        b=pw.chromium.launch()
        a=login(b,"9000000001","admin123"); a.goto(B+"/money"); a.wait_for_load_state("networkidle")
        check("admin: banner shows ₹450 extra", "₹450" in a.inner_text("[data-testid=extra-banner]"), a.locator("[data-testid=extra-banner]").count())
        check("admin: total extra ₹450", a.inner_text("[data-testid=extra-total]").strip()=="₹450", a.inner_text("[data-testid=extra-total]"))
        t=a.inner_text("[data-testid=extra-by-dham]")
        check("admin: by-Dham table has both Dhams", "₹350" in t and "₹100" in t, t)
        d=a.inner_text("[data-testid=extra-by-devotee]")
        check("admin: devotee list shows Govinda ₹350, Narayana ₹100, Lakshmi short ₹150", "Govinda Sharma" in d and "Narayana Murthy" in d and "₹150" in d, d)
        check("admin: summary shows short ₹150", "₹150" in a.inner_text("[data-testid=extra-summary]"))
        a.goto(B+"/money?dham=2"); a.wait_for_load_state("networkidle")
        check("admin filtered Dham 2: only ₹100", a.inner_text("[data-testid=extra-total]").strip()=="₹100" and a.locator("[data-testid=extra-by-dham]").count()==0)
        r=a.request.get(B+"/api/export/money?format=xlsx")
        check("Excel export downloads", r.status==200 and r.body()[:2]==b"PK", r.status)
        m=login(b,"9000000002","manager123"); m.goto(B+"/money"); m.wait_for_load_state("networkidle")
        check("Sector Sevak (Dham1): ₹350 extra only, no Dham table", m.inner_text("[data-testid=extra-total]").strip()=="₹350" and m.locator("[data-testid=extra-by-dham]").count()==0)
        check("Sector Sevak: no other Dham's devotee", "Narayana" not in m.inner_text("[data-testid=extra-by-devotee]"))
        g=login(b,"9000000011","devotee123"); g.goto(B+"/my/money"); g.wait_for_load_state("networkidle")
        check("devotee: own extra ₹350 on 1 day", "₹350" in g.inner_text("[data-testid=my-extra]") and "1 day" in g.inner_text("[data-testid=my-extra]"))
        l=login(b,"9000000012","devotee123"); l.goto(B+"/my/money"); l.wait_for_load_state("networkidle")
        check("devotee short: shows short ₹150, no extra", "Short" in l.inner_text("[data-testid=my-extra]") and "Extra" not in l.inner_text("[data-testid=my-extra]"))
        s=login(b,"9000000013","devotee123"); s.goto(B+"/my/money"); s.wait_for_load_state("networkidle")
        check("devotee with no difference: no extra line", s.locator("[data-testid=my-extra]").count()==0)
        # sales form live hint
        g.goto(B+"/my/sales"); g.wait_for_load_state("networkidle")
        plus=g.locator("button:has-text('+')").first
        if plus.count(): plus.click()
        ch=g.locator("text=Change").first
        if ch.count(): ch.click()
        if g.locator("#collected").count():
            g.fill("#collected","100000")
            check("sales form: extra hint shows", g.locator("[data-testid=extra-hint]").count()==1 and "more than the book value" in g.inner_text("[data-testid=extra-hint]"), g.locator("[data-testid=extra-hint]").count())
            g.fill("#collected","0")
            check("sales form: short hint shows", "less than the book value" in g.inner_text("[data-testid=extra-hint]"))
            g.screenshot(path="/tmp/e2e/extra_form.png", full_page=False)
        else:
            check("sales form has money box", False)
        a.goto(B+"/money#extra"); a.wait_for_load_state("networkidle"); a.locator("#extra").scroll_into_view_if_needed(); a.locator("#extra").screenshot(path="/tmp/e2e/extra_card.png")
        b.close()
finally:
    for o in orig:
        i,v=o.split(":"); sql(f"update daily_report set collected_paise={v} where id={i}")
bad=[n for n,o in res if not o]; print(f"\n{len(res)-len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
