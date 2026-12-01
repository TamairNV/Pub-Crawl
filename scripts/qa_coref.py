"""Journey: the co-ref. A committee mate joins by QR as a guest, makes an account from the crawl screen, the organiser
adds them as a ref on Crawl Setup, and they find Ref Mode on their own phone and score."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']; REF = f'qa_ref_{RUN}'

with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Coref Night')
    shot(org, '00_org_setup')
    g = b.new_context(**PHONE); pg = attach(g.new_page(), 'coref')
    pg.goto(BASE + jpath); pg.wait_for_load_state('networkidle'); pg.fill('.join-name', 'QA Sam'); pg.click('.join-go')
    pg.wait_for_url(re.compile(r'.*/event-play/.*')); pg.wait_for_timeout(2500); shot(pg, '01_guest_screen')
    pg.locator('app-claim-account .claim-head').first.click(); pg.wait_for_timeout(600); shot(pg, '02_claim_open')
    pg.fill('app-claim-account input[name=u]', REF); pg.fill('app-claim-account input[name=p]', 'Referee' + RUN[-4:] + 'x')
    pg.locator('app-claim-account button[type=submit]').click(); pg.wait_for_timeout(2000); shot(pg, '03_claim_done')

    # organiser adds the ref. How far down is the Refs card on a phone?
    org.reload(); org.wait_for_timeout(2500)
    y = org.evaluate("() => { const h = [...document.querySelectorAll('h2')].find(e => e.innerText.startsWith('Refs')); return h ? Math.round(h.getBoundingClientRect().top + scrollY) : null; }")
    print('Refs card at y =', y, 'px on a 844px phone (screens:', round(y / 844, 1) if y else None, ')')
    org.fill('input[name=newRefName]', 'QA Sam'); org.locator('form.inline-form', has=org.locator('input[name=newRefName]')).locator('button[type=submit]').click(); org.wait_for_timeout(1500)
    refsec = org.locator('section', has=org.locator('h2', has_text='Refs')).first
    refsec.scroll_into_view_if_needed(); shot(org, '04_org_add_ref_by_display_name', note=refsec.inner_text()[-160:].replace('\n', ' | '))
    org.fill('input[name=newRefName]', REF); org.locator('form.inline-form', has=org.locator('input[name=newRefName]')).locator('button[type=submit]').click(); org.wait_for_timeout(1500)
    shot(org, '05_org_add_ref_ok', note=refsec.inner_text()[-200:].replace('\n', ' | '))

    # co-ref: how do they find Ref Mode? Their crawl screen first (no reload), then after a reload, then Events.
    pg.wait_for_timeout(22000); shot(pg, '06_coref_crawl_screen_no_reload', note='ref link visible: ' + str(pg.locator('a[href*="/ref/"]').count()))
    pg.reload(); pg.wait_for_timeout(3000); shot(pg, '07_coref_crawl_screen_reload', note='ref link visible: ' + str(pg.locator('a[href*="/ref/"]').count()))
    pg.click('text=Events'); pg.wait_for_timeout(2500); shot(pg, '08_coref_events', note='ref link visible: ' + str(pg.locator('a[href*="/ref/"]').count()))
    if pg.locator('a[href*="/ref/"]').count():
        pg.locator('a[href*="/ref/"]').first.click(); pg.wait_for_timeout(3000); shot(pg, '09_coref_ref_mode')
        row = pg.locator('xpath=//span[@class="player-name" and normalize-space()="' + REF + '"]/ancestor::button/..')
        if row.count():
            row.locator('button[aria-label="Give a point"]').click(); pg.wait_for_timeout(1500); shot(pg, '10_coref_scored')
    done()
