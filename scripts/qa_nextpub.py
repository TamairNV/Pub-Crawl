"""Check: the player's next-pub card. Lobby: 'First pub: The Crown'. Started, still at pub 1: 'Next pub: The Ship'.
Ref moves on: 'Next pub: The Anchor'. Last pub: no card."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Next', pubs='The Crown\nThe Ship\nThe Anchor')
    x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle'); x.fill('.join-name', 'QA Rae'); x.click('.join-go'); x.wait_for_timeout(2500)
    card = lambda: (x.locator('app-route-maker .nx-txt').inner_text().replace('\n', ' ') if x.locator('app-route-maker .nx-txt').count() else '(no card)')
    res = [('lobby', card(), 'First pub The Crown')]
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500); org.locator('app-lobby button.start').click(); x.wait_for_timeout(14000)
    res.append(('started at pub 1', card(), 'Next pub The Ship'))
    org.click('button[aria-label="Next pub"]'); x.wait_for_timeout(6000); res.append(('pub 2', card(), 'Next pub The Anchor'))
    org.click('button[aria-label="Next pub"]'); x.wait_for_timeout(6000); res.append(('last pub', card(), '(no card)'))
    for name, got, want in res: print(('PASS ' if got.lower().startswith(want.lower()) else 'FAIL ') + f'{name}: {got!r} (want {want!r})')
