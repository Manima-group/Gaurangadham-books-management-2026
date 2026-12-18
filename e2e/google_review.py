"""Google review link on the feedback Thank-you screen.
Run against a local server on :3100 (demo data) with feedback ON.
MODE=on  -> server started with GOOGLE_REVIEW_URL set: button shows for ratings 1..5, opens Google in a new tab.
MODE=off -> server started without it: button hidden, feedback still saves."""
import os, re, subprocess
from playwright.sync_api import sync_playwright
B = "http://localhost:3100"; MODE = os.environ.get("MODE", "on")
URL = "https://g.page/r/CQ6S7dd3B92FECE/review"
USERS = [("9000000011", "devotee123"), ("9000000012", "devotee123"), ("9000000013", "devotee123"), ("9000000014", "devotee123"), ("9000000021", "devotee123")]
fails = 0
def check(name, ok, extra=""):
    global fails
    print(("PASS " if ok else "FAIL ") + name, extra if not ok else ""); fails += (not ok)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)
    users = USERS if MODE == "on" else USERS[:1]
    for i, (ph, pw) in enumerate(users):
        rating = i + 1
        pg = b.new_page(viewport={"width": 390, "height": 844})
        pg.goto(B + "/login"); pg.fill("#identifier", ph); pg.fill("#password", pw); pg.click("button:has-text('Log in')")
        pg.wait_for_url(re.compile("/(dashboard|welcome)")); pg.wait_for_load_state("networkidle")
        pg.locator("button[aria-label='Open menu']").click(); pg.locator("button:has-text('Log out'):visible").first.click()
        pg.wait_for_selector("[data-testid=feedback-dialog]")
        pg.click(f"[data-testid=star-{rating}]")
        if rating % 2: pg.check("[data-testid=fb-anon]")
        pg.click("[data-testid=fb-submit]"); pg.wait_for_selector("[data-testid=feedback-thanks]")
        link = pg.locator("[data-testid=google-review-link]")
        if MODE == "on":
            check(f"{rating}★ shows Google button", link.count() == 1)
            check(f"{rating}★ link target", link.get_attribute("href") == URL and link.get_attribute("target") == "_blank" and "noopener" in (link.get_attribute("rel") or ""))
            if rating == 1:
                # Catch the navigation so the test needs no internet; nothing is sent to Google.
                hits = []
                pg.context.route("https://g.page/**", lambda r: (hits.append(r.request.url), r.fulfill(status=200, body="stub")))
                with pg.context.expect_page() as np: link.click()
                np.value.wait_for_load_state()
                check("tap opens the configured Google URL in a new tab", np.value.url == URL and hits == [URL], f"{np.value.url} {hits}")
                np.value.close()
        else:
            check("no URL -> button hidden", link.count() == 0)
            check("no URL -> thank-you still shown", pg.locator("text=Thank you!").count() == 1)
        pg.close()
    b.close()
print("FAILED" if fails else "ALL PASSED", fails)
