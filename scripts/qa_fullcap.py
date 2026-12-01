"""Check: on a code-unlocked Society crawl with the organiser's own max of 2, the 3rd joiner is told 'raise the player limit'."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Cap')
    org.fill('input[name=maxPlayers]', '2'); org.locator('.invite-box button', has_text='Save').click(); org.wait_for_timeout(1200)
    for i in range(1, 4):
        x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        if x.locator('.join-name').count() == 0:
            t = x.locator('app-join').inner_text(); print(f'joiner {i}:', t.replace('\n', ' | ')[:200])
            print('PASS' if 'raise the player limit' in t else 'FAIL'); break
        x.fill('.join-name', f'QA Cap{i}'); x.click('.join-go'); x.wait_for_timeout(1500)
