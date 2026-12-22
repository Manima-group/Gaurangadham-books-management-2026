"""
Help chat (Grantha Sahayak) end-to-end check, every role, phone and computer.

- The Help button shows (animated, with a welcome bubble the first time) and opens the chat.
- Quick topics, typed questions (mixed spelling), yes/no guides and live numbers work.
- Data protection: each role's live numbers and downloads are refused for other roles (server side).
- "Ask my Sector Sevak" reaches the Sector Sevak as a notification.
- Help insights (Chakra Sevak) shows totals only.

Run against a demo database: BASE_URL=http://localhost:3000 python3 e2e/help_chat.py
Screenshots: SHOTS=/some/folder (optional).
"""
import json
import os
import sys

from hydration import settle
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://localhost:3000")
SHOTS = os.environ.get("SHOTS")
CHROME = os.environ.get("CHROME_PATH")
ROLES = {
    "Chakra Sevak": ("9000000001", "admin123"),
    "Sector Sevak": ("9000000002", "manager123"),
    "Devotee": ("9000000011", "devotee123"),
    "Contact Sevak": ("9000000031", "contact123"),
}
PHONE = {"viewport": {"width": 390, "height": 844}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True}
DESK = {"viewport": {"width": 1366, "height": 900}}
failures: list[str] = []


def fail(msg: str):
    failures.append(msg)
    print("FAIL", msg)


def check(cond, msg):
    if not cond:
        fail(msg)
    return cond


def login(ctx, phone, password):
    pg = ctx.new_page()
    pg.set_default_timeout(20000)
    errors: list[str] = []
    pg.on("pageerror", lambda e: errors.append(f"{str(e)[:160]} @ {pg.url}"))
    pg.on("response", lambda r: r.status >= 500 and r.url.startswith(BASE) and errors.append(f"HTTP {r.status} {r.url[len(BASE):]}"))
    pg.goto(BASE + "/login")
    pg.fill("#identifier", phone)
    pg.fill("#password", password)
    pg.click("button:has-text('Log in')")
    pg.wait_for_url(lambda u: "/login" not in u)
    pg.wait_for_load_state("networkidle")
    if "/welcome" in pg.url:  # first login on a fresh seed: skip the tour like a person would
        pg.click("button:has-text('Skip the tour')")
        pg.wait_for_url(lambda u: "/welcome" not in u)
        pg.wait_for_load_state("networkidle")
    return pg, errors


def shot(pg, name, sheet=False):
    if not SHOTS:
        return
    os.makedirs(SHOTS, exist_ok=True)
    pg.wait_for_timeout(400)
    if sheet and pg.locator("section[role=dialog]").count():
        pg.locator("section[role=dialog]").screenshot(path=f"{SHOTS}/{name}.png")
    else:
        pg.screenshot(path=f"{SHOTS}/{name}.png")


def api(pg, path, method="GET", body=None):
    return pg.evaluate(
        """async ([path, method, body]) => {
            const r = await fetch(path, { method, headers: body ? {'Content-Type':'application/json'} : {}, body: body ? JSON.stringify(body) : undefined });
            const ct = r.headers.get('content-type') || '';
            let head = '';
            if (ct.includes('json')) head = JSON.stringify(await r.json()); else head = String.fromCharCode(...new Uint8Array((await r.arrayBuffer()).slice(0, 5)));
            return { status: r.status, head };
        }""",
        [path, method, body],
    )


def open_chat(pg, who):
    pg.goto(BASE + "/dashboard")
    pg.wait_for_load_state("networkidle")
    fab = pg.locator("[data-testid=help-fab]")
    if not check(fab.count() == 1, f"{who}: Help button shows"):
        return False
    fab.click(force=True)  # it gently floats, so it is never "stable"
    return check(pg.locator("section[role=dialog][aria-label='Help chat']").is_visible(), f"{who}: chat opens")


FAKE_SPEECH = """
window.__said = [];
const fake = { speaking: false, pending: false, paused: false, onvoiceschanged: null,
  getVoices: () => [], cancel() {}, pause() {}, resume() {},
  addEventListener() {}, removeEventListener() {},
  speak(u) { window.__said.push(u.text); setTimeout(() => u.onend && u.onend(new Event("end")), 20); } };
Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
"""


