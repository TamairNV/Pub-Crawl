"""Journey: society social sec opens /try/<code> on a phone, signs up, sets up a crawl for 20, 20 guests join by
QR link, organiser runs it from Ref Mode (start, score). Screens audited by qa_lib.shot."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']; USER = f'qa_org_{RUN}'; PW = 'Social' + RUN[-4:] + 'x'

with sync_playwright() as p:
    b = p.chromium.launch(); t_all = time.time()
    c = b.new_context(**PHONE); pg = attach(c.new_page(), 'org')
    t0 = time.time(); pg.goto(f'{BASE}/try/{CODE}'); pg.wait_for_load_state('networkidle'); shot(pg, '01_try', t0=t0)
    t0 = time.time(); pg.click('text=Claim it'); pg.wait_for_timeout(800); shot(pg, '02_signup', t0=t0)
    pg.fill('input[name=username]', USER); pg.fill('input[name=password]', PW)
    t0 = time.time(); pg.click('button[type=submit]'); pg.wait_for_url('**/new-crawl**'); pg.wait_for_timeout(600); shot(pg, '03_wiz_name', t0=t0)
    pg.fill('.wiz-input', 'QA Soc Social'); pg.click('.wiz-btn.go'); pg.wait_for_timeout(400); shot(pg, '04_wiz_type')
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(400); shot(pg, '05_wiz_extras')
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(400)
    pg.fill('textarea.wiz-input', 'The Crown\nThe Ship\nThe Anchor\nThe Bridge\nThe Forth'); shot(pg, '06_wiz_teams_pubs')
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(400); shot(pg, '07_wiz_pack')
    t0 = time.time(); pg.click('.wiz-btn.go'); pg.wait_for_url(re.compile(r'.*/event-details/.*'), timeout=20000); pg.wait_for_timeout(1500)
    shot(pg, '08_setup', t0=t0)
    ev = re.search(r'/event-details/([0-9a-f-]+)', pg.url).group(1)
    print('setup minutes so far (robot):', round((time.time() - t_all) / 60, 2))
    join = pg.locator('.invite-box input').first.input_value() if pg.locator('.invite-box input').count() else ''
    print('join url:', join)
    jpath = re.sub(r'^https?://[^/]+', '', join)
    # iPad view of setup, once
    ci = b.new_context(**IPAD); ci.add_cookies(c.cookies()); pi = attach(ci.new_page(), 'ipad')
    pi.goto(f'{BASE}/event-details/{ev}'); pi.wait_for_timeout(2500); shot(pi, '08b_setup_ipad')

    if os.environ.get('SETUP_ONLY'):
        done(); raise SystemExit(0)
    # first guest: full screens
    g = b.new_context(**PHONE); gp = attach(g.new_page(), 'g1')
    t0 = time.time(); gp.goto(BASE + jpath); gp.wait_for_load_state('networkidle'); shot(gp, '09_join', t0=t0)
    gp.fill('.join-name', 'QA Ann'); t0 = time.time(); gp.click('.join-go'); gp.wait_for_timeout(2500); shot(gp, '10_player_lobby', t0=t0)
    # 19 more guests, quick
    for i in range(2, 21):
        gc = b.new_context(**PHONE); x = gc.new_page(); x.goto(BASE + jpath); x.wait_for_timeout(600)
        x.fill('.join-name', f'QA P{i}'); x.click('.join-go'); x.wait_for_timeout(700); gc.close()
    pg.reload(); pg.wait_for_timeout(2000); shot(pg, '11_setup_after_joins')

    t0 = time.time(); pg.click('.header-actions >> text=Ref Mode'); pg.wait_for_timeout(2500); shot(pg, '12_ref_lobby', t0=t0)
    start = pg.locator('app-lobby button', has_text=re.compile('Start', re.I)).first
    if start.count():
        start.click(); pg.wait_for_timeout(1500); shot(pg, '13_ref_after_start')
        conf = pg.locator('button', has_text=re.compile('^(Yes|Start now|Start)', re.I))
        pg.wait_for_timeout(11000); shot(pg, '14_ref_running')
    gp.wait_for_timeout(3500); shot(gp, '15_player_running')
    plus = pg.locator('button[aria-label="Give a point"]').first
    print('ref + buttons:', pg.locator('button[aria-label="Give a point"]').count())
    if plus.count():
        plus.click(); pg.wait_for_timeout(1500); shot(pg, '16_ref_scored')
    gp.wait_for_timeout(4000); shot(gp, '17_player_after_score')
    print('EVENT', ev)
    done()
