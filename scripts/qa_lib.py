"""Shared helpers for the quality-loop journey walks (scripts/qa-walk.sh <journey>).
Each walk screenshots every screen and audits it: small tap targets, sideways scroll, console errors, load time."""
import os, time, json
BASE = os.environ.get('BASE', 'http://127.0.0.1:8109'); OUT = '/out'
PHONE = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
IPAD = dict(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True)
report = []
AUDIT_JS = """() => {
  const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0; };
  const small = [];
  for (const e of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')) {
    if (!vis(e)) continue; const r = e.getBoundingClientRect();
    // WCAG 2.5.8 'inline' exception: a link inside a sentence (Terms, Privacy, an email address) is sized by the text
    if (e.tagName === 'A' && e.parentElement && /^(P|SPAN|LI|SMALL)$/.test(e.parentElement.tagName) && (e.parentElement.innerText || '').trim().length > (e.innerText || '').trim().length + 3) continue;
    // a checkbox inside its <label> is tapped through the label
    if (e.type === 'checkbox' && e.closest('label') && e.closest('label').getBoundingClientRect().height >= 40) continue;
    if (r.height < 40 || (r.width < 40 && e.tagName !== 'INPUT')) small.push(`${e.tagName.toLowerCase()} "${(e.innerText || e.value || e.getAttribute('aria-label') || e.placeholder || e.title || ('.' + (e.className || '').toString().split(' ')[0])).trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return {sideways: document.documentElement.scrollWidth > innerWidth + 1, height: document.documentElement.scrollHeight, small};
}"""


def attach(pg, tag):
    pg._errs = []
    pg.on('console', lambda m: m.type == 'error' and pg._errs.append(m.text[:200]))
    pg.on('pageerror', lambda e: pg._errs.append('PAGEERROR ' + str(e)[:200]))
    pg.on('response', lambda r: r.status >= 400 and pg._errs.append(f'HTTP {r.status} {r.request.method} {r.url.replace(BASE, "")}'))
    pg.on('dialog', lambda d: (pg._errs.append(f'DIALOG {d.type}: {d.message[:150]}'), d.accept()))
    pg._tag = tag
    return pg


def shot(pg, name, note='', t0=None):
    a = pg.evaluate(AUDIT_JS)
    path = f'{OUT}/{name}.png'; pg.screenshot(path=path, full_page=True); pg.screenshot(path=f'{OUT}/{name}_v.png')
    row = {'screen': name, 'url': pg.url.replace(BASE, ''), 'ms': int((time.time() - t0) * 1000) if t0 else None,
           'sideways': a['sideways'], 'page_px': a['height'], 'small_targets': a['small'][:15],
           'errors': list(pg._errs), 'note': note}
    pg._errs.clear(); report.append(row)
    print(f"-- {name} [{row['url']}] {row['ms']}ms h={a['height']} sideways={a['sideways']} small={len(a['small'])} errs={len(row['errors'])} {note}")
    for s in a['small'][:15]: print('     small:', s)
    for e in row['errors']: print('     err:', e)


def text(pg, sel='body'):
    return pg.locator(sel).first.inner_text()


def api(pg, path, body=None):
    return pg.evaluate("""async ([path, body]) => { const r = await fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})});
      let j = null; try { j = await r.json(); } catch (e) {} return {status: r.status, body: j}; }""", [path, body])


def done():
    json.dump(report, open(f'{OUT}/report.json', 'w'), indent=1)


def make_crawl(b, code, run, name='QA Player Night', pubs='The Crown\nThe Ship\nThe Anchor\nThe Bridge', shots=False, game=None):
    """Organiser on a phone: /try/<code> -> sign up -> wizard defaults -> Crawl Setup. Returns (page, event_id, join_path)."""
    import re
    c = b.new_context(**PHONE); pg = attach(c.new_page(), 'org')
    pg.goto(f'{BASE}/try/{code}'); pg.wait_for_load_state('networkidle'); pg.click('text=Claim it'); pg.wait_for_timeout(600)
    pg.fill('input[name=username]', f'qa_org_{run}'); pg.fill('input[name=password]', 'Social' + run[-4:] + 'x')
    pg.click('button[type=submit]'); pg.wait_for_url('**/new-crawl**'); pg.wait_for_timeout(500)
    pg.fill('.wiz-input', name); pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)
    if game: pg.locator('.wiz-option.game', has_text=game).click(); pg.wait_for_timeout(200)
    if shots: shot(pg, 'wiz_type')
    for _ in range(2): pg.click('.wiz-btn.go'); pg.wait_for_timeout(300)
    if shots: shot(pg, 'wiz_teams_pubs')
    pg.fill('textarea.wiz-input', pubs)
    last = pg.locator('.wiz-btn.go', has_text='Create').count() > 0
    pg.click('.wiz-btn.go')
    if not last:
        pg.wait_for_timeout(300)
        if shots: shot(pg, 'wiz_pack')
        pg.click('.wiz-btn.go')
    pg.wait_for_url(re.compile(r'.*/event-details/.*'), timeout=20000); pg.wait_for_timeout(1500)
    ev = re.search(r'/event-details/([0-9a-f-]+)', pg.url).group(1)
    join = pg.locator('.invite-box input').first.input_value()
    return pg, ev, re.sub(r'^https?://[^/]+', '', join)
