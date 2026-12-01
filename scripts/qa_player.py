"""Journey: a tipsy player joins by QR as a guest on their phone, waits in the lobby, plays the night: sees the current
pub, rule, their team and score update when the ref scores and moves pubs. Plus a bad link, an empty name, a reload,
and a late joiner."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']

with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN)
    g = b.new_context(**PHONE); pg = attach(g.new_page(), 'player')
    t0 = time.time(); pg.goto(BASE + '/join/notarealtoken123'); pg.wait_for_timeout(1500); shot(pg, '01_bad_link', t0=t0)
    t0 = time.time(); pg.goto(BASE + jpath); pg.wait_for_load_state('networkidle'); shot(pg, '02_join', t0=t0)
    se = attach(b.new_context(viewport={'width': 375, 'height': 667}, is_mobile=True, has_touch=True, device_scale_factor=2).new_page(), 'se')
    se.goto(BASE + jpath); se.wait_for_load_state('networkidle')
    go = se.locator('.join-go').bounding_box(); shot(se, '02b_join_small_phone', note=f"Let's go bottom at {int(go['y'] + go['height'])}px of 667")
    pg.click('.join-go'); pg.wait_for_timeout(800)
    eb = pg.locator('text=Type your name').first.bounding_box()
    shot(pg, '03_join_no_name', note=f"error at y={int(eb['y']) if eb else None} (viewport 844)")
    pg.fill('.join-name', 'QA Ann'); pg.locator('.team-chip').nth(1).click(); pg.wait_for_timeout(200); shot(pg, '04_join_team_picked')
    t0 = time.time(); pg.click('.join-go'); pg.wait_for_url(re.compile(r'.*/event-play/.*')); pg.wait_for_timeout(2000); shot(pg, '05_lobby', t0=t0)
    t0 = time.time(); pg.reload(); pg.wait_for_timeout(2500); shot(pg, '06_lobby_after_reload', t0=t0)
    # a teammate so scores mean something
    g2 = b.new_context(**PHONE); p2 = g2.new_page(); p2.goto(BASE + jpath); p2.wait_for_timeout(800); p2.fill('.join-name', 'QA Bob'); p2.click('.join-go'); p2.wait_for_timeout(1500)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500)
    org.locator('app-lobby button', has_text=re.compile('Start', re.I)).first.click()
    t_start = time.time(); pg.wait_for_timeout(3000); shot(pg, '07_countdown')
    pg.wait_for_timeout(9000); shot(pg, '08_started')
    # ref gives Ann 2 points and moves to the next pub; how long until her phone shows it?
    annrow = org.locator('xpath=//span[@class="player-name" and normalize-space()="QA Ann"]/ancestor::button/..')
    annrow.locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(400)
    annrow.locator('button[aria-label="Give a point"]').click()
    org.wait_for_timeout(800); org.click('button[aria-label="Next pub"]'); t_move = time.time()
    seen = None
    for i in range(40):
        pg.wait_for_timeout(500)
        if 'The Ship' in pg.locator('.pub-bar').first.inner_text():
            seen = round(time.time() - t_move, 1); break
    print('player saw the pub move after', seen, 's')
    shot(pg, '09_after_score_and_move', note=f'pub move seen after {seen}s')
    pg.click('.pub-bar'); pg.wait_for_timeout(1000); shot(pg, '10_tap_pub_bar')
    # back button as a guest
    pg.click('text=Events'); pg.wait_for_timeout(2000); shot(pg, '11_guest_events')
    # late joiner after the start
    g3 = b.new_context(**PHONE); p3 = attach(g3.new_page(), 'late'); p3.goto(BASE + jpath); p3.wait_for_timeout(1000); shot(p3, '12_late_join')
    p3.fill('.join-name', 'QA Cat'); p3.click('.join-go'); p3.wait_for_timeout(3000); shot(p3, '13_late_in')
    done()