def read_aloud_all(pg, who):
    """The user heard only the first sentence on Android. Listen must read every sentence, in order."""
    pg.evaluate(FAKE_SPEECH)
    btn = pg.get_by_role("button", name="Listen").last
    btn.click()
    pg.wait_for_timeout(1500)
    said = pg.evaluate("window.__said")
    check(len(said) == 3 and said[-1].startswith("What can I do"), f"{who}: Listen reads every sentence, not only the first ({said})")
    check(all(x.strip() for x in said), f"{who}: no empty sentences read ({said})")


def ask(pg, text, wait_text=None):
    pg.fill("input[aria-label='Type your question']", text)
    pg.locator("form button[aria-label=Ask]").click()
    if wait_text:
        try:
            pg.get_by_text(wait_text).last.wait_for(timeout=8000)
        except Exception:  # noqa: BLE001
            fail(f'"{text}": expected "{wait_text}"')
    pg.wait_for_timeout(500)


CATEGORIES = ["How to do things", "My numbers", "Fix a problem", "Download PDF / Excel", "More advanced", "What does it mean?", "Contact for help"]


def categories_in_view(pg, who):
    """Tap each category on the chat home: its intro line and first choice must be on screen, not below the fold."""
    log = pg.locator("section[role=dialog] [aria-live=polite]")
    for label in CATEGORIES:
        pg.locator("section[role=dialog] button[aria-label='Start again']").click()  # back to the chat home
        pg.wait_for_timeout(300)
        chip = pg.locator(f"section[role=dialog] button:has-text(\"{label}\")").last
        if chip.count() == 0:
            continue
        chip.click()
        pg.wait_for_timeout(700)  # smooth scroll
        box = log.bounding_box()
        bubbles = pg.locator("section[role=dialog] .help-msg")
        intro = bubbles.nth(bubbles.count() - 2)  # bot intro, then the list
        lst = bubbles.last.locator("button").first
        ok = True
        for el in (intro, lst):
            b = el.bounding_box()
            ok = ok and b is not None and b["y"] >= box["y"] - 2 and b["y"] + min(b["height"], 40) <= box["y"] + box["height"] + 2
        check(ok, f"{who}: '{label}' reply is in view")


