"""Journey: the ref on a bad signal (BASE must be http://localhost:... so the service worker runs). The crawl is going,
the ref's phone loses signal: taps + on players, moves to the next pub, reloads the page, then signal returns.
Do the points and the pub move reach the server once, and do players see them?"""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']
with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Ref Signal', pubs='The Crown\nThe Ship\nThe Anchor')
    ps = []
    for nm in ['QA Uma', 'QA Vic']:
        x = attach(b.new_context(**PHONE).new_page(), nm); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        x.fill('.join-name', nm); x.click('.join-go'); x.wait_for_url(re.compile(r'.*/event-play/.*')); ps.append(x)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500); org.locator('app-lobby button.start').click(); org.wait_for_timeout(12000)
    print('sw controls ref page:', org.evaluate('!!navigator.serviceWorker.controller'))
    row = lambda nm: org.locator(f'xpath=//span[@class="player-name" and normalize-space()="{nm}"]/ancestor::button/..')
    disp = lambda: row('QA Uma').locator('.points-display').inner_text()
    row('QA Uma').locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(1200)   # one point online
    print('TRACE after online tap:', disp())
    org.context.set_offline(True); org.wait_for_timeout(1500)
    print('TRACE 1.5 s after going offline:', disp())
    for k in range(3):
        row('QA Uma').locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(200); print(f'TRACE offline tap {k+1}:', disp())
    org.wait_for_timeout(5000); print('TRACE 5 s later:', disp())
    row('QA Vic').locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(300)
    shot(org, '01_ref_offline_scored', note='Uma shows ' + row('QA Uma').locator('.points-display').inner_text() + ', Vic ' + row('QA Vic').locator('.points-display').inner_text())
    org.click('button[aria-label="Next pub"]'); org.wait_for_timeout(1000)
    shot(org, '02_ref_offline_next_pub', note=org.locator('.pub-bar-name').inner_text().replace('\n', ' '))
    try:
        org.reload(timeout=15000); org.wait_for_timeout(4000)
        shot(org, '03_ref_offline_reload', note='after reload: Uma ' + row('QA Uma').locator('.points-display').inner_text() + ', pub ' + org.locator('.pub-bar-name').inner_text().replace('\n', ' '))
    except Exception as e:
        print('offline reload failed:', str(e)[:150])
    org.context.set_offline(False); org.wait_for_timeout(8000)
    print('EVENT', ev)
    ps[0].wait_for_timeout(6000); shot(ps[0], '04_player_after_sync', note=ps[0].locator('.pub-bar').first.inner_text().replace('\n', ' ') if ps[0].locator('.pub-bar').count() else '')
    shot(org, '05_ref_after_sync')
    done()
