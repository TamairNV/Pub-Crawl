"""Journey: the next-day recap and photos. A (code-unlocked Society) crawl is played: 3 players, points, a photo upload
during the night, the ref reaches the last pub. Next day a player opens the app from the start (home page / Events)
to find the recap, the winners poster and the photos, and saves a photo."""
import os, re, time, io
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']

def jpeg():
    # a tiny real JPEG made in the browser-free way: 1x1 baseline JPEG bytes
    import base64
    return base64.b64decode('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=')

with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Recap Night', pubs='The Crown\nThe Ship\nThe Anchor')
    ps = []
    for nm in ['QA Max', 'QA Nia', 'QA Oz']:
        c = b.new_context(**PHONE); x = attach(c.new_page(), nm); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        x.fill('.join-name', nm); x.click('.join-go'); x.wait_for_url(re.compile(r'.*/event-play/.*')); x.wait_for_timeout(1200); ps.append(x)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(3000)
    org.locator('app-lobby button', has_text=re.compile('Start', re.I)).first.click(); org.wait_for_timeout(12000)
    for nm, n in [('QA Max', 3), ('QA Nia', 1)]:
        row = org.locator(f'xpath=//span[@class="player-name" and normalize-space()="{nm}"]/ancestor::button/..')
        for _ in range(n): row.locator('button[aria-label="Give a point"]').click(); org.wait_for_timeout(250)
    max_ = ps[0]
    # photo during the night
    max_.click('text=Photos'); max_.wait_for_timeout(2500); shot(max_, '01_gallery_empty')
    max_.locator('input[type=file]').set_input_files(files=[{'name': 'pint.jpg', 'mimeType': 'image/jpeg', 'buffer': open('/s/qa_photo.jpg', 'rb').read()}])
    max_.wait_for_timeout(6000); shot(max_, '02_gallery_uploaded')
    for _ in range(2): org.click('button[aria-label="Next pub"]'); org.wait_for_timeout(1200)
    shot(org, '03_ref_last_pub')
    org.locator('a[aria-label="Last pub: see the recap"]').click(); org.wait_for_timeout(3000); shot(org, '04_ref_recap')

    # next day: Max opens the app fresh (bookmark / home screen = '/')
    t0 = time.time(); max_.goto(BASE + '/'); max_.wait_for_timeout(2500); shot(max_, '05_nextday_home', t0=t0)
    links = [l.inner_text().strip() for l in max_.locator('a, button').all()[:20] if l.is_visible()]
    print('home buttons:', links[:12])
    max_.goto(BASE + '/player-dashboard'); max_.wait_for_timeout(2500); shot(max_, '06_nextday_events')
    card = max_.locator('text=QA Recap Night').first
    print('events card text:', max_.locator('body').inner_text()[:400].replace('\n', ' | '))
    max_.goto(f'{BASE}/event-play/{ev}'); max_.wait_for_timeout(3000); shot(max_, '07_nextday_crawl_screen')
    max_.click('text=Recap'); max_.wait_for_timeout(3000); shot(max_, '08_recap_player')
    max_.goto(f'{BASE}/map-view/{ev}'); max_.wait_for_timeout(3000); shot(max_, '09_gallery_nextday')
    done()
