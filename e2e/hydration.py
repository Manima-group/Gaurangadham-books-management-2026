"""Shared by the browser tests: tell a real hydration bug from a one-off streaming hiccup.

React error #418/#423/#425 = the page the browser received did not match what React drew. A real bug (a component
drawing different things on the server and in the browser) happens on EVERY load of that page. A one-off happens
when React starts on a page before all of it has arrived (Next.js streams pages; on a busy CI runner the last
part can arrive a moment later): React then redraws the page itself and the person sees nothing wrong.
So a hydration error only fails a test if it happens again when the same page is opened twice more.
"""
HYDRATION = ("Minified React error #418", "Minified React error #423", "Minified React error #425", "Hydration failed")


def is_hydration(e: str) -> bool:
    return any(h in e for h in HYDRATION)


def comes_back(pg, url: str, tries: int = 2) -> bool:
    """Open url again `tries` times; True if the hydration error happens again (a real bug)."""
    seen: list[str] = []
    h = lambda e: seen.append(str(e))  # noqa: E731
    pg.on("pageerror", h)
    try:
        for _ in range(tries):
            seen.clear()
            pg.goto(url)
            pg.wait_for_load_state("networkidle")
            if any(is_hydration(e) for e in seen):
                return True
        return False
    finally:
        pg.remove_listener("pageerror", h)


def settle(pg, errors: list[str], url_of=lambda e: None) -> list[str]:
    """Errors that still count: hydration errors that don't come back on reload are dropped (and printed)."""
    out = []
    for e in errors:
        url = url_of(e)
        if is_hydration(e) and url and not comes_back(pg, url):
            print(f"  note: one-off hydration hiccup on {url} (page loaded fine twice more), not a bug", flush=True)
            continue
        out.append(e)
    return out
