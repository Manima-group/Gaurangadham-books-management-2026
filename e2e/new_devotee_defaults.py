# New-devotee default access (Chakra Sevak setting): Dham Sales View ON / Book Availability OFF by default.
# Applies when a devotee joins by QR (approval OFF), is approved (approval ON), or is added by a Sevak.
# Runs on local demo2 DB, port 3100.
import re, subprocess, sys
from playwright.sync_api import sync_playwright
B = "http://localhost:3100"; TOK = "e2eNewDevoteeDefaultsTok01"
PH = ["9111200001", "9111200002", "9111200003", "9111200004", "9111200005"]
def sql(q): return subprocess.run(["psql", "-h", "localhost", "-U", "postgres", "-d", "demo2", "-At", "-c", q], capture_output=True, text=True, env={"PGPASSWORD": "postgres", "PATH": "/usr/bin:/bin"}).stdout.strip()
res = []
def check(name, cond): res.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name)
def flags(phone): return sql(f"select approval_status, can_distribute_books, can_view_dham_sales, can_see_availability from \"user\" where phone='{phone}'")
def register(p, name, phone):
    p.goto(f"{B}/register/{TOK}")
    p.fill("#name", name); p.fill("#phone", phone); p.fill("#password", "test123"); p.fill("#confirm", "test123")
    p.check("input[name=consent]"); p.click("button[type=submit]")
    p.wait_for_url(re.compile(r"/(dashboard|welcome)"), timeout=20000); p.wait_for_load_state("networkidle")
def login(p, phone, pw):
    p.goto(f"{B}/login"); p.fill("#identifier", phone); p.fill("#password", pw); p.click("button:has-text('Log in')")
    p.wait_for_url(re.compile(r"/(dashboard|welcome)"), timeout=20000)
def toggle(p, which):
    p.click(f"[data-testid=nda-{which}] button"); p.wait_for_timeout(2500); p.reload()

ids = ",".join(f"'{x}'" for x in PH)
sql(f"""delete from session where user_id in (select id from "user" where phone in ({ids}));
delete from account where user_id in (select id from "user" where phone in ({ids}));
delete from access_audit where user_id in (select id from "user" where phone in ({ids}));
delete from "user" where phone in ({ids}); delete from registration_attempt;
delete from registration_invite where token='{TOK}';
insert into registration_invite (token, dham_id, created_by, expires_at)
  select '{TOK}', dham_id, id, now() + interval '30 days' from "user" where phone='9000000002';
update organization set qr_needs_approval=false, new_devotee_dham_sales=true, new_devotee_availability=false;""")
before = sql("select string_agg(phone||':'||can_view_dham_sales||can_see_availability, ',' order by phone) from \"user\" where role='devotee'")

with sync_playwright() as pw:
    br = pw.chromium.launch()
    # 1. Defaults: QR join (approval OFF) -> Dham Sales ON, Availability OFF
    c = br.new_context(); p = c.new_page(); register(p, "Default One", PH[0])
    check("default: approved, distribute on, dham sales on, availability off", flags(PH[0]) == "approved|t|t|f")
    check("default: Dham Sales audit row", sql(f"select count(*) from access_audit a join \"user\" u on u.id=a.user_id where u.phone='{PH[0]}' and a.permission='dham_sales_view'") == "1")
    p.goto(f"{B}/dham-sales"); check("default: Dham Sales page opens", "/dham-sales" in p.url)
    p.goto(f"{B}/availability"); check("default: Book Availability blocked", "/availability" not in p.url)
    c.close()

    # 2. Admin sees the card and turns Book Availability ON, Dham Sales OFF
    c = br.new_context(); p = c.new_page(); login(p, "9000000001", "admin123")
    p.goto(f"{B}/people/requests")
    check("admin sees card: Dham Sales ON, Availability OFF",
          p.inner_text("[data-testid=nda-dham_sales-state]").strip() == "ON" and p.inner_text("[data-testid=nda-availability-state]").strip() == "OFF")
    toggle(p, "availability"); toggle(p, "dham_sales")
    check("admin switched: Availability ON, Dham Sales OFF", sql("select new_devotee_dham_sales||','||new_devotee_availability from organization") == "false,true")
    check("setting change logged", int(sql("select count(*) from activity_log where action like '%set new devotees to get%'") or 0) >= 2)
    c.close()
    c = br.new_context(); p = c.new_page(); register(p, "Default Two", PH[1])
    check("after switch: dham sales off, availability on", flags(PH[1]) == "approved|t|f|t")
    p.goto(f"{B}/availability"); check("after switch: Book Availability opens", "/availability" in p.url)
    p.goto(f"{B}/dham-sales"); check("after switch: Dham Sales blocked", "/dham-sales" not in p.url)
    c.close()
    check("people who already joined are unchanged", sql("select string_agg(phone||':'||can_view_dham_sales||can_see_availability, ',' order by phone) from \"user\" where role='devotee' and phone not in (" + ids + ")") == before)

    # 3. Approval ON: pending gets nothing; approval applies the defaults
    sql("update organization set qr_needs_approval=true, new_devotee_dham_sales=true, new_devotee_availability=true")
    c = br.new_context(); p = c.new_page(); register(p, "Waiting Three", PH[2])
    check("approval ON: pending has nothing", flags(PH[2]) == "pending|f|f|f")
    c.close()
    c = br.new_context(); p = c.new_page(); login(p, "9000000002", "manager123")
    p.goto(f"{B}/people/requests")
    check("manager sees card without switches", p.locator("[data-testid=new-devotee-access]").count() == 1 and p.locator("[data-testid=new-devotee-access] button").count() == 0)
    check("approve form: Dham Sales ticked by default", p.is_checked("[data-testid=grant-dhamsales]"))
    p.check(f"input[aria-label='Select Waiting Three']"); p.check("[data-testid=grant-distribute]")
    p.click("button[type=submit]:has-text('Approve'), button[type=submit]:has-text('Save'), button[type=submit]:has-text('Confirm')")
    p.wait_for_timeout(2500)
    check("approved with defaults: distribute, dham sales, availability", flags(PH[2]) == "approved|t|t|t")

    # 4. Sector Sevak adds a devotee by hand -> follows the defaults (no Availability box for Sevaks)
    sql("update organization set new_devotee_dham_sales=true, new_devotee_availability=false")
    p.goto(f"{B}/people"); p.fill("#pname", "Manual Four"); p.fill("#phone", PH[3])
    p.click("button[type=submit]:has-text('Add Devotee')"); p.wait_for_timeout(2500)
    check("Sevak-added devotee follows defaults", flags(PH[3]) == "approved|t|t|f")
    c.close()

    # 5. Admin add form: Availability box ticked when the default is ON
    sql("update organization set new_devotee_availability=true")
    c = br.new_context(); p = c.new_page(); login(p, "9000000001", "admin123")
    p.goto(f"{B}/people?role=devotee")
    box = p.locator("input[name=canSeeAvailability]")
    check("admin add form: Availability ticked by default", box.count() == 1 and box.is_checked())
    c.close()
    br.close()

sql("update organization set qr_needs_approval=false, new_devotee_dham_sales=true, new_devotee_availability=false")
bad = [n for n, ok in res if not ok]; print(f"\n{len(res) - len(bad)}/{len(res)} pass"); sys.exit(1 if bad else 0)
