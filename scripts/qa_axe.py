"""Accessibility pass with axe-core (WCAG 2 A/AA) on the main phone screens: join, player (started), Ref Mode,
Crawl Setup, recap. Run with scripts/qa-walk.sh axe (Tamair OK'd loading axe-core from cdnjs, 2026-12-02)."""
import os, re, json
from playwright.sync_api import sync_playwright
from qa_lib import *
AXE = 'https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js'
def axe(pg, name):
    pg.add_script_tag(url=AXE)
    r = pg.evaluate("async () => (await axe.run(document, {runOnly: ['wcag2a', 'wcag2aa']})).violations.map(v => ({id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, eg: v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n').slice(1, 2).join(' ')) }))")
    print(f'== {name}: {len(r)} rule(s)')
    for v in r:
        print(f"   [{v['impact']}] {v['id']} x{v['n']}: {v['help']}")
        for e in v['eg']: print('        ', e[:240])
with sync_playwright() as p:
    b = p.chromium.launch()
    lo = b.new_context(**PHONE).new_page()
    for path, name in [('/', 'landing'), (f"/try/{os.environ['CODE']}", 'try (invite)'), ('/create-account', 'sign up'), ('/login', 'log in')]:
        lo.goto(BASE + path); lo.wait_for_load_state('networkidle'); axe(lo, name)
    org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Axe')
    org.goto(BASE + '/new-crawl'); org.wait_for_timeout(1500); axe(org, 'wizard step 1')
    org.click('.wiz-btn.go'); org.wait_for_timeout(300); axe(org, 'wizard step 2')
    x = b.new_context(**PHONE).new_page(); x.goto(BASE + jpath); x.wait_for_load_state('networkidle'); axe(x, 'join')
    x.fill('.join-name', 'QA Abe'); x.click('.join-go'); x.wait_for_timeout(2000)
    org.goto(f'{BASE}/ref/{ev}'); org.wait_for_timeout(2500); org.locator('app-lobby button.start').click(); org.wait_for_timeout(12000)
    axe(org, 'ref mode'); x.wait_for_timeout(2000); axe(x, 'player')
    org.goto(f'{BASE}/event-details/{ev}'); org.wait_for_timeout(2500); axe(org, 'crawl setup')
    x.goto(f'{BASE}/recap/{ev}'); x.wait_for_timeout(2500); axe(x, 'recap')
    x.goto(f'{BASE}/player-dashboard'); x.wait_for_timeout(2000); axe(x, 'events (guest)')
    x.goto(f'{BASE}/map-view/{ev}'); x.wait_for_timeout(2000); axe(x, 'photos')
    org.goto(f'{BASE}/admin-dashboard'); org.wait_for_timeout(2000); axe(org, 'organiser dashboard')
