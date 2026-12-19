"""Production entry point test with mocked authentication and no external traffic."""
import mimetypes, os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
root=Path("dist").resolve()
def serve(r):
    url=urlparse(r.request.url)
    if url.hostname!="localhost":return r.abort()
    path=root/(url.path.removeprefix("/") or "index.html")
    if path.is_file() and path.is_relative_to(root):return r.fulfill(body=path.read_bytes(),content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
    r.fulfill(status=404,body="Not found")
MOCK=r"""
window.TECHNESTUS_TEST_LAYERS=true;
window.TECHNESTUS_TEST_FEEDING=true;
window.TECHNESTUS_TEST_FARM_STOCK=true;
window.supabase={createClient:()=>({
 auth:{signInWithPassword:async()=>({data:{user:{id:'test-account-1',email:'demo@example.invalid'}}}),signOut:async()=>({error:null})},
 from(table){const api={select:()=>api,eq:()=>api,in:()=>api,order:()=>api,
 range:async()=>({data:[]}),single:async()=>({data:{active:true,role:'super_admin',full_name:'Demo Owner',permissions:{}}})};return api;},
 rpc:async(name)=>({data:name==='technestus_reservations_read'?{stock:[],bookings:[]}:
  name==='technestus_farm_alerts_read'?{today:'2026-12-19',feeds:[],flocks:[]}:name==='technestus_layers_read'?{today:'2026-12-19',flocks:[],hatches:[],outside:[]}:null})
})};
"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ["CHROMIUM"],args=["--no-sandbox","--disable-gpu"])
    page=b.new_page(viewport={"width":390,"height":850},service_workers="block")
    logs=[]
    page.on("pageerror",lambda e: logs.append(str(e)))
    page.add_init_script(MOCK)
    page.route("**/*",serve)
    page.goto("http://localhost:44777/")
    expect(page.get_by_role("heading",name="Farm Desk",exact=True)).to_have_count(0)
    form=page.locator("#loginForm")
    for key,value in [("email","demo@example.invalid"),("password","DemoOnly-Password")]:
        field=form.locator(f"[name={key}]")
        field.click()
        field.fill(value)
    form.locator('button[type=submit]').click()
    expect(page.get_by_role("heading",name="Farm Desk",exact=True)).to_be_visible()
    expect(page.get_by_text("Welcome, Demo.")).to_be_visible()
    expect(page.locator("[data-fd-priorities] #todayPriorities")).to_be_visible()
    expect(page.locator("[data-fd-alerts] #tfa-dashboard")).to_be_visible()
    page.get_by_role("button",name="Layers Feed, eggs & tray sales").click()
    expect(page.get_by_role("heading",name="Layers",exact=True)).to_be_visible()
    page.evaluate("go('dashboard')")
    expect(page.get_by_role("heading",name="Farm Desk",exact=True)).to_be_visible()
    page.get_by_role("button",name="Sign out",exact=True).click()
    expect(page.get_by_role("heading",name="Farm Desk",exact=True)).to_have_count(0)
    assert not logs,logs
    b.close()
print("Actual ERP entry point: manual sign-in → new dashboard → Layers → dashboard → clean sign-out, with mock records")
