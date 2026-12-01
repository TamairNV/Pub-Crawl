"""Cold open of an invite link on slow 3G against a preview (BASE), served gzip-free locally, so compare runs of
this script with each other, not with the public site. Then join and time the switch to the crawl screen."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Slow Local')
    c = b.new_context(**PHONE); s3 = attach(c.new_page(), 'slow3g')
    cdp = c.new_cdp_session(s3); cdp.send('Network.enable')
    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 400, 'downloadThroughput': 50000, 'uploadThroughput': 50000})
    t0 = time.time(); s3.goto(BASE + jpath, wait_until='commit'); s3.locator('.join-go').wait_for(timeout=90000)
    print(f"cold open: Let's go on screen after {time.time() - t0:.1f}s")
    s3.wait_for_timeout(8000)  # a person typing their name; background preloading runs meanwhile
    s3.fill('.join-name', 'QA Slow'); t0 = time.time(); s3.click('.join-go')
    s3.wait_for_url(re.compile(r'.*/event-play/.*'), timeout=90000); s3.locator('app-lobby section').first.wait_for(timeout=90000)
    print(f"join -> crawl screen showing after {time.time() - t0:.1f}s")
