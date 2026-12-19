"""Browser smoke test of the fictional preview, not the live Supabase database."""
import mimetypes, os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

root=Path(os.environ.get("ERP_TEST_DIST","dist")).resolve()
def route(r):
    path=root/urlparse(r.request.url).path.removeprefix("/")
    if path.is_file() and path.is_relative_to(root):
        r.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
    else:
        r.fulfill(status=404,body="Not found")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM"), args=["--no-sandbox","--disable-gpu"])
    page=browser.new_page(viewport={"width":390,"height":850}, is_mobile=True, has_touch=True)
    errors=[]
    page.on("pageerror",lambda x: errors.append(str(x)))
    page.route("http://localhost:44555/**",route)
    page.goto("http://localhost:44555/farm-operations-preview.html")
    page.get_by_role("button",name="Open flock").click()
    expect(page.get_by_text("Good eggs on hand")).to_be_visible()
    page.get_by_text("Record a daily update").click()
    page.get_by_role("button",name="Simulate weak connection").click()
    f=page.locator("[data-layer-day]")
    f.locator("[name=eggs]").fill("75")
    f.locator("[name=rejects]").fill("3")
    f.locator("[name=grade_standard]").fill("60")
    f.locator("[name=feed_key]").select_option("layer mash")
    f.locator("[name=feed_kg]").fill("8")
    f.locator("[name=direct_cost]").fill("0")
    f.get_by_role("button",name="Save daily update").click()
    expect(page.get_by_text("Offline · 1 waiting on this device")).to_be_visible()
    expect(page.get_by_text("Daily history")).to_be_visible()
    assert page.locator("[data-layer-outbox] li").count()==1
    page.get_by_role("button",name="Restore connection").click()
    expect(page.get_by_text("Daily entries synced.")).to_be_visible()
    expect(page.get_by_text("Online · No pending flock entries")).to_be_visible()
    expect(page.locator(".lr-cards").first.get_by_text("207",exact=True)).to_be_visible()
    page.get_by_text("Record egg sale",exact=True).click()
    f=page.locator("[data-layer-sale]")
    f.locator("[name=customer]").fill("Sample buyer")
    f.locator("[name=grade]").select_option("standard")
    f.locator("[name=units]").select_option("tray")
    f.locator("[name=quantity]").fill("2")
    f.locator("[name=unit_price]").fill("400")
    f.locator("[name=paid]").fill("300")
    f.locator("[name=method]").select_option("mpesa")
    f.get_by_role("button",name="Save egg sale").click()
    expect(page.get_by_text("Sample buyer",exact=True)).to_be_visible()
    expect(page.get_by_text("KSh 500.00",exact=True)).to_be_visible()
    expect(page.locator(".lr-cards").first.locator(".card").filter(has_text="Good eggs on hand").get_by_text("147",exact=True)).to_be_visible()
    page.get_by_text("Record payment against an egg sale").click()
    f=page.locator("[data-layer-payment]")
    f.locator("[name=amount]").fill("500")
    f.get_by_role("button",name="Save payment").click()
    expect(page.get_by_text("KSh 800.00",exact=True).first).to_be_visible()
    expect(page.get_by_text("Record payment against an egg sale")).to_have_count(0)
    page.get_by_role("button",name="Farm Alerts").click()
    expect(page.get_by_text("3.2 days of feed left",exact=False)).to_be_visible()
    expect(page.get_by_text("75% vs 85% target",exact=False)).to_be_visible()
    page.get_by_role("button",name="Farm Workspaces").click()
    expect(page.get_by_text("Dedicated farm workspaces")).to_be_visible()
    assert not errors,errors
    browser.close()
print("390 px browser: offline queue -> synced daily stock -> tray sale and receipt -> alerts -> workspace summary passed")
