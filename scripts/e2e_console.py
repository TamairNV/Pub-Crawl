"""Staging test: owner console, the add-players list only shows past crawl-mates, wizard Next bar clears the keyboard.
Run with scripts/e2e-console.sh (STAGING only)."""
import os
from playwright.sync_api import sync_playwright
BASE = __import__('os').environ.get('BASE') or 'http://127.0.0.1:8109'; OUT = '/out'; results = []
def check(name, cond, extra=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:300]) if extra and not cond else ''))
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}); pg = ctx.new_page()
    def api(path, body=None, method='POST'):
        return pg.evaluate("""async ([path, body, method]) => { const r = await fetch(path, method === 'GET' ? {} : {method, headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
          let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body, method])
    pg.goto(BASE + '/login'); pg.wait_for_timeout(400)
    pg.fill('input[name=username]', 'tamair'); pg.fill('input[name=password]', os.environ['PW']); pg.click('button[type=submit]'); pg.wait_for_timeout(2500)
    check('owner login (UI)', api('/api/me', method='GET')['body']['status'] == 'success')
    r = api('/api/owner/overview', method='GET'); d = r['body']['received']
    check('overview: kpis + 12 weeks + crawls', d['kpis']['crawls'] == len(d['crawls']) and len(d['weekly']['labels']) == 12, d.get('kpis'))
    users = api('/api/get-users', method='GET')['body']
    check('get-users: no guests, only id+name', all(set(u) == {'id', 'name'} for u in users), users[:3])
    total = d['kpis']['accounts']
    check(f'get-users: scoped ({len(users)} of {total} accounts)', len(users) < total, len(users))
    pg.goto(BASE + '/admin-dashboard'); pg.wait_for_timeout(3000)
    check('owner quick list capped at 6', pg.locator('.event-row').count() <= 6)
    check('console renders', pg.locator('app-owner-console .kpi').count() >= 10 and pg.locator('app-owner-console table.crawls tbody tr').count() >= 1)
    pg.locator('app-owner-console .mini').nth(0).locator('rect.hit').last.hover(); pg.wait_for_timeout(200)
    check('chart tooltip on hover', pg.locator('app-owner-console .tip').count() == 1)
    pg.screenshot(path=f'{OUT}/console_desktop.png', full_page=True)
    pg.click('app-owner-console .chip:has-text("Played")'); pg.wait_for_timeout(200)
    sts = [x.strip().lower() for x in pg.locator('app-owner-console table.crawls tbody .st').all_inner_texts()]
    check('filter Played shows only played crawls', sts and all(x == 'played' for x in sts), sts)
    # organiser who isn't owner: 403 on the console
    mob = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); mp = mob.new_page()
    mp.goto(BASE + '/login'); mp.wait_for_timeout(300)
    r = mp.evaluate("async () => (await fetch('/api/owner/overview')).status")
    check('console API needs owner (logged out -> 401/403)', r in (401, 403), r)
    # phone view of console
    pg2 = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, storage_state=ctx.storage_state()).new_page()
    pg2.goto(BASE + '/admin-dashboard'); pg2.wait_for_timeout(3000)
    sw = pg2.evaluate("document.documentElement.scrollWidth")
    check('console on phone: no sideways page scroll', sw <= 391, sw)
    pg2.screenshot(path=f'{OUT}/console_phone.png', full_page=False)
    # wizard: simulate the keyboard by shrinking the visual viewport (iPad) and check the Next bar moves up
    pg3 = b.new_context(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True, storage_state=ctx.storage_state()).new_page(); pg3.goto(BASE + '/new-crawl'); pg3.wait_for_timeout(1500)
    pg3.set_viewport_size({'width': 820, 'height': 800}); pg3.wait_for_timeout(500)
    box = pg3.locator('.wiz-nav').bounding_box()
    check('wizard: Next bar inside the visible area', box and box['y'] + box['height'] <= 800 + 1, box)
    check('wizard: name input says Next on keyboard', pg3.locator('input.wiz-input').get_attribute('enterkeyhint') == 'next')
    b.close()
print(f"\n{sum(results)}/{len(results)} passed")
