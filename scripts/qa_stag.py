"""Journey: a stag-do organiser who pays. Lands on the app home page, signs up, sets up a crawl for 12 lads (Free caps
teams and players), creates it, sees the limits, 9 join, the 9th+ hits the cap, organiser unlocks Group and is sent to
Stripe Checkout (TEST mode). We stop at Stripe's page: nothing is paid, nothing in Stripe is changed."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
RUN = os.environ['RUN']; USER = f'qa_stag_{RUN}'

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(**PHONE); pg = attach(c.new_page(), 'stag')
    t0 = time.time(); pg.goto(BASE + '/'); pg.wait_for_load_state('networkidle'); shot(pg, '01_home', t0=t0)
    pg.click('text=Start a crawl'); pg.wait_for_timeout(800); shot(pg, '02_signup')
    pg.fill('input[name=username]', USER); pg.fill('input[name=password]', 'Stagdo' + RUN[-4:] + 'x'); pg.click('button[type=submit]')
    pg.wait_for_url('**/new-crawl**'); pg.wait_for_timeout(600); shot(pg, '03_wiz_name')
    pg.fill('.wiz-input', 'QA Dave Stag'); pg.click('.wiz-btn.go'); pg.wait_for_timeout(300); shot(pg, '04_wiz_type')
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(300); shot(pg, '05_wiz_extras', note=pg.locator('.wiz-card').inner_text()[:300].replace('\n', ' | '))
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)
    for _ in range(3): pg.click('.stepper button:has-text("+")'); pg.wait_for_timeout(150)
    pg.fill('textarea.wiz-input', 'The Crown\nThe Ship\nThe Anchor'); shot(pg, '06_wiz_teams', note='teams shown: ' + pg.locator('.stepper span').inner_text())
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)
    stag = pg.locator('.wiz-option.pack', has_text='Stag')
    if stag.count(): stag.click()
    pg.click('.wiz-btn.go'); pg.wait_for_url(re.compile(r'.*/event-details/.*'), timeout=20000); pg.wait_for_timeout(2000)
    ev = re.search(r'/event-details/([0-9a-f-]+)', pg.url).group(1); shot(pg, '07_setup')
    join = re.sub(r'^https?://[^/]+', '', pg.locator('.invite-box input').first.input_value())
    last = None
    for i in range(1, 13):
        gc = b.new_context(**PHONE); x = attach(gc.new_page(), f'p{i}'); x.goto(BASE + join); x.wait_for_load_state('networkidle')
        if x.locator('.join-name').count() == 0:
            shot(x, f'08_join_{i}_blocked', note=x.locator('app-join').inner_text()[:200].replace('\n', ' | ')); last = i; gc.close(); break
        x.fill('.join-name', f'QA Lad{i}'); x.click('.join-go'); x.wait_for_timeout(1500)
        if '/event-play/' not in x.url:
            shot(x, f'08_join_{i}_refused', note=x.locator('app-join').inner_text()[:200].replace('\n', ' | ')); last = i; gc.close(); break
        gc.close()
    print('players got in before the cap:', (last or 13) - 1)
    pg.reload(); pg.wait_for_timeout(2500); shot(pg, '09_setup_full')
    unlock = pg.locator('app-unlock-crawl')
    print('unlock card:', unlock.inner_text()[:400].replace('\n', ' | '))
    tier = unlock.locator('button.tier').first
    unlock.scroll_into_view_if_needed(); shot(pg, '10_unlock_card')
    if tier.count():
        t0 = time.time(); tier.click()
        try:
            pg.wait_for_url(re.compile(r'https://checkout\.stripe\.com/.*'), timeout=20000); pg.wait_for_timeout(3000)
            shot(pg, '11_stripe_checkout', t0=t0, note='stopped at Stripe (test mode); not paying')
        except Exception as e:
            print('no redirect to Stripe:', str(e)[:200]); shot(pg, '11_no_checkout')
    done()
