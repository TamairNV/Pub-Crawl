"""The north star, end to end: a social sec opens /try/<code>, sets up a crawl, 20 players join by link, the ref runs
all the pubs scoring as they go, ends the crawl, and every phone lands on the results. Counts the organiser's taps and
typed fields from the invite link to 'people can join', and checks every player phone at the end."""
import os, re, time, random
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']; taps = 0; typed = 0
def tap(pg, sel):
    global taps; taps += 1; pg.click(sel)
def type_(pg, sel, v):
    global typed; typed += 1; pg.fill(sel, v)
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(**PHONE); org = attach(c.new_page(), 'org')
    org.goto(f'{BASE}/try/{CODE}'); org.wait_for_load_state('networkidle')
    tap(org, 'text=Claim it'); org.wait_for_timeout(600)
    type_(org, 'input[name=username]', f'qa_org_{RUN}'); type_(org, 'input[name=password]', 'Social' + RUN[-4:] + 'x'); tap(org, 'button[type=submit]')
    org.wait_for_url('**/new-crawl**'); org.wait_for_timeout(500)
    type_(org, '.wiz-input', 'QA Freshers Social')
    for _ in range(3): tap(org, '.wiz-btn.go'); org.wait_for_timeout(300)
    type_(org, 'textarea.wiz-input', 'The Crown\nThe Ship\nThe Anchor\nThe Bridge\nThe Forth')
    tap(org, '.wiz-btn.go'); org.wait_for_timeout(300); tap(org, '.wiz-btn.go')
    org.wait_for_url(re.compile(r'.*/event-details/.*'), timeout=20000); org.wait_for_timeout(1500)
    ev = re.search(r'/event-details/([0-9a-f-]+)', org.url).group(1)
    share_visible = org.locator('.next-banner button', has_text='Share invite link').is_visible()
    print(f'ORGANISER: {taps} taps + {typed} typed fields from the invite link to a crawl people can join; share button on first screen: {share_visible}')
    jpath = re.sub(r'^https?://[^/]+', '', org.locator('.invite-box input').first.input_value())
    phones = []
    for i in range(1, 21):
        gc = b.new_context(**PHONE); x = gc.new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        x.fill('.join-name', f'QA P{i}'); x.click('.join-go'); x.wait_for_url(re.compile(r'.*/event-play/.*'), timeout=20000); phones.append(x)
    print('20 players in')
    taps_before_ref = taps
    tap(org, '.header-actions >> text=Ref Mode'); org.wait_for_timeout(2500)
    shot(org, '01_ref_lobby', note=org.locator('app-lobby').inner_text()[:80].replace('\n', ' | '))
    tap(org, 'app-lobby button.start'); org.wait_for_timeout(12000)
    random.seed(1)
    for pub in range(5):
        for _ in range(4):
            i = random.randint(1, 20)
            row = org.locator(f'xpath=//span[@class="player-name" and normalize-space()="QA P{i}"]/ancestor::button/..')
            row.locator('button[aria-label="Give a point"]').click(); taps += 1; org.wait_for_timeout(150)
        if pub < 4: tap(org, 'button[aria-label="Next pub"]'); org.wait_for_timeout(800)
    org.reload(); org.wait_for_timeout(2500)
    tap(org, 'app-lobby button.end'); org.wait_for_timeout(1500); shot(org, '02_ref_ended')
    print(f'REF: {taps - taps_before_ref} taps for start, 20 points over 5 pubs, end')
    time.sleep(32)
    wrapped = sum(1 for x in phones if x.locator('app-lobby .wrap').count())
    print(f'PLAYERS: {wrapped}/20 phones show "That\'s a wrap" 32 s after the end')
    shot(attach(phones[0], 'p1'), '03_player_wrap')
    phones[0].locator('app-lobby .wrap a').click(); phones[0].wait_for_timeout(2500); shot(phones[0], '04_player_recap')
    errs = sum(1 for r in report if [e for e in r['errors'] if 'mapkit' not in e.lower() and 'MapKit' not in e and 'get-users' not in e and 'DIALOG' not in e and '403' not in e and 'ERROR Ur' not in e])
    print('screens with unexpected errors:', errs)
    done()
