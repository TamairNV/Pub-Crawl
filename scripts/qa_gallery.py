"""Journey: photos on an Android phone in a Society crawl: empty gallery, upload 3 photos, see them, open one, pick two, save."""
import os, re
from playwright.sync_api import sync_playwright
from qa_lib import *
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Photos')
    c = b.new_context(user_agent=UA, accept_downloads=True, **PHONE); pg = attach(c.new_page(), 'android')
    pg.goto(BASE + jpath); pg.wait_for_load_state('networkidle'); pg.fill('.join-name', 'QA Yas'); pg.click('.join-go'); pg.wait_for_timeout(2000)
    pg.goto(f'{BASE}/map-view/{ev}'); pg.wait_for_timeout(2500); shot(pg, '01_gallery_empty', note=pg.locator('body').inner_text()[200:420].replace('\n', ' | '))
    img = open('/s/qa_photo.jpg', 'rb').read()
    pg.locator('input[type=file]').set_input_files(files=[{'name': f'p{i}.jpg', 'mimeType': 'image/jpeg', 'buffer': img} for i in range(3)])
    pg.wait_for_timeout(9000); shot(pg, '02_uploaded', note=pg.locator('body').inner_text()[200:400].replace('\n', ' | '))
    tiles = pg.locator('.tile, [class*=tile]'); print('tiles:', tiles.count())
    if tiles.count():
        tiles.first.click(); pg.wait_for_timeout(1200); shot(pg, '03_viewer', note='save button: ' + pg.locator('.g-btn.go').first.inner_text())
        pg.keyboard.press('Escape'); pg.locator('button[aria-label="Close"]').first.click() if pg.locator('button[aria-label="Close"]').count() else None; pg.wait_for_timeout(500)
        pg.click('text=Select'); pg.wait_for_timeout(400); tiles.nth(0).click(); tiles.nth(1).click(); pg.wait_for_timeout(400)
        shot(pg, '04_picked', note=pg.locator('.g-btn.go').last.inner_text())
        n = 0
        try:
            with pg.expect_download(timeout=8000) as d: pg.locator('.g-btn.go').last.click()
            n = 1; print('download started:', d.value.suggested_filename)
        except Exception as e: print('no download:', str(e)[:120])
        pg.wait_for_timeout(2000); shot(pg, '05_after_save')
    done()
