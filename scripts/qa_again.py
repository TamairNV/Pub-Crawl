"""Journey: the society's second crawl. After a free (code) crawl with 4 teams ends, the organiser taps Run it again on the
recap: wizard prefilled -> create -> what plan is it, what got carried over, what happens at the Free limits, and is the
way to pay obvious?"""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Again', pubs='The Crown\nThe Ship\nThe Anchor\nThe Bridge')
    x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle'); x.fill('.join-name', 'QA Xan'); x.click('.join-go'); x.wait_for_timeout(1500)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500); org.locator('app-lobby button.start').click(); org.wait_for_timeout(12000)
    org.locator('button[aria-label="Give a point"]').first.click(); org.wait_for_timeout(1500)
    org.reload(); org.wait_for_timeout(2500); org.locator('app-lobby button.end').click(); org.wait_for_timeout(1500)
    org.goto(f'{BASE}/recap/{ev}'); org.wait_for_timeout(2500); shot(org, '01_recap_organiser')
    org.click('text=Run it again'); org.wait_for_timeout(2000); shot(org, '02_wizard_again', note=org.locator('.wiz-card').inner_text()[:150].replace('\n', ' | '))
    steps = 0
    while org.locator('.wiz-btn.go', has_text='Create').count() == 0 and steps < 6:
        org.click('.wiz-btn.go'); org.wait_for_timeout(400); steps += 1
        shot(org, f'03_wizard_step{steps}', note=org.locator('.wiz-card').inner_text()[:200].replace('\n', ' | '))
    org.click('.wiz-btn.go'); org.wait_for_url(re.compile(r'.*/event-details/.*'), timeout=20000); org.wait_for_timeout(2500)
    ev2 = re.search(r'/event-details/([0-9a-f-]+)', org.url).group(1)
    shot(org, '04_setup_second', note=org.locator('app-unlock-crawl').inner_text()[:300].replace('\n', ' | '))
    st = api(org, '/api/payments/status', {'event_id': ev2})['body']['received']
    teams = api(org, '/api/get-teams', {'event_id': ev2})['body']['received'] or []
    names = [t.get('name') for t in teams]
    print('team names kept:', names)
    print('second crawl plan:', st.get('plan'), st.get('tier'), '| teams', len(teams), '| name', org.locator('h2.crawl-name').inner_text())
    print('pay buttons visible:', org.locator('app-unlock-crawl button.tier').count())
    done()
