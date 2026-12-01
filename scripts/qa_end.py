"""Journey: the end of the night. Ref scores, reaches the last pub, taps End the crawl; players' phones switch to
'That's a wrap! See the results' (how fast?), they tap through to the recap; the ref can reopen."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']
with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN, name='QA End Night', pubs='The Crown\nThe Ship')
    ps = []
    for nm in ['QA Pip', 'QA Quin']:
        c = b.new_context(**PHONE); x = attach(c.new_page(), nm); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        x.fill('.join-name', nm); x.click('.join-go'); x.wait_for_url(re.compile(r'.*/event-play/.*')); x.wait_for_timeout(1200); ps.append(x)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500)
    org.locator('app-lobby button', has_text=re.compile('Start', re.I)).first.click(); org.wait_for_timeout(12000)
    shot(org, '01_ref_started_before_scoring', note='end button: ' + str(org.locator('app-lobby button.end').count()))
    row = org.locator('xpath=//span[@class="player-name" and normalize-space()="QA Pip"]/ancestor::button/..')
    row.locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(1500)
    org.click('button[aria-label="Next pub"]'); org.wait_for_timeout(1500)
    org.reload(); org.wait_for_timeout(3000); shot(org, '02_ref_last_pub', note='end button: ' + str(org.locator('app-lobby button.end').count()))
    org.locator('app-lobby button.end').click(); t_end = time.time(); org.wait_for_timeout(1500)
    shot(org, '03_ref_ended', note=org.locator('app-lobby').inner_text()[:120].replace('\n', ' | '))
    pip = ps[0]; seen = None
    for i in range(80):
        pip.wait_for_timeout(500)
        if pip.locator('app-lobby .wrap').count(): seen = round(time.time() - t_end, 1); break
    print('player saw the wrap card after', seen, 's')
    shot(pip, '04_player_wrap', note=f'wrap after {seen}s')
    if seen is not None:
        pip.locator('app-lobby .wrap a').click(); pip.wait_for_timeout(2500); shot(pip, '05_player_recap')
    late = ps[1]; late.reload(); late.wait_for_timeout(3000); shot(late, '06_player_reload_wrap', note='wrap: ' + str(late.locator('app-lobby .wrap').count()))
    org.locator('app-lobby button', has_text='Reopen').click(); org.wait_for_timeout(1500)
    shot(org, '07_ref_reopened', note=org.locator('app-lobby').inner_text()[:120].replace('\n', ' | '))
    done()
