"""Society invite flow, as a social sec on a phone would do it: open /try/<code>, make an account, set up a crawl
with more teams than Free allows, land on Crawl Setup unlocked, then 'Run it again' from the recap.
Run with scripts/e2e-invite.sh (it makes the code + cleans up; creates an 'E2E invite' crawl and account)."""
import os, re
from playwright.sync_api import sync_playwright
BASE = __import__('os').environ.get('BASE') or 'http://127.0.0.1:8109'; OUT = '/out'; results = []
CODE = os.environ['CODE']; USER = os.environ['USER_NAME']; PW = 'Invite' + os.environ['CODE'][-4:] + '9x'


def check(name, cond, extra=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:300]) if extra and not cond else ''))


def api(pg, path, body=None):
    return pg.evaluate("""async ([path, body]) => { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
      let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body])


with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); pg = c.new_page()

    pg.goto(BASE + '/try/' + CODE.lower()); pg.wait_for_timeout(1500)
    txt = pg.locator('app-try').inner_text()
    check('try page: says free Society crawl', "free Society crawl" in txt, txt[:200])
    check('try page: shows the code', CODE in txt)
    check('try page: no horizontal scroll at 390px', pg.evaluate('document.documentElement.scrollWidth <= 390'))
    pg.screenshot(path=f'{OUT}/invite_try.png', full_page=True)

    pg.click('text=Claim it'); pg.wait_for_timeout(800)
    check('claim goes to sign-up with next', '/create-account' in pg.url and 'next=' in pg.url, pg.url)
    pg.fill('input[name=username]', USER); pg.fill('input[name=password]', PW)
    pg.click('button[type=submit]'); pg.wait_for_timeout(2500)
    check('sign-up logs in and lands on the wizard', '/new-crawl' in pg.url, pg.url)
    check('wizard shows the free code banner', 'free society crawl' in pg.locator('.wiz-banner').first.inner_text().lower())
    pg.screenshot(path=f'{OUT}/invite_wizard.png', full_page=True)

    pg.fill('.wiz-input', 'E2E invite'); pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)  # -> type
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)                                       # -> extras
    photos = pg.locator('.wiz-option', has_text='Photos')
    check('photos not locked in the wizard with a code', 'locked' not in (photos.get_attribute('class') or ''))
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)                                       # -> teams + pubs
    for _ in range(2):
        pg.click('.stepper button:has-text("+")')
    check('can pick 6 teams (Free caps at 3)', pg.locator('.stepper span').inner_text().strip() == '6', pg.locator('.stepper span').inner_text())
    pg.fill('textarea.wiz-input', 'The Crown\nThe Ship\nThe Anchor')
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)                                       # -> pack
    pg.click('.wiz-btn.go'); pg.wait_for_timeout(4000)                                      # create
    m = re.search(r'/event-details/([0-9a-f-]+)', pg.url)
    check('created and on Crawl Setup', bool(m), pg.url)
    ev = m.group(1) if m else ''
    pg.wait_for_timeout(1500)
    check('setup says the code worked', 'your free code worked' in pg.locator('app-unlock-crawl').inner_text().lower())
    pg.screenshot(path=f'{OUT}/invite_setup.png', full_page=True)

    st = api(pg, '/api/payments/status', {'event_id': ev})['body']['received']
    check('crawl is a Society crawl from the code', st.get('tier') == 'code' and st.get('plan') == 'society', st)
    check('not started -> no lock date yet', st.get('locks_at') is None and not st.get('locked'), st)
    teams = api(pg, '/api/get-teams', {'event_id': ev})['body']['received'] or []
    check('all 6 teams were made', len(teams) == 6, len(teams))

    pg.goto(BASE + '/try/' + CODE); pg.wait_for_timeout(1500)
    check('used code says used/run out', 'used or has run out' in pg.locator('app-try').inner_text())

    tpl = api(pg, '/api/crawl-template', {'event_id': ev})['body']['received']
    check('template: pubs in order', tpl['pubs'] == ['The Crown', 'The Ship', 'The Anchor'], tpl)
    pg.goto(BASE + f'/recap/{ev}'); pg.wait_for_timeout(2000)
    check('recap: organiser sees Run it again', pg.locator('text=Run it again').count() == 1)
    pg.click('text=Run it again'); pg.wait_for_timeout(2000)
    check('again: wizard prefilled name #2', pg.locator('.wiz-input').input_value() == 'E2E invite #2', pg.locator('.wiz-input').input_value())
    check('again: banner says running it again', 'running it again' in pg.locator('.wiz-banner.again').inner_text().lower())
    pg.screenshot(path=f'{OUT}/invite_again.png', full_page=True)

    # logged-out visitor tapping Start a crawl goes to sign-up and back
    c2 = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True); p2 = c2.new_page()
    p2.goto(BASE + '/new-crawl'); p2.wait_for_timeout(1500)
    check('logged out /new-crawl -> sign-up with next', '/create-account' in p2.url and 'next=%2Fnew-crawl' in p2.url, p2.url)
    r = api(p2, '/api/check-access-code', {'code': 'NOPE1234'})['body']['received']
    check('check-access-code: unknown code invalid', r['valid'] is False, r)

    with open(f'{OUT}/invite_event', 'w') as f:
        f.write(ev)
    b.close()

print(f"{sum(results)}/{len(results)} passed")
raise SystemExit(0 if all(results) else 1)
