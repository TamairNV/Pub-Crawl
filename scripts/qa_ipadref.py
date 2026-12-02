"""Journey: the ref runs the night from an iPad (portrait 820x1180 and landscape 1180x820): lobby, start, scoring, moving pubs."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, CODE, RUN, name='QA iPad Ref')
    for i in range(1, 9):
        x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle'); x.fill('.join-name', f'QA Pad{i}'); x.click('.join-go'); x.wait_for_timeout(700)
    for name, vp in [('portrait', IPAD), ('landscape', dict(viewport={'width': 1180, 'height': 820}, is_mobile=True, has_touch=True))]:
        c = b.new_context(storage_state=org.context.storage_state(), **vp); pg = attach(c.new_page(), name)
        pg.goto(f'{BASE}/ref/{ev}'); pg.wait_for_timeout(3000); shot(pg, f'{name}_01_lobby')
        if name == 'portrait':
            pg.locator('app-lobby button.start').click(); pg.wait_for_timeout(12000)
        rows = pg.locator('button[aria-label="Give a point"]'); print(name, '+ buttons:', rows.count(), 'size', rows.first.bounding_box())
        rows.first.click(); pg.wait_for_timeout(800); shot(pg, f'{name}_02_scoring')
        bar = pg.locator('.pub-bar').first.bounding_box(); print(name, 'pub bar', bar)
    done()
