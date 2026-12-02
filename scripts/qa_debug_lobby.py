import os, json
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Debug', game='Scavenger')
    r = api(org, '/api/lobby', {'event_id': ev})['body']['received']
    print('started_at', r.get('started_at'), 'game', r.get('game_type'), 'manage keys', sorted((r.get('manage') or {}).keys()), 'riddles', (r.get('manage') or {}).get('riddles'), 'no_clue', (r.get('manage') or {}).get('no_clue'))
    print('gameType on page:', org.evaluate("() => document.querySelector('.game-type.on')?.innerText"))
