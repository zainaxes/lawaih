"""Pass a bundled pilot_fixture.tsx. All content is synthetic and stays in Chromium."""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    context = browser.new_context(service_workers="block")
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    unexpected = []
    def intercept(route):
        if route.request.url == "http://localhost/test":
            return route.fulfill(content_type="text/html", body='<div id="root"></div><button id="withdraw">Withdraw fixture</button>')
        unexpected.append(route.request.resource_type)
        route.abort()
    context.route("**/*", intercept)
    page.goto("http://localhost/test")
    context.set_offline(True)
    page.add_script_tag(content=Path(sys.argv[1]).read_text())
    page.get_by_text("The local pack could not be opened.").wait_for()
    page.get_by_role("button", name="Skip").click()
    page.get_by_role("button", name="Retry").click()
    page.get_by_text("Synthetic passage 5").wait_for()
    page.get_by_text("Synthetic passage 5", exact=True).click()
    page.get_by_role("button", name="Ask Guide").click()
    page.get_by_role("button", name="Remove context").wait_for()
    assert "1:5" in page.get_by_role("button", name="Remove context").inner_text()
    page.get_by_role("button", name="Close Guide").click()
    # A second document starts with the pinned public key and local database alone.
    cold = context.new_page()
    cold.goto("http://localhost/test")
    cold.evaluate("(value) => sessionStorage.setItem('synthetic-public-key', value)",
                  page.evaluate("sessionStorage.getItem('synthetic-public-key')"))
    cold.add_script_tag(content=Path(sys.argv[1]).read_text())
    cold.get_by_text("Synthetic passage 5").wait_for()
    cold.close()
    page.get_by_role("button", name="Withdraw fixture").click()
    page.get_by_text("No approved passage", exact=False).wait_for()
    assert not page.get_by_text("Synthetic passage 5").count()
    assert unexpected == [], unexpected
    print("Signed pilot install, replay rejection, tamper recovery, offline reopen, error, retry, passage, withdrawal and zero HTTP requests passed")
