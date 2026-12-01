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
    if (r.height < 40 || (r.width < 40 && e.tagName !== 'INPUT')) small.push(`${e.tagName.toLowerCase()} "${(e.innerText || e.value || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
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
