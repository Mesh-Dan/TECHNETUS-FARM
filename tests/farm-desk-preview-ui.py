import mimetypes, os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

root=Path(os.environ.get("ERP_TEST_DIST","dist")).resolve()
def serve(r):
    path=root/urlparse(r.request.url).path.removeprefix("/")
    if path.is_file() and path.is_relative_to(root):
        r.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
    else:
        r.fulfill(status=404,body="Not found")

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ["CHROMIUM"],args=["--no-sandbox","--disable-gpu"])
    for width in (320,390,1280):
        page=browser.new_page(viewport={"width":width,"height":900},device_scale_factor=1)
        out=[]
        page.on("pageerror",lambda e: out.append(str(e)))
        page.route("http://localhost:44777/**",serve)
        page.goto("http://localhost:44777/farm-desk-preview.html")
        expect(page.get_by_role("heading",name="Farm Desk",exact=True)).to_be_visible()
        expect(page.locator("[data-fd-priorities]").get_by_text("Reservation TC-017")).to_be_visible()
        expect(page.locator("[data-fd-alerts]").get_by_text("3.2 days",exact=False)).to_be_visible()
        expect(page.get_by_text("Eggs in setters")).to_be_visible()
        expect(page.locator(".fd-stat").filter(has_text="Eggs in setters").get_by_text("660")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"),width
        assert page.locator(".fp-egg-art").bounding_box()["height"] < 80
        assert page.locator('#todayPriorities').bounding_box()['y'] < page.locator('.fd-stats').bounding_box()['y']
        expect(page.get_by_role("heading",name="Farm pulse")).to_be_visible()
        expect(page.locator(".fp-hatch .fp-key").get_by_text("200",exact=True)).to_be_visible()
        if width < 720:
            expect(page.locator(".fp-sales")).to_be_hidden()
            page.get_by_role("button",name="Sales",exact=True).click()
            expect(page.locator(".fp-sales")).to_be_visible()
            expect(page.locator(".fp-hatch")).to_be_hidden()
        expect(page.get_by_role("img",name="Seven daily sales totals",exact=False)).to_be_visible()
        page.get_by_text("Daily values",exact=True).click()
        expect(page.locator(".fp-values tbody tr")).to_have_count(7)
        page.get_by_text("Daily values",exact=True).click()
        if width < 720:page.get_by_role("button",name="Hatchery",exact=True).click()
        if width in (390,1280):page.screenshot(path=f"/tmp/farmpulse-{width}.png",full_page=True,animations="disabled")
        page.get_by_role("button",name="Hatchery Transfers & hatch results").click()
        expect(page.get_by_role("heading",name="Hatchery",exact=True)).to_be_visible()
        page.get_by_role("button",name="Back to Farm Desk").click()
        page.get_by_text("Open hatch register").click()
        expect(page.get_by_role("cell",name="Hatcher B")).to_be_visible()
        page.get_by_role("button",name="Try staff view").click()
        expect(page.get_by_text("Sales register this month")).to_have_count(0)
        expect(page.locator(".fp-sales")).to_have_count(0)
        expect(page.get_by_text("Reservation TC-017")).to_have_count(0)
        expect(page.get_by_role("button",name="Download backup")).to_have_count(0)
        expect(page.get_by_text("Investor repayment reminders")).to_have_count(0)
        expect(page.get_by_text("Eggs in setters")).to_be_visible()
        assert not out,out
        page.close()
    browser.close()
print("Mobile and desktop preview: priorities and forecast, working shortcuts, hatch register, role privacy, no overflow")
