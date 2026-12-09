"""Check a local Expo export. Every HTTP request is intercepted before delivery."""
import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("export", type=Path)
parser.add_argument("--release", action="store_true")
args = parser.parse_args()
root = args.export.resolve()
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    context = browser.new_context(service_workers="block")
    context.route_web_socket("**/*", lambda socket: None)
    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname != "localhost":
            return route.abort()
        path = (root / url.path.lstrip("/")).resolve()
        if not path.is_relative_to(root):
            return route.abort()
        if path.is_file():
            return route.fulfill(path=path)
        if route.request.is_navigation_request():
            return route.fulfill(path=root / "index.html")
        return route.fulfill(json=[])
    context.route("**/*", serve)
    page = context.new_page()
    page.on("pageerror", lambda error: print(str(error)[:250]))
    page.goto("http://localhost/explore")
    entry = page.get_by_role("button", name="Open Tadabbur")
    if args.release:
        page.get_by_role("heading", name="Explore", exact=True).first.wait_for()
        assert entry.count() == 0
        page.goto("http://localhost/tadabbur/1/5")
        page.get_by_text("404", exact=False).first.wait_for()
        assert page.get_by_role("heading", name="Ayah 1:5").count() == 0
    else:
        page.get_by_role("dialog", name="Lawaih Onboarding").get_by_role("button", name="Skip", exact=True).click()
        entry.click(timeout=12000)
        page.get_by_role("button", name="Skip", exact=True).click()
        studio = page.get_by_role("region", name="Tadabbur", exact=True)
        studio.get_by_role("button", name="Light", exact=True).click()
        for space in ("Hadith", "Masail"):
            studio.get_by_role("button", name=space, exact=True).click()
            studio.get_by_role("textbox", name="Search " + space).fill("synthetic")
            studio.get_by_text("No results").wait_for()
        studio.get_by_role("button", name="Guide", exact=True).click()
        studio.get_by_role("textbox", name="Message Guide").wait_for()
        studio.get_by_role("button", name="Quran", exact=True).click()
        studio.get_by_role("button", name="Toggle Lawaih Guide").click()
        studio.get_by_role("textbox", name="Message Guide").fill("synthetic test")
        studio.get_by_role("button", name="Send").click()
        studio.get_by_text("Guide unavailable.", exact=False).wait_for()
        page.reload()
        studio.get_by_text("No approved passage", exact=False).wait_for()
        assert studio.get_by_role("button", name="Dark", exact=True).is_visible()
        assert not studio.get_by_role("dialog").count()
    print("Guest host route passed", "release" if args.release else "preview")
