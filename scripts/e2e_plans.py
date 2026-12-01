"""Staging end-to-end test for plans, limits, payments state, society name and password rules.
Run with scripts/e2e-plans.sh (STAGING only: it creates an "E2E plans test" crawl and marks it paid in the staging DB,
because paying on Stripe's hosted page needs a human)."""
import os, json, re, time, sys
from playwright.sync_api import sync_playwright
BASE = __import__('os').environ.get('BASE') or 'http://127.0.0.1:8109'
OUT = '/out'
PUBLIC = 'https://staging.pub-crawler.uk'
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:200]) if extra and not cond else ''))

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    def api(path, body=None):
        return pg.evaluate("""async ([path, body]) => { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
          let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body])
    pg.goto(BASE + '/login'); pg.wait_for_timeout(600)

    # --- password rules (sign-up) ---
    u = 'e2e' + str(int(time.time()))[-6:]
    r = api('/api/create-user', {'name': u, 'passkey': 'short1'}); check('signup rejects <8 chars', r['status'] == 400, r)
    r = api('/api/create-user', {'name': u, 'passkey': 'longpassword'}); check('signup rejects no number', r['status'] == 400, r)
    r = api('/api/create-user', {'name': u, 'passkey': 'goodpass1'}); check('signup accepts goodpass1', r['body']['status'] == 'success', r)

    # --- login as owner ---
    r = api('/api/login-user', {'name': 'tamair', 'passkey': os.environ['PW']}); check('owner login', r['body']['status'] == 'success', r['status'])
    r = api('/api/create-crawl', {'name': 'E2E plans test'}); ev = r['body']['received']; check('create crawl', r['body']['status'] == 'success', r)
    r = api('/api/quick-setup', {'event_id': ev, 'teams': 4, 'pubs': ['The Crown', 'The Ship'], 'pack_id': 'classic', 'features': {'photos': True}})
    check('free: quick setup caps teams at 3', r['body']['received']['teams'] == 3 and r['body']['received']['note'], r)
    r = api('/api/save-new-team', {'event_id': ev, 'name': 'Fourth', 'colour': '#000000'})
    check('free: 4th team -> 402 with upgrade', r['status'] == 402 and r['body'].get('upgrade', {}).get('limit') == 'teams', r)
    for i in range(8):
        r = api('/api/add-guest-player', {'event_id': ev, 'name': f'Guest {i+1}'})
    check('free: 8 players fit', r['body']['status'] == 'success', r)
    r = api('/api/add-guest-player', {'event_id': ev, 'name': 'Guest 9'})
    check('free: 9th player -> 402', r['status'] == 402 and r['body']['upgrade']['limit'] == 'players', r)
    r = api('/api/add-event-ref', {'event_id': ev, 'name': 'demo-ref'})
    check('free: co-ref -> 402', r['status'] == 402 and r['body']['upgrade']['limit'] == 'refs', r)
    r = api('/api/set-event-features', {'event_id': ev, 'features': {'photos': True}})
    check('free: switching photos on -> 402', r['status'] == 402 and r['body']['upgrade']['limit'] == 'media', r)
    r = api('/api/event-features', {'event_id': ev})
    check('free: photos reported off + locked', r['body']['received']['photos'] is False and 'photos' in r['body']['received']['_locked'], r)
    r = api('/api/payments/status', {'event_id': ev}); s = r['body']['received']
    check('status: free plan, buyable group+society', s['plan'] == 'free' and s['buyable'] == ['group', 'society'] and s['usage']['players'] == 8, s)
    r = api('/api/set-society-name', {'event_id': ev, 'name': 'Nope'}); check('free: society name -> 402', r['status'] == 402, r)

    # UI: the plan popup when adding a 4th team
    pg.goto(BASE + f'/event-details/{ev}'); pg.wait_for_timeout(2500)
    pg.screenshot(path=f'{OUT}/e2e_setup_free.png', full_page=True)
    pg.fill('input[name=teamName]', 'Fourth'); pg.click('form.inline-form button[type=submit]'); pg.wait_for_timeout(900)
    check('UI: plan popup shows on team limit', pg.locator('app-plan-prompt .pp').count() == 1)
    pg.screenshot(path=f'{OUT}/e2e_popup.png')
    pg.click('.pp-btn.go'); pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{OUT}/e2e_plans.png')

    def pay(tier):
        r = api('/api/payments/checkout', {'event_id': ev, 'tier': tier}); url = (r['body'].get('received') or {}).get('url') if r['body'] else None
        check(f'{tier}: checkout url', bool(url), r)
        # Paying on Stripe's hosted page needs a human; the test marks the crawl paid in the STAGING DB instead.
        open(f'{OUT}/paywait_{tier}', 'w').write(ev)
        for _ in range(60):
            if os.path.exists(f'{OUT}/paydone_{tier}'): break
            time.sleep(1)
        return f'{PUBLIC}/event-details/{ev}?paid=1'

    back = pay('group')
    if back:
        # The real browser flow: come back to the setup page with ?paid=1&session_id=…
        pg.goto(BASE + back[len(PUBLIC):]); pg.wait_for_timeout(5000)
        pg.screenshot(path=f'{OUT}/e2e_after_group.png', full_page=False)
        s = api('/api/payments/status', {'event_id': ev})['body']['received']
        check('group: crawl now on group plan', s['paid'] and s['plan'] == 'group' and s['buyable'] == ['upgrade'], s)
        r = api('/api/save-new-team', {'event_id': ev, 'name': 'Fourth', 'colour': '#000000'}); check('group: 4th team OK', r['body']['status'] == 'success', r)
        for i in range(8, 10):
            r = api('/api/add-guest-player', {'event_id': ev, 'name': f'Guest {i+1}'})
        check('group: up to 10 players', r['body']['status'] == 'success', r)
        r = api('/api/add-guest-player', {'event_id': ev, 'name': 'Guest 11'}); check('group: 11th player -> 402 need society', r['status'] == 402 and r['body']['upgrade']['need'] == 'society', r)
        r = api('/api/add-event-ref', {'event_id': ev, 'name': 'demo-ref'}); check('group: 1 co-ref OK', r['body']['status'] == 'success', r)
        r = api('/api/add-event-ref', {'event_id': ev, 'name': u}); check('group: 2nd co-ref -> 402', r['status'] == 402, r)
        r = api('/api/set-event-features', {'event_id': ev, 'features': {'photos': True}}); check('group: photos on', r['body']['received']['photos'] is True, r)
        r = api('/api/set-player-cap', {'event_id': ev, 'max_players': 40}); check('group: cap above 10 -> 402', r['status'] == 402, r)

        back2 = pay('upgrade')
        if back2:
            pg.goto(BASE + back2[len(PUBLIC):]); pg.wait_for_timeout(5000)
            s = api('/api/payments/status', {'event_id': ev})['body']['received']
            check('upgrade: crawl now society', s['plan'] == 'society' and s['tier'] == 'society' and s['buyable'] == [], s)
            pg.screenshot(path=f'{OUT}/e2e_after_upgrade.png', full_page=False)
            pg.fill('#soc-name', 'Newcastle Uni Hiking Society'); pg.click('.society button[type=submit]'); pg.wait_for_timeout(1200)
            s = api('/api/payments/status', {'event_id': ev})['body']['received']
            check('society name saved', s['society_name'] == 'Newcastle Uni Hiking Society', s)
            r = api('/api/add-guest-player', {'event_id': ev, 'name': 'Guest 11'}); check('society: 11th player OK', r['body']['status'] == 'success', r)
            r = api('/api/add-event-ref', {'event_id': ev, 'name': u}); check('society: 2nd co-ref OK', r['body']['status'] == 'success', r)
            d = api('/api/get-event-details', {'event_id': ev})['body']['received']
            check('event details carry society name', d['event'].get('society_name') == 'Newcastle Uni Hiking Society', d['event'])
            pg.goto(BASE + f'/reveal/{ev}'); pg.wait_for_timeout(1500); pg.screenshot(path=f'{OUT}/e2e_reveal_idle.png')
            pg.click('.r-btn.big'); pg.wait_for_timeout(900); pg.screenshot(path=f'{OUT}/e2e_reveal_count.png')
            pg.wait_for_timeout(2600); pg.screenshot(path=f'{OUT}/e2e_reveal_shown.png')
            pg.click('.r-btn.light >> text=Skip'); pg.wait_for_timeout(1200); pg.screenshot(path=f'{OUT}/e2e_reveal_done.png', full_page=True)
            pg.goto(BASE + f'/event-details/{ev}'); pg.wait_for_timeout(2500); pg.screenshot(path=f'{OUT}/e2e_setup_society.png', full_page=True)
            # 20-day lock: the runner script backdates this test crawl's paid_at and started_at by 21 days
            s = api('/api/payments/status', {'event_id': ev})['body']['received']
            check('lock: not started yet -> no lock date (the 20 days count from the start)', s.get('locks_at') is None and not s.get('locked'), s)
            api('/api/start-crawl', {'event_id': ev}); pg.wait_for_timeout(500)
            s = api('/api/payments/status', {'event_id': ev})['body']['received']
            check('lock: started -> open-until date shown', s.get('locks_at') and not s.get('locked'), s)
            open(f'{OUT}/paywait_lock', 'w').write(ev)
            for _ in range(60):
                if os.path.exists(f'{OUT}/paydone_lock'): break
                time.sleep(1)
            s = api('/api/payments/status', {'event_id': ev})['body']['received']
            check('lock: crawl locked after 20 days', s.get('locked') is True, s)
            # The owner account can still change a locked crawl (support), so log in as the test user who is a co-ref
            api('/api/logout-user', {})
            r = api('/api/login-user', {'name': u, 'passkey': 'goodpass1'}); check('co-ref login', r['body']['status'] == 'success', r)
            r = api('/api/add-guest-player', {'event_id': ev, 'name': 'Late Guest'}); check('lock: adding a player -> 423', r['status'] == 423, r)
            r = api('/api/reset-event', {'event_id': ev}); check('lock: reset scores -> 423 (or forbidden)', r['status'] in (423, 403), r)
            r = api('/api/save-new-team', {'event_id': ev, 'name': 'Late', 'colour': '#000000'}); check('lock: new team -> 423', r['status'] == 423 and r['body']['upgrade']['limit'] == 'locked', r)
            r = api('/api/recap', {'event_id': ev}); check('lock: recap still readable', r['status'] == 200, r['status'])
            r = api('/api/get-event-details', {'event_id': ev}); check('lock: details still readable', r['status'] == 200, r['status'])
    print('EVENT', ev, 'USER', u)
    print(f"{sum(1 for _, ok in results if ok)}/{len(results)} passed")
    b.close()
