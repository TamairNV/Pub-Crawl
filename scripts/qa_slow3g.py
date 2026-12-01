"""Cold open of a real invite link on slow 3G (400 ms RTT, 400 kbps) through the PUBLIC address (Cloudflare, brotli),
twice: first visit and a repeat visit (service worker + cache)."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
PUBLIC = 'https://app.pub-crawler.uk'
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Slow')
    c = b.new_context(**PHONE); s3 = attach(c.new_page(), 'slow3g')
    cdp = c.new_cdp_session(s3); cdp.send('Network.enable')
    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 400, 'downloadThroughput': 50000, 'uploadThroughput': 50000})
    for run in ('first', 'repeat'):
        t0 = time.time(); s3.goto(PUBLIC + jpath, wait_until='commit'); s3.locator('.join-go').wait_for(timeout=90000)
        print(f'{run} visit: Let\'s go on screen after {time.time() - t0:.1f}s'); s3.wait_for_timeout(3000)
