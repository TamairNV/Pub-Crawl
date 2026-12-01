"""Debug: which elements stick out sideways on Ref Mode for a co-ref (and the organiser)."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']; REF = f'qa_ref_{RUN}'
FIND = """() => [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 && r.width > 0; })
  .slice(0, 12).map(e => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' right=' + Math.round(e.getBoundingClientRect().right) + ' "' + (e.innerText||'').slice(0,40).replace(/\\n/g,' ') + '"')"""
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Overflow')
    g = b.new_context(**PHONE); pg = attach(g.new_page(), 'coref')
    pg.goto(BASE + jpath); pg.wait_for_load_state('networkidle'); pg.fill('.join-name', 'QA Sam'); pg.click('.join-go'); pg.wait_for_timeout(2500)
    pg.locator('app-claim-account .claim-head').first.click(); pg.fill('app-claim-account input[name=u]', REF); pg.fill('app-claim-account input[name=p]', 'Referee' + RUN[-4:] + 'x')
    pg.locator('app-claim-account button[type=submit]').click(); pg.wait_for_timeout(2000)
    org.reload(); org.wait_for_timeout(2500); org.fill('input[name=newRefName]', REF)
    org.locator('form.inline-form', has=org.locator('input[name=newRefName]')).locator('button[type=submit]').click(); org.wait_for_timeout(1500)
    for who, page in [('coref', pg), ('org', org)]:
        page.goto(f'{BASE}/ref/{ev}'); page.wait_for_timeout(3500)
        print(who, 'scrollWidth', page.evaluate('document.documentElement.scrollWidth'))
        for x in page.evaluate(FIND): print('   ', x)
