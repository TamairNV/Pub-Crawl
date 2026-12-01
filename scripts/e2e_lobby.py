"""Staging test for the lobby + Start button, with the messy cases: someone joins before there are teams,
someone joins after the start, an accidental start is undone, phones see the countdown without reloading,
everyone's first stop is a riddle, and a rules crawl starts by itself when the ref scores.
Run with scripts/e2e-lobby.sh (STAGING only: creates "E2E lobby" crawls)."""
import os, time
from playwright.sync_api import sync_playwright
BASE = __import__('os').environ.get('BASE') or 'http://127.0.0.1:8109'; OUT = '/out'; results = []
def check(name, cond, extra=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:300]) if extra and not cond else ''))
def mkapi(pg):
    def api(path, body=None):
        return pg.evaluate("""async ([path, body]) => { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
          let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body])
    return api

with sync_playwright() as p:
    b = p.chromium.launch()
    oc = b.new_context(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True); og = oc.new_page(); api = mkapi(og)
    og.goto(BASE + '/login'); og.wait_for_timeout(400)
    og.fill('input[name=username]', 'tamair'); og.fill('input[name=password]', os.environ['PW']); og.click('button[type=submit]'); og.wait_for_timeout(2000)
    ev = api('/api/create-crawl', {'name': 'E2E lobby'})['body']['received']
    for n in ('The Crown', 'The Ship', 'The Anchor'):
        api('/api/add-new-location', {'event_id': ev, 'name': n})
    api('/api/set-game-type', {'event_id': ev, 'game_type': 'hunt'})
    st = api('/api/hunt/route', {'event_id': ev})['body']['received']['settings']
    check('new hunt has riddles on by default', st['reveal'] == 'clue', st)
    api('/api/hunt/route-settings', {'event_id': ev, 'settings': {'stagger': 'rotate'}})
    pubs = api('/api/hunt/route', {'event_id': ev})['body']['received']['pubs']
    clue_to_pub = {}
    for pb, clue in zip(pubs, ('Royal headwear', 'Floats on water', 'Keeps a boat still')):
        clue_to_pub[clue] = pb['name']
        api('/api/hunt/set-clue', {'event_id': ev, 'pub_id': pb['id'], 'clue': clue, 'answers': '', 'hint': ''})
    lob = api('/api/lobby', {'event_id': ev})['body']['received']
    check('ref lobby: no pubs missing a riddle', lob['manage']['riddles'] and lob['manage']['no_clue'] == [], lob['manage'])
    check('new crawl waits in the lobby', lob['started'] is False and lob['starts_in_ms'] == 0, lob)
    r = api('/api/start-crawl', {'event_id': ev}); check('hunt with no teams: Start refused', r['status'] == 409, r)
    token = api('/api/join-info', {'event_id': ev})['body']['received']['token']

    def player(name):
        c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pg = c.new_page(); a = mkapi(pg)
        pg.goto(BASE + '/login'); pg.wait_for_timeout(300)
        r = a('/api/join', {'token': token, 'name': name}); assert r['body']['status'] == 'success', r
        return pg, a

    pa, aa = player('Early Amy')          # joins before any team exists -> no team
    for t, col in (('Reds', '#ef4444'), ('Blues', '#3b82f6')):
        api('/api/save-new-team', {'event_id': ev, 'name': t, 'colour': col})
    pb_, ab = player('Bob')               # lands in the smallest team
    lob = api('/api/lobby', {'event_id': ev})['body']['received']['manage']
    check('ref lobby: 2 players, Amy has no team', lob['players'] == 2 and lob['no_team'] == ['Early Amy'], lob)

    pa.goto(BASE + f'/event-play/{ev}'); pa.wait_for_timeout(2500)
    check('player lobby card shows', pa.locator('app-lobby .lb').count() == 1 and 'Waiting for the start' in pa.locator('app-lobby').inner_text())
    check('player lobby: "No team yet" item', 'No team yet' in pa.locator('app-lobby').inner_text())
    check('no riddle before start', pa.locator('app-hunt-route .hr').count() == 0)
    check('check-in before start refused', aa('/api/hunt/checkin', {'event_id': ev})['status'] == 409)
    check('solve before start refused', aa('/api/hunt/solve-clue', {'event_id': ev, 'answer': 'x'})['status'] == 409)
    pa.screenshot(path=f'{OUT}/lobby_player.png', full_page=True)

    # ---- the ref presses Start in Ref Mode ----
    og.goto(BASE + f'/ref/{ev}'); og.wait_for_timeout(2500)
    og.locator('app-lobby').screenshot(path=f'{OUT}/lobby_ref.png')
    check('ref sees the Start button', og.locator('app-lobby button.start').count() == 1)
    og.on('dialog', lambda d: d.accept())
    og.click('app-lobby button.start'); og.wait_for_timeout(1500)
    check('ref sees the countdown', og.locator('app-lobby .count').count() == 1)
    pa.wait_for_timeout(3500)  # Amy's phone polls every 3 s: countdown arrives without a reload
    check("player's phone shows the countdown (no reload)", pa.locator('app-lobby .count').count() == 1)
    pa.screenshot(path=f'{OUT}/lobby_countdown.png')
    pa.wait_for_timeout(9000)
    txt = pa.locator('app-hunt-route').inner_text() if pa.locator('app-hunt-route .hr').count() else ''
    check('after the countdown Amy sees her first riddle', any(c in txt for c in ('Royal headwear', 'Floats on water', 'Keeps a boat still')), txt[:200])
    pa.screenshot(path=f'{OUT}/lobby_go.png', full_page=True)
    check('leaderboard shows Amy in her new team (no reload)', 'Early Amy' in ' '.join(pa.locator('.team-card').all_inner_texts()))
    rt = aa('/api/hunt/route', {'event_id': ev})['body']['received']
    check('Amy was put in a team at the start', rt['team_id'] is not None)
    check('first stop is a riddle (name hidden)', rt['route']['stops'][0]['name'] is None and rt['route']['stops'][0]['clue'], rt['route']['stops'][0])
    check('ref: Start again is a no-op (double tap)', api('/api/start-crawl', {'event_id': ev})['body']['status'] == 'success')

    # ---- late joiner ----
    pc, ac = player('Late Carl')
    rt = ac('/api/hunt/route', {'event_id': ev})['body']['received']
    check('late joiner gets a team and a riddle straight away', rt['team_id'] and rt['route'] and rt['route']['stops'][0]['clue'], rt.get('route'))

    # ---- accidental start: undo, then can't undo after a check-in ----
    r = api('/api/unstart-crawl', {'event_id': ev}); check('undo start before any check-in', r['body']['status'] == 'success', r)
    check('after undo the riddles are hidden again', aa('/api/hunt/route', {'event_id': ev})['body']['received']['route'] is None)
    api('/api/start-crawl', {'event_id': ev, 'countdown': 0})
    first = aa('/api/hunt/route', {'event_id': ev})['body']['received']['route']['stops'][0]
    pubname = clue_to_pub[first['clue']]
    check('solve the first riddle', aa('/api/hunt/solve-clue', {'event_id': ev, 'answer': pubname})['body']['received']['correct'])
    check('check in at the first stop', aa('/api/hunt/checkin', {'event_id': ev})['body']['status'] == 'success')
    r = aa('/api/hunt/undo-checkin', {'event_id': ev})
    check('wrong pub: undo the check-in', r['body']['status'] == 'success' and r['body']['received']['pub'] == pubname, r)
    rt = aa('/api/hunt/route', {'event_id': ev})['body']['received']['route']
    check('after undo: heading there again, name still shown (no re-solve)', rt['here_seq'] is None and rt['stops'][0]['name'] == pubname, rt['stops'][0])
    aa('/api/hunt/checkin', {'event_id': ev})
    pa.goto(BASE + f'/event-play/{ev}'); pa.wait_for_timeout(2500)
    check('player sees "Wrong pub? Go back"', pa.locator('app-hunt-route button.back').count() == 1)
    check('undo refused once a team has checked in', api('/api/unstart-crawl', {'event_id': ev})['status'] == 409)

    # ---- rules crawl: no Start pressed, the ref's first point starts it ----
    ev2 = api('/api/create-crawl', {'name': 'E2E lobby rules'})['body']['received']
    api('/api/quick-setup', {'event_id': ev2, 'teams': 2, 'pubs': ['The Crown'], 'pack_id': 'classic'})
    check('rules crawl starts in the lobby', api('/api/lobby', {'event_id': ev2})['body']['received']['started'] is False)
    tok2 = api('/api/join-info', {'event_id': ev2})['body']['received']['token']
    c2 = b.new_context().new_page(); a2 = mkapi(c2); c2.goto(BASE + '/login'); c2.wait_for_timeout(300)
    uid = a2('/api/join', {'token': tok2, 'name': 'Dee'})['body']['received']['profile']['id']
    api('/api/give-user-points', {'event_id': ev2, 'user_id': uid, 'points': 1})
    check("rules crawl: ref's first point starts it", api('/api/lobby', {'event_id': ev2})['body']['received']['started'] is True)
    b.close()
print(f"\n{sum(results)}/{len(results)} passed")
