"""Journey: a player on a bad signal. Joins, crawl starts, then the phone drops off (offline): what do they see,
can they reload, do taps ('I'm here', heading home) survive, how fast do they catch up when signal returns.
Also a cold first open of the invite link on slow 3G."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']

with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN)
    # cold open on slow 3G
    g0 = b.new_context(**PHONE); s3 = attach(g0.new_page(), 'slow3g')
    cdp = g0.new_cdp_session(s3); cdp.send('Network.enable')
    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 400, 'downloadThroughput': 50000, 'uploadThroughput': 50000})
    t0 = time.time(); s3.goto(BASE + jpath, wait_until='commit'); s3.locator('.join-go').wait_for(timeout=60000)
    shot(s3, '01_slow3g_join_ready', t0=t0, note='slow 3G (400ms, 400kbps) until Let\'s go is on screen')
    g0.close()

    g = b.new_context(**PHONE); pg = attach(g.new_page(), 'player')
    pg.goto(BASE + jpath); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(1500); print('sw controller:', pg.evaluate('!!navigator.serviceWorker && !!navigator.serviceWorker.controller')); pg.fill('.join-name', 'QA Dee'); pg.click('.join-go')
    pg.wait_for_url(re.compile(r'.*/event-play/.*')); pg.wait_for_timeout(2500)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500)
    org.locator('app-lobby button', has_text=re.compile('Start', re.I)).first.click(); pg.wait_for_timeout(13000)
    shot(pg, '02_online_running')

    g.set_offline(True); pg.wait_for_timeout(6000); shot(pg, '03_offline_6s')
    t0 = time.time()
    try:
        pg.reload(timeout=15000); pg.wait_for_timeout(4000); shot(pg, '04_offline_reload', t0=t0)
    except Exception as e:
        print('offline reload failed:', str(e)[:150]); pg.wait_for_timeout(1500); pg.screenshot(path=f'{OUT}/04_offline_reload_failed_v.png')
    for label, nm in [("I'm here", '05_offline_im_here'), ("I'm heading home", '05b_offline_heading_home')]:
        btn = pg.locator('app-welfare button', has_text=label)
        print(f'offline: {label!r} button shown:', btn.count() > 0)
        if btn.count():
            btn.first.click(); pg.wait_for_timeout(1500); shot(pg, nm)
            print('   welfare now:', pg.locator('app-welfare').first.inner_text()[:120].replace('\n', ' | '))
    # ref scores Dee and moves pub while she's offline
    row = org.locator('xpath=//span[@class="player-name" and normalize-space()="QA Dee"]/ancestor::button/..')
    row.locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(500)
    org.click('button[aria-label="Next pub"]'); org.wait_for_timeout(1000)
    g.set_offline(False); t_back = time.time(); seen = None
    for i in range(60):
        pg.wait_for_timeout(500)
        try:
            if 'The Ship' in pg.locator('.pub-bar').first.inner_text(timeout=500): seen = round(time.time() - t_back, 1); break
        except Exception: pass
    print('caught up after', seen, 's back online')
    shot(pg, '06_back_online', note=f'caught up after {seen}s')
    # did 'I'm here' from offline reach the ref?
    org.reload(); org.wait_for_timeout(3000)
    txt = org.locator('app-welfare').first.inner_text() if org.locator('app-welfare').count() else ''
    print('ref welfare after:', txt[:300].replace('\n', ' | '))
    print('player welfare after:', pg.locator('app-welfare').first.inner_text()[:120].replace('\n', ' | ') if pg.locator('app-welfare').count() else 'MISSING')
    shot(org, '07_ref_after')
    done()
