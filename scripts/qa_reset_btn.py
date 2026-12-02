"""Check: 'Reset scores' is hidden on a new crawl and shows once the crawl has started."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Reset')
    before = org.locator('button', has_text='Reset scores').count()
    x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle'); x.fill('.join-name', 'QA Wes'); x.click('.join-go'); x.wait_for_timeout(1500)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500); org.locator('app-lobby button.start').click(); org.wait_for_timeout(12000)
    org.goto(f'{BASE}/event-details/{ev}'); org.wait_for_timeout(2500)
    after = org.locator('button', has_text='Reset scores').count()
    print(('PASS' if (before, after) == (0, 1) else 'FAIL') + f' reset scores: new crawl {before}, started {after}')
