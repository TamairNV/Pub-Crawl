import os, re
from playwright.sync_api import sync_playwright
import sys; sys.path.insert(0, '/s')
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'])
    for name, vp in [('join_390', PHONE), ('join_se', dict(viewport={'width': 375, 'height': 667}, is_mobile=True, has_touch=True, device_scale_factor=2)), ('join_ipad', IPAD)]:
        pg = attach(b.new_context(**vp).new_page(), name); pg.goto(BASE + jpath); pg.wait_for_load_state('networkidle')
        go = pg.locator('.join-go').bounding_box(); shot(pg, name, note=f"Let's go bottom {int(go['y']+go['height'])} / {vp['viewport']['height']}")
