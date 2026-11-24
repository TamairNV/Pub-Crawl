# STAGING test for Photos "Save": emulated iPhone (share sheet mocked), Android (downloads) and desktop (zip).
# Needs test JPEGs in /m (see git log) and the staging owner password in PW; run in the playwright image with --network host.
import os, json, glob
from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:8109'; EV='77601864-aa8c-4f50-9539-f57d57642a5f'
IOS_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
AND_UA='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
MOCK = """window.__shared = []; navigator.canShare = () => true;
navigator.share = async (d) => { window.__shared.push(d.files.map(f => [f.name, f.type, f.size])); };"""
def check(n,c,x=''): print(('PASS ' if c else 'FAIL ')+n+('' if c else '  '+str(x)[:300]))
with sync_playwright() as p:
    b=p.chromium.launch()
    def login(ctx):
        pg=ctx.new_page(); pg.goto(BASE+'/login')
        pg.evaluate("async pw => fetch('/api/login-user',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'tamair',passkey:pw})})", os.environ['PW'])
        return pg
    # make sure there are > 30 items
    pg=login(b.new_context())
    n=len(pg.evaluate("async ev => (await (await fetch('/api/media/list',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({event_id:ev})})).json()).received.items", EV))
    if n < 34:
        pg.goto(f'{BASE}/map-view/{EV}'); pg.wait_for_timeout(1500)
        pg.set_input_files('input[type=file]', sorted(glob.glob('/m/b*.jpg')))
        for _ in range(120):
            pg.wait_for_timeout(1000)
            if pg.locator('.u-note').count() and 'Added' in pg.locator('.u-note').first.text_content(): break
    # iPhone
    ctx=b.new_context(user_agent=IOS_UA, viewport={'width':390,'height':844}, is_mobile=True, has_touch=True); ctx.add_init_script(MOCK)
    ip=login(ctx); ip.goto(f'{BASE}/map-view/{EV}'); ip.wait_for_timeout(2000)
    check('iPhone label', 'Save all' in ip.locator('.tools').text_content(), ip.locator('.tools').text_content())
    ip.click('text=Select'); [ip.locator('.tile').nth(k).click() for k in range(3)]; ip.wait_for_timeout(2500)
    check('iPhone selection button says Save to Photos', 'Save to Photos' in ip.locator('.selbar').text_content(), ip.locator('.selbar').text_content())
    ip.click('.selbar .g-btn.go'); ip.wait_for_timeout(800)
    sh=ip.evaluate('window.__shared')
    check('iPhone: 3 picked go straight to the share sheet as real JPEGs', len(sh)==1 and len(sh[0])==3 and all(t=='image/jpeg' and sz>1000 and nm.endswith('.jpg') for nm,t,sz in sh[0]), sh)
    ip.click('text=Done'); ip.wait_for_timeout(300)
    ip.click('text=Save all'); 
    for _ in range(60):
        ip.wait_for_timeout(500)
        if ip.locator('.ready .g-btn').count() or len(ip.evaluate('window.__shared'))>1: break
    total=ip.evaluate("document.querySelectorAll('.tile').length")
    for k in range(10):
        if ip.locator('.ready .g-btn').count():
            ip.screenshot(path=f'/out/ios_ready_{k}.png'); ip.click('.ready .g-btn'); ip.wait_for_timeout(300)
        else:
            ip.wait_for_timeout(1000)
        if sum(len(x) for x in ip.evaluate('window.__shared')[1:]) >= total: break
    sh=ip.evaluate('window.__shared')[1:]
    check(f'iPhone Save all: {total} photos in batches of <=30', sum(len(x) for x in sh)==total and all(len(x)<=30 for x in sh), [len(x) for x in sh])
    # Android
    actx=b.new_context(user_agent=AND_UA, viewport={'width':412,'height':900}, is_mobile=True, has_touch=True, accept_downloads=True)
    ap=login(actx); ap.goto(f'{BASE}/map-view/{EV}'); ap.wait_for_timeout(2000)
    downloads=[]; ap.on('download', lambda d: downloads.append(d.suggested_filename))
    ap.click('text=Select'); [ap.locator('.tile').nth(k).click() for k in range(3)]
    check('Android button says Save to phone', 'Save to phone' in ap.locator('.selbar').text_content())
    ap.click('.selbar .g-btn.go'); ap.wait_for_timeout(3000)
    check('Android: 3 separate photo downloads (not a zip)', len(downloads)==3 and all(d.endswith(('.jpg','.mp4')) for d in downloads), downloads)
    ap.screenshot(path='/out/android_saved.png')
    # Desktop
    dctx=b.new_context(viewport={'width':1280,'height':900}, accept_downloads=True)
    dp=login(dctx); dp.goto(f'{BASE}/map-view/{EV}'); dp.wait_for_timeout(2000)
    with dp.expect_download() as dl: dp.click('text=Download all')
    check('Desktop: Download all gives one zip', dl.value.suggested_filename.endswith('.zip'), dl.value.suggested_filename)
    b.close()
