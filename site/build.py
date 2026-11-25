"""Build the marketing site: site/index.src.html -> site/public/index.html.

- {{APP}} becomes the web app's address (APP_URL env, default below).
- {{icon:NAME}} / {{icon:NAME:orange}} become inline SVGs taken from the app's own icon set
  (src/app/shared/icon.ts), so the site and the app share one set of icons.
Run: python3 site/build.py   (no dependencies)
"""
import os
import re
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
APP_URL = os.getenv('APP_URL', 'https://pub-crawler.uk').rstrip('/')

src_ts = open(os.path.join(HERE, '..', 'src', 'app', 'shared', 'icon.ts')).read()


def table(name):
  block = src_ts[src_ts.index(f'const {name}: Record<string, string> = {{'):]
  block = block[:block.index('\n};')]
  return {m.group(1): m.group(2) for m in re.finditer(r"^\s+(\w+): '(.*)',\s*$", block, re.M)}


PLAIN, ORANGE = table('P'), table('ORANGE')


def icon(m):
  name, tone = m.group(1), m.group(2)
  body = (ORANGE.get(name) if tone == 'orange' else None) or PLAIN.get(name)
  if body is None:
    raise SystemExit(f'unknown icon {name}')
  return ('<span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" '
          f'stroke-linecap="round" stroke-linejoin="round">{body}</svg></span>')


out = os.path.join(HERE, 'public')
os.makedirs(out, exist_ok=True)
import hashlib
CSSV = hashlib.sha1(open(os.path.join(HERE, 'site.css'), 'rb').read()).hexdigest()[:10]  # cache-buster: Cloudflare caches CSS
JSV = hashlib.sha1(open(os.path.join(HERE, 'site.js'), 'rb').read()).hexdigest()[:10]
for src, dst in (('index.src.html', 'index.html'), ('404.src.html', '404.html')):
  html = open(os.path.join(HERE, src)).read()
  html = re.sub(r'\{\{icon:(\w+)(?::(\w+))?\}\}', icon, html)
  html = html.replace('{{APP}}', APP_URL).replace('{{CSSV}}', CSSV).replace('{{JSV}}', JSV)
  open(os.path.join(out, dst), 'w').write(html)
for f in ('robots.txt', 'llms.txt', 'og-image.png'):
  if os.path.exists(os.path.join(HERE, f)):
    shutil.copy(os.path.join(HERE, f), os.path.join(out, f))
import datetime
today = datetime.date.today().isoformat()
open(os.path.join(out, 'sitemap.xml'), 'w').write(
  '<?xml version="1.0" encoding="UTF-8"?>\n'
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  f'  <url><loc>https://pub-crawler.uk/</loc><lastmod>{today}</lastmod></url>\n'
  '</urlset>\n')
for f in ('site.css', 'site.js'):
  shutil.copy(os.path.join(HERE, f), os.path.join(out, f))
for f in ('favicon.ico', 'icon.svg', 'apple-touch-icon.png'):  # same icons as the app
  shutil.copy(os.path.join(HERE, '..', 'public', f), os.path.join(out, f))
print(f'built site/public (app links -> {APP_URL})')