def chat_text(pg):
    return pg.locator("section[role=dialog]").inner_text()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))
        for form, opts in (("phone", PHONE), ("desktop", DESK)):
            # ---------- Devotee ----------
            ctx = browser.new_context(**opts)
            pg, errors = login(ctx, *ROLES["Devotee"])
            pg.goto(BASE + "/dashboard")
            pg.wait_for_load_state("networkidle")
            try:
                pg.locator(".help-bubble").wait_for(timeout=6000)
            except Exception:  # noqa: BLE001
                fail(f"Devotee {form}: welcome bubble shows the first time")
            shot(pg, f"01-devotee-help-button-{form}")
            if open_chat(pg, f"Devotee {form}"):
                categories_in_view(pg, f"Devotee {form}")
                txt = chat_text(pg)
                check("Hare Krishna" in txt and "For this page" in txt, f"Devotee {form}: greeting + page topics")
                shot(pg, f"02-devotee-chat-home-{form}", sheet=form == "desktop")
                ask(pg, "how much paisa i have to give", "Live from the app")
                check("Still to submit" in chat_text(pg), f"Devotee {form}: money live answer")
                shot(pg, f"03-devotee-live-money-{form}", sheet=form == "desktop")
                ask(pg, "పుస్తకాలు enni unnayi", "Books with you")
                ask(pg, "how many books does Ramesh Prabhu have", "I can only show your own")
                shot(pg, f"04-devotee-data-protection-{form}", sheet=form == "desktop")
                ask(pg, "my book count wrong", "Did you enter all of today")
                pg.locator("section[role=dialog] button:has-text('Yes')").last.click()
                pg.get_by_text("Changes Required").last.wait_for()
                pg.locator("section[role=dialog] button:has-text('No')").last.click()
                pg.get_by_text("give or take books").last.wait_for()
                shot(pg, f"05-devotee-guided-flow-{form}", sheet=form == "desktop")
                ask(pg, "download my sales", "Pick a format")
                shot(pg, f"06-devotee-download-{form}", sheet=form == "desktop")
                ask(pg, "xyz flibber zork", "I don't have an answer")
                check("Contact Manima" in chat_text(pg), f"Devotee {form}: not understood offers Contact Manima")
                pg.locator("section[role=dialog] button:has-text('Contact Manima')").last.click()
                pg.get_by_text("Manima AI-Tech Solutions").last.wait_for()
                hrefs = pg.locator("section[role=dialog] a").evaluate_all("els => els.map(e => e.getAttribute('href'))")
                for num in ("919666750500", "919391267369"):
                    check(any(h and "wa.me/" + num in h for h in hrefs), f"Devotee {form}: WhatsApp link for {num}")
                    check(any(h == "tel:+" + num for h in hrefs), f"Devotee {form}: Call link for {num}")
                shot(pg, f"07-devotee-contact-manima-{form}", sheet=form == "desktop")
                # typing suggestions
                pg.fill("input[aria-label='Type your question']", "submi")
                check(pg.locator("[role=listbox] [role=option]").count() > 0, f"Devotee {form}: suggestions while typing")
                shot(pg, f"08-devotee-suggestions-{form}", sheet=form == "desktop")
                pg.keyboard.press("Escape")
                check(pg.locator("section[role=dialog]").count() == 1, f"Devotee {form}: Escape closes suggestions first, not the chat")
            # server-side protection (devotee)
            check(api(pg, "/api/help?live=books")["status"] == 200, "devotee live books 200")
            for k in ("waiting", "notIn", "noRep", "regs", "top", "contacts", "nope"):
                check(api(pg, f"/api/help?live={k}")["status"] == 403, f"devotee live {k} refused")
            r = api(pg, "/api/export/my-sales?format=pdf")
            check(r["status"] == 200 and r["head"] == "%PDF-", f"devotee my-sales PDF ({r})")
            r = api(pg, "/api/export/my-books?format=xlsx")
            check(r["status"] == 200 and r["head"].startswith("PK"), f"devotee my-books Excel ({r})")
            check(api(pg, "/api/export/reports?format=pdf")["status"] == 403, "devotee Dham reports export still refused")
            if form == "phone":
                r = api(pg, "/api/help", "POST", {"ask": "Help chat test: please ignore"})
                check(r["status"] == 200, f"devotee ask Sector Sevak ({r})")
            errors[:] = settle(pg, errors, lambda e: e.rsplit(" @ ", 1)[-1] if " @ " in e else None)
            check(not errors, f"Devotee {form}: no page errors {errors}")
            ctx.close()

            # ---------- Sector Sevak ----------
            ctx = browser.new_context(**opts)
            pg, errors = login(ctx, *ROLES["Sector Sevak"])
            if open_chat(pg, f"Sector Sevak {form}"):
                categories_in_view(pg, f"Sector Sevak {form}")
                ask(pg, "reports waiting", "Reports to review")
                shot(pg, f"09-sector-live-waiting-{form}", sheet=form == "desktop")
                ask(pg, "all dhams sales", "own Dham")
                ask(pg, "devotee ki books dena", "give books to a devotee")
            for k in ("books", "due", "noRep", "regs", "contacts"):
                check(api(pg, f"/api/help?live={k}")["status"] == 403, f"sector live {k} refused")
            for k in ("waiting", "notIn", "onway", "dham"):
                check(api(pg, f"/api/help?live={k}")["status"] == 200, f"sector live {k} ok")
            check(api(pg, "/api/export/my-sales?format=pdf")["status"] == 403, "sector my-sales refused")
            if form == "phone":
                pg.goto(BASE + "/notifications")
                pg.wait_for_load_state("networkidle")
                check(pg.get_by_text("Help request from").count() > 0, "Sector Sevak got the help request")
            errors[:] = settle(pg, errors, lambda e: e.rsplit(" @ ", 1)[-1] if " @ " in e else None)
            check(not errors, f"Sector {form}: no page errors {errors}")
            ctx.close()

            # ---------- Contact Sevak ----------
            ctx = browser.new_context(**opts)
            pg, errors = login(ctx, *ROLES["Contact Sevak"])
            if open_chat(pg, f"Contact Sevak {form}"):
                categories_in_view(pg, f"Contact Sevak {form}")
                ask(pg, "how many contacts", "Added today")
                ask(pg, "books sold", "Contact Sevak")
            for k in ("books", "waiting", "noRep"):
                check(api(pg, f"/api/help?live={k}")["status"] == 403, f"contact live {k} refused")
            check(api(pg, "/api/export/my-books?format=pdf")["status"] == 403, "contact my-books refused")
            check(api(pg, "/api/help", "POST", {"ask": "hello there"})["status"] == 403, "contact can't use ask")
            errors[:] = settle(pg, errors, lambda e: e.rsplit(" @ ", 1)[-1] if " @ " in e else None)
            check(not errors, f"Contact {form}: no page errors {errors}")
            ctx.close()

            # ---------- Chakra Sevak ----------
            ctx = browser.new_context(**opts)
            pg, errors = login(ctx, *ROLES["Chakra Sevak"])
            if open_chat(pg, f"Chakra Sevak {form}"):
                categories_in_view(pg, f"Chakra Sevak {form}")
                ask(pg, "dhams not reported", "Dhams with no report yet")
                ask(pg, "how many left in central", "Left in Central")
                shot(pg, f"10-chakra-live-{form}", sheet=form == "desktop")
                # bug 2026-12-21: "Sales" answered Notifications; no suggestions while typing
                pg.fill("input[aria-label='Type your question']", "sal")
                check(pg.locator("[role=listbox] [role=option]:has-text(\"Today's sales in all Dhams\")").count() == 1, f"Chakra {form}: typing 'sal' suggests today's sales")
                shot(pg, f"12-chakra-suggestions-{form}", sheet=form == "desktop")
                pg.fill("input[aria-label='Type your question']", "")
                before = pg.locator("section[role=dialog] a:has-text('Open Notifications')").count()
                ask(pg, "Sales", "Today's sales in all Dhams")
                check(pg.locator("section[role=dialog] a:has-text('Open Notifications')").count() == before, f"Chakra {form}: 'Sales' does not answer Notifications")
                pg.locator("section[role=dialog] button:has-text(\"Today's sales in all Dhams\")").last.click()
                pg.get_by_text("All Dhams today").last.wait_for(timeout=8000)
                ask(pg, "are you able to understand my questions", "I answer questions about this app")
                # small talk (2026-12-22): a short friendly line, no "Did this help?", no contact card
                helps = pg.locator("section[role=dialog] :text('Did this help?')").count()
                misses = pg.locator("section[role=dialog] :text(\"I don't have an answer\")").count()
                ask(pg, "okay got it thank you", "Happy to help")
                ask(pg, "Okay", "If you need anything else")
                ask(pg, "ok bye", "I'm here whenever you need me")
                ask(pg, "H,i", "How can I help you today")
                ask(pg, "namaskaram", "How can I help you today")
                ask(pg, "how are you?", "I'm doing well")
                read_aloud_all(pg, f"Chakra {form}")
                ask(pg, "who r u?", "the help guide inside this app")
                ask(pg, "not correct", "Sorry, I didn't get that right")
                check(pg.locator("section[role=dialog] :text('Did this help?')").count() == helps, f"Chakra {form}: small talk adds no 'Did this help?'")
                check(pg.locator("section[role=dialog] :text(\"I don't have an answer\")").count() == misses, f"Chakra {form}: small talk is never 'not understood'")
                ask(pg, "ok today sales", "All Dhams today")
                shot(pg, f"13-chakra-sales-{form}", sheet=form == "desktop")
            for k in ("books", "waiting", "contacts"):
                check(api(pg, f"/api/help?live={k}")["status"] == 403, f"chakra live {k} refused")
            pg.goto(BASE + "/help-insights")
            pg.wait_for_load_state("networkidle")
            check("Help insights" in pg.inner_text("main"), "help insights page opens")
            # the Help button must never cover the end of a page (2026-12-21: it hid a number on this page)
            for path in ("/help-insights", "/dashboard", "/reports", "/money"):
                pg.goto(BASE + path)
                pg.wait_for_load_state("networkidle")
                pg.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
                pg.wait_for_timeout(2200)
                fab = pg.locator("[data-testid=help-fab]").bounding_box()
                # where the page's content ends: the bottom of <main> minus its bottom padding
                last = pg.evaluate("""() => { const m = document.querySelector('main');
                    return m.getBoundingClientRect().bottom - parseFloat(getComputedStyle(m).paddingBottom); }""")
                check(fab is not None and last <= fab["y"] + 1, f"Chakra {form} {path}: page end clears the Help button (content bottom {last:.0f}, button top {fab and fab['y']:.0f})")
            pg.goto(BASE + "/dashboard")
            pg.wait_for_load_state("networkidle")
            pg.mouse.wheel(0, 400)
            pg.wait_for_timeout(400)
            check(pg.locator("[data-testid=help-fab][data-compact]").count() == 1, f"Chakra {form}: Help button shrinks while scrolling down")
            pg.goto(BASE + "/help-insights")
            pg.wait_for_load_state("networkidle")
            shot(pg, f"11-chakra-help-insights-{form}")
            errors[:] = settle(pg, errors, lambda e: e.rsplit(" @ ", 1)[-1] if " @ " in e else None)
            check(not errors, f"Chakra {form}: no page errors {errors}")
            ctx.close()
        browser.close()
    print(json.dumps({"failures": len(failures)}))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
