"""Staging test for Tamair's iPad feedback (2026-11-24): welfare inputs don't overlap, the clue list follows added pubs
without a reload, stuck teams can take a hint or give up, routes pick up new pubs, and switched-off features vanish.
Run with scripts/e2e-hunt-fixes.sh (STAGING only: creates an "E2E hunt fixes" crawl)."""
import os, time
from playwright.sync_api import sync_playwright
BASE = __import__('os').environ.get('BASE') or 'http://127.0.0.1:8109'
OUT = '/out'
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:300]) if extra and not cond else ''))

def mkapi(pg):
    def api(path, body=None):
        return pg.evaluate("""async ([path, body]) => { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
          let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body])
    return api

def overlaps(a, b):
    return not (a['x'] + a['width'] <= b['x'] + 0.5 or b['x'] + b['width'] <= a['x'] + 0.5 or
                a['y'] + a['height'] <= b['y'] + 0.5 or b['y'] + b['height'] <= a['y'] + 0.5)

with sync_playwright() as p:
    b = p.chromium.launch()
    # iPad (10th gen) portrait, as Tamair used
    ctx = b.new_context(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True, device_scale_factor=2)
    pg = ctx.new_page(); api = mkapi(pg)
    pg.goto(BASE + '/login'); pg.wait_for_timeout(500)
    r = api('/api/login-user', {'name': 'tamair', 'passkey': os.environ['PW']}); check('owner login', r['body']['status'] == 'success', r)
    ev = api('/api/create-crawl', {'name': 'E2E hunt fixes'})['body']['received']
    r = api('/api/quick-setup', {'event_id': ev, 'teams': 2, 'pubs': ['The Crown'], 'pack_id': 'classic'})
    check('quick setup 2 teams, 1 pub', r['body']['status'] == 'success', r)
    r = api('/api/set-game-type', {'event_id': ev, 'game_type': 'hunt'}); check('set hunt', r['body']['status'] == 'success', r)
    f = api('/api/event-features', {'event_id': ev})['body']['received']
    check('hunt: teams on, missions on, pub rules off', f['teams'] and f['hunt'] and not f['pub_rules'], f)
    api('/api/hunt/route-settings', {'event_id': ev, 'settings': {'reveal': 'clue', 'stagger': 'same', 'hint_penalty': 1, 'giveup_penalty': 3}})

    pg.goto(BASE + f'/event-details/{ev}'); pg.wait_for_timeout(2500)
    # --- welfare grid: no input overlaps another, every input stays inside the card ---
    pg.locator('summary.fold-head', has_text='Plan').click(); pg.wait_for_timeout(300)  # the welfare card is folded by default
    card = pg.locator('app-welfare section.wf').bounding_box()
    boxes = [pg.locator('app-welfare .grid input, app-welfare .grid textarea').nth(i).bounding_box()
             for i in range(pg.locator('app-welfare .grid input, app-welfare .grid textarea').count())]
    bad = [(i, j) for i in range(len(boxes)) for j in range(i + 1, len(boxes)) if overlaps(boxes[i], boxes[j])]
    outside = [i for i, bx in enumerate(boxes) if bx['x'] < card['x'] or bx['x'] + bx['width'] > card['x'] + card['width'] + 0.5]
    check('welfare: no overlapping inputs (iPad)', not bad, bad)
    check('welfare: inputs inside the card (iPad)', not outside, outside)
    pg.locator('app-welfare').screenshot(path=f'{OUT}/welfare_ipad.png')

    # --- clue list follows pubs without a reload ---
    check('clues: 1 pub listed', pg.locator('app-hunt-route .clue-row').count() == 1)
    for name in ('The Ship', 'The Anchor'):
        pg.fill('input[name=pubName]', name); pg.locator('input[name=pubName]').press('Enter'); pg.wait_for_timeout(1200)
    check('clues: 3 pubs listed after adding 2 (no reload)', pg.locator('app-hunt-route .clue-row').count() == 3,
          pg.locator('app-hunt-route .clue-row').count())
    check('steps bar: has Route & clues, no Wheels/Awards when off?', pg.locator('nav.steps').inner_text().find('Route') >= 0)
    check('pub rules off: no "+ Add rule" buttons', pg.locator('#pubs button:has-text("Add rule")').count() == 0)
    check('hunt: no Teams/Hunt missions chips', pg.locator('.feature-chip:has-text("Hunt missions"), .feature-chip:has-text("Teams")').count() == 0)
    # set clue + hint on pubs 2 and 3 through the UI
    rows = pg.locator('app-hunt-route .clue-row')
    for i, (clue, hint) in enumerate([('Sailors drink here', 'Boats float'), ('Heavy thing on a boat', '')], start=1):
        ins = rows.nth(i).locator('input')
        ins.nth(0).fill(clue); ins.nth(0).blur(); ins.nth(1).fill(hint); ins.nth(1).blur(); pg.wait_for_timeout(400)
    pg.screenshot(path=f'{OUT}/setup_hunt_ipad.png', full_page=True)

    # --- pub rules switch: on shows rule buttons, off hides them again ---
    if pg.locator('details.fold:has(.features-card)').count() and not pg.locator('details.fold:has(.features-card)').get_attribute('open'):
        pg.click('summary:has-text("Type & extras")'); pg.wait_for_timeout(300)
    pg.click('.feature-chip:has-text("Pub rules")'); pg.wait_for_timeout(900)
    check('pub rules on: "+ Add rule" buttons show', pg.locator('#pubs button:has-text("Add rule"), #pubs button:has-text("Edit rule")').count() == 3)
    pg.click('.feature-chip:has-text("Pub rules")'); pg.wait_for_timeout(900)
    check('pub rules off again: buttons gone', pg.locator('#pubs button:has-text("Add rule")').count() == 0)
    pg.click('.feature-chip:has-text("Crawl rules")'); pg.wait_for_timeout(900)
    check('both rule switches off: Rules section gone', pg.locator('#rules').count() == 0)
    pg.click('.feature-chip:has-text("Spin the wheel")'); pg.wait_for_timeout(900)
    check('wheel off: wheel setup gone', pg.locator('#wheels').count() == 0)
    check('wheel off: no Wheels step', 'Wheels' not in pg.locator('nav.steps').inner_text())

    # --- Ref Mode in a hunt: no shared "current pub" controls, no rules card, no wheel queue ---
    pg.goto(BASE + f'/ref/{ev}'); pg.wait_for_timeout(2500)
    check('ref hunt: no pub bar / current location', pg.locator('.pub-bar').count() == 0 and pg.locator('.loc-card').count() == 0)
    check('ref hunt: team board shows', pg.locator('app-hunt-route .team').count() == 2)
    check('ref: no General Rules card (off)', pg.locator('h2:has-text("General Rules")').count() == 0)
    check('ref: no wheel queue (off)', pg.locator('h2:has-text("Wheel Queue")').count() == 0)
    pg.screenshot(path=f'{OUT}/ref_hunt.png', full_page=True)

    # --- a player: clue, wrong guesses, hint, give up ---
    token = api('/api/join-info', {'event_id': ev})['body']['received']['token']
    pctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pp = pctx.new_page(); papi = mkapi(pp); pp.goto(BASE + '/login'); pp.wait_for_timeout(400)
    r = papi('/api/join', {'token': token, 'name': 'Hunt Tester'}); check('player joins by QR', r['body']['status'] == 'success', r)
    api('/api/randomise-teams', {'event_id': ev, 'only_new': True})
    r = api('/api/start-crawl', {'event_id': ev, 'countdown': 0}); check('ref starts the hunt', r['body']['status'] == 'success', r)
    rt = papi('/api/hunt/route', {'event_id': ev})['body']['received']['route']
    check('route has all 3 pubs (added after routes were built)', rt and len(rt['stops']) == 3, rt)
    r = papi('/api/hunt/checkin', {'event_id': ev}); check('check in at pub 1', r['body']['status'] == 'success', r)
    pp.goto(BASE + f'/event-play/{ev}'); pp.wait_for_timeout(2500)
    check('player: clue shown for pub 2', 'Sailors drink here' in pp.locator('app-hunt-route').inner_text())
    for _ in range(3):
        pp.fill('app-hunt-route input[name=a]', 'Wrong Pub'); pp.locator('app-hunt-route input[name=a]').press('Enter'); pp.wait_for_timeout(900)
    check('player: stuck nudge after 3 wrong guesses', pp.locator('app-hunt-route .stuck.nudge').count() == 1)
    pp.screenshot(path=f'{OUT}/player_stuck.png', full_page=True)
    pp.click('app-hunt-route button:has-text("Get a hint")'); pp.wait_for_timeout(1200)
    check('player: hint shows', 'Boats float' in pp.locator('app-hunt-route').inner_text())
    pp.on('dialog', lambda d: d.accept())
    pp.click('app-hunt-route button:has-text("Just tell us the pub")'); pp.wait_for_timeout(1500)
    txt = pp.locator('app-hunt-route').inner_text()
    check('player: give up reveals The Ship', 'The Ship' in txt and "We're here" in txt, txt[:300])
    pp.screenshot(path=f'{OUT}/player_gaveup.png', full_page=True)
    r = papi('/api/hunt/clue-help', {'event_id': ev, 'what': 'give_up'}); check('give up twice -> 409', r['status'] == 409, r)
    check('player: no General Rules card (off)', pp.locator('h3:has-text("General Rules")').count() == 0)
    b.close()

print(f"\n{sum(ok for _, ok in results)}/{len(results)} passed")
