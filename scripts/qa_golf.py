"""Journey: pub golf. Organiser picks Pub golf in the wizard, checks pars, 3 players join, ref starts and enters sips and a
penalty for hole 1, players enter their own sips on hole 2; everyone checks the board and the you-card."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']

with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Golf Day', pubs='The Crown\nThe Ship\nThe Anchor', shots=True, game='golf')
    shot(org, '01_setup')
    y = org.evaluate("() => { const e = [...document.querySelectorAll('h2')].find(h => h.innerText.includes('Pub golf pars')); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }")
    print('pars card at y =', y)
    players = []
    for nm in ['QA Jo', 'QA Kit', 'QA Lou']:
        c = b.new_context(**PHONE); x = attach(c.new_page(), nm); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        x.fill('.join-name', nm); x.click('.join-go'); x.wait_for_url(re.compile(r'.*/event-play/.*')); x.wait_for_timeout(1500); players.append(x)
    jo = players[0]; shot(jo, '02_player_lobby')
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(3000); shot(org, '03_ref_lobby')
    org.locator('app-lobby button', has_text=re.compile('Start', re.I)).first.click(); org.wait_for_timeout(12000)
    shot(org, '04_ref_golf')
    golf = org.locator('app-pub-golf')
    y = org.evaluate("() => { const e = document.querySelector('app-pub-golf'); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }")
    print('ref golf card at y =', y, ' screens', round(y / 844, 1) if y else None)
    bad_taps = []
    # a ref taps the same spot repeatedly: every tap must land on the same player
    for i, n in enumerate([4, 5, 3]):
        before = golf.locator('.r-row').nth(i).locator('.r-name').inner_text().split('\n')[0]
        for _ in range(n): golf.locator('.r-row').nth(i).locator('.st.plus').click(); org.wait_for_timeout(120)
        after = golf.locator('.r-row').nth(i).locator('.r-name').inner_text().split('\n')[0]
        sips = golf.locator('.r-row').filter(has_text=before).locator('.num').inner_text()
        ok = before == after and sips == str(n); bad_taps.append(not ok)
        print(f'row {i}: tapped {n}x on {before!r}; row now {after!r}; {before} has {sips} sips', 'OK' if (before == after and sips == str(n)) else 'WRONG PLAYER')
    golf.locator('.r-row').nth(1).locator('.pen').click(); org.wait_for_timeout(2500)
    golf.scroll_into_view_if_needed(); shot(org, '05_ref_scored_hole1', note=golf.inner_text()[:300].replace('\n', ' | '))
    jo.wait_for_timeout(9000); shot(jo, '06_player_after_hole1', note=jo.locator('app-pub-golf').first.inner_text()[:300].replace('\n', ' | ') if jo.locator('app-pub-golf').count() else 'NO GOLF CARD')
    # ref moves to hole 2, player enters own sips
    org.click('button[aria-label="Next pub"]'); org.wait_for_timeout(2000); jo.wait_for_timeout(9000)
    me = jo.locator('app-pub-golf .me-score')
    print('player can score themselves:', me.count())
    if me.count():
        for _ in range(3): me.locator('.st.plus').first.click(); jo.wait_for_timeout(150)
        jo.wait_for_timeout(2500); shot(jo, '07_player_self_scored', note=jo.locator('app-pub-golf').first.inner_text()[:300].replace('\n', ' | '))
    org.wait_for_timeout(9000); shot(org, '08_ref_after_self_score', note=org.locator('app-pub-golf').first.inner_text()[:300].replace('\n', ' | '))
    one = {'ref +/- points': org.locator('button[aria-label="Give a point"]').count(),
           'ref points standings': org.locator('text=Team Standings').count(),
           'ref wheel/missions': org.locator('text=Deal secret missions').count(),
           'player points you-card': jo.locator('.me-card').count(),
           'player points leaderboard': jo.locator('.team-card').count()}
    print('golf one-score check (all should be 0):', one)
    if any(one.values()): bad_taps.append(True)
    jo.goto(f'{BASE}/recap/{ev}'); jo.wait_for_timeout(3000); shot(jo, '09_recap', note=jo.locator('app-recap').inner_text()[:300].replace('\n', ' | '))
    done()
    if any(bad_taps): raise SystemExit('FAIL: golf taps landed on the wrong player')
    print('PASS golf: repeated taps stay on one player')
