"""Journey: a scavenger-hunt team. Organiser picks Scavenger hunt in the wizard, writes riddles on Crawl Setup, players
join as a team, the ref starts it, the team reads the riddle, guesses wrong, guesses right, checks in, gets the next riddle."""
import os, re, time
from playwright.sync_api import sync_playwright
from qa_lib import *
CODE = os.environ['CODE']; RUN = os.environ['RUN']
PUBS = ['The Crown', 'The Ship', 'The Anchor', 'The Bridge']
RIDDLES = {'The Crown': 'A royal head-wear', 'The Ship': 'Sailors sail me', 'The Anchor': 'Heavy thing off a boat', 'The Bridge': 'Cross me over the river'}

with sync_playwright() as p:
    b = p.chromium.launch()
    org, ev, jpath = make_crawl(b, CODE, RUN, name='QA Hunt Night', pubs='\n'.join(PUBS), shots=True, game='Scavenger')
    shot(org, '01_setup', note='riddle banner: ' + str(org.locator('.next-banner', has_text='riddle').count()))
    if org.locator('.next-banner', has_text='riddle').count():
        org.locator('.next-banner', has_text='riddle').locator('button').click(); org.wait_for_timeout(1200)
        print('banner button lands on the riddles: first riddle box top at', org.evaluate("() => Math.round(document.querySelector('app-hunt-route .clue-row').getBoundingClientRect().top)"), 'px of 844')
    y = org.evaluate("() => { const e = document.querySelector('app-hunt-route .clue-row'); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }")
    print('first riddle box at y =', y, '(phone screens:', round(y / 844, 1) if y else None, ')')
    rows = org.locator('app-hunt-route .clue-row'); n = rows.count(); print('riddle rows', n)
    for i in range(n):
        name = rows.nth(i).inner_text().split('\n')[0]
        key = next((k for k in RIDDLES if k in rows.nth(i).inner_text()), None)
        inp = rows.nth(i).locator('input').first; inp.fill(RIDDLES.get(key, 'A pub')); inp.blur(); org.wait_for_timeout(500)
    org.wait_for_timeout(9000); rows.first.scroll_into_view_if_needed(); shot(org, '02_riddles_written', note='riddle banner after writing all: ' + str(org.locator('.next-banner', has_text='riddle').count()))

    team = []
    for nm in ['QA Hal', 'QA Ivy']:
        c = b.new_context(**PHONE); x = attach(c.new_page(), nm); x.goto(BASE + jpath); x.wait_for_load_state('networkidle')
        x.fill('.join-name', nm)
        if nm == 'QA Hal': shot(x, '03_join')
        chip = x.locator('.team-chip').nth(1); chip.click()   # both in the first team
        x.click('.join-go'); x.wait_for_url(re.compile(r'.*/event-play/.*')); x.wait_for_timeout(2000); team.append(x)
    pl = team[0]; shot(pl, '04_player_lobby')
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(3000); shot(org, '05_ref_lobby')
    org.locator('app-lobby button', has_text=re.compile('Start', re.I)).first.click(); pl.wait_for_timeout(13000)
    shot(pl, '06_player_riddle'); shot(org, '07_ref_board')
    nxt = pl.locator('app-hunt-route .next').first
    txt = nxt.inner_text() if nxt.count() else ''
    print('player next card:', txt[:200].replace('\n', ' | '))
    clue = next((k for k, v in RIDDLES.items() if v in txt), None); print('riddle is for', clue)
    if pl.locator('app-hunt-route input[name=a]').count():
        pl.fill('app-hunt-route input[name=a]', 'The Wrong Pub'); pl.locator('app-hunt-route form.ans button[type=submit]').click(); pl.wait_for_timeout(1500)
        shot(pl, '08_wrong_guess', note=pl.locator('app-hunt-route').first.inner_text()[-150:].replace('\n', ' | '))
        pl.fill('app-hunt-route input[name=a]', (clue or 'The Crown').lower().replace('the ', '')); pl.locator('app-hunt-route form.ans button[type=submit]').click(); pl.wait_for_timeout(2000)
        shot(pl, '09_right_guess', note=pl.locator('app-hunt-route').first.inner_text()[:150].replace('\n', ' | '))
        mate = team[1]; t_solve = time.time(); seen = None
        for _ in range(30):
            mate.wait_for_timeout(500)
            if "We're here" in mate.locator('app-hunt-route .next').first.inner_text(): seen = round(time.time() - t_solve, 1); break
        print('teammate saw the solve after', seen, 's')
        shot(mate, '10_teammate_sees', note=mate.locator('app-hunt-route').first.inner_text()[:150].replace('\n', ' | '))
        here = pl.locator("app-hunt-route button", has_text="We're here")
        if here.count():
            here.first.click(); pl.wait_for_timeout(2500); shot(pl, '11_checked_in', note=pl.locator('app-hunt-route').first.inner_text()[:200].replace('\n', ' | '))
    org.wait_for_timeout(3000); shot(org, '12_ref_board_after')
    done()
