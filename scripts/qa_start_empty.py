"""Check: with nobody in, Start is disabled and the lobby says to share the invite; with one player it works."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Empty Start')
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500)
    d0 = org.locator('app-lobby button.start').is_disabled(); msg = org.locator('app-lobby', has_text="Nobody's in yet").count()
    shot(org, '01_empty_lobby')
    x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle'); x.fill('.join-name', 'QA Zed'); x.click('.join-go'); x.wait_for_timeout(1500)
    org.wait_for_timeout(4000); d1 = org.locator('app-lobby button.start').is_disabled()
    print(('PASS' if (d0, msg, d1) == (True, 1, False) else 'FAIL') + f' empty start: disabled={d0} message={msg}; after a join disabled={d1}')
