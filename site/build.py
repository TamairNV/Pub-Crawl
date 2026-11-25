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


out = os.getenv('OUT_DIR') or os.path.join(HERE, 'public')  # OUT_DIR: build elsewhere (parallel previews)
os.makedirs(out, exist_ok=True)
shutil.rmtree(os.path.join(out, 'guides'), ignore_errors=True)
import hashlib
CSSV = hashlib.sha1(open(os.path.join(HERE, 'site.css'), 'rb').read()).hexdigest()[:10]  # cache-buster: Cloudflare caches CSS
JSV = hashlib.sha1(open(os.path.join(HERE, 'site.js'), 'rb').read()).hexdigest()[:10]
GJV = hashlib.sha1(open(os.path.join(HERE, 'guide.js'), 'rb').read()).hexdigest()[:10]
for src, dst in (('index.src.html', 'index.html'), ('404.src.html', '404.html')):
  html = open(os.path.join(HERE, src)).read()
  html = re.sub(r'\{\{icon:(\w+)(?::(\w+))?\}\}', icon, html)
  html = html.replace('{{APP}}', APP_URL).replace('{{CSSV}}', CSSV).replace('{{JSV}}', JSV)
  open(os.path.join(out, dst), 'w').write(html)
for f in ('robots.txt', 'llms.txt', 'og-image.png'):
  if os.path.exists(os.path.join(HERE, f)):
    shutil.copy(os.path.join(HERE, f), os.path.join(out, f))
import datetime, json, html as htmlmod
today = datetime.date.today().isoformat()
SITE = 'https://pub-crawler.uk'


def fill(html):
  html = re.sub(r'\{\{icon:(\w+)(?::(\w+))?\}\}', icon, html)
  return html.replace('{{APP}}', APP_URL).replace('{{CSSV}}', CSSV).replace('{{JSV}}', JSV)


# ---- Guides: site/guides/<slug>.html -> /guides/<slug> (public/guides/<slug>/index.html) ----
# Each source starts with <!--meta {json}--> then the article body HTML. Meta keys:
#   title (<title>, <=60 chars), description (<=155), h1, lead, updated (YYYY-MM-DD), card (one line for the
#   guides index), cta {"heading","text","button","path"} (path = app path, e.g. /create-account),
#   faq [{"q","a"}] (rendered at the end + FAQPage JSON-LD), related [slug, ...], order (int, index sort).
# Optional site/guides/<slug>.css / <slug>.js are published next to it and included automatically.
TPL = open(os.path.join(HERE, 'guide.tpl.html')).read()
GDIR = os.path.join(HERE, 'guides')
guides = []
for fn in sorted(os.listdir(GDIR)) if os.path.isdir(GDIR) else []:
  if not fn.endswith('.html'):
    continue
  slug = fn[:-5]
  raw = open(os.path.join(GDIR, fn)).read()
  m = re.match(r'\s*<!--meta\s*(\{.*?\})\s*-->', raw, re.S)
  if not m:
    raise SystemExit(f'guides/{fn}: missing <!--meta {{...}}--> header')
  meta = json.loads(m.group(1))
  meta['slug'], meta['body'] = slug, raw[m.end():]
  guides.append(meta)
guides.sort(key=lambda g: (g.get('order', 99), g['slug']))
by_slug = {g['slug']: g for g in guides}
esc = lambda t: htmlmod.escape(t, quote=True)


def faq_html(faq):
  if not faq:
    return ''
  items = ''.join(f'<details><summary>{esc(f["q"])}</summary><p>{f["a"]}</p></details>' for f in faq)
  return f'<section class="card g-faq" id="faq"><h2>Questions</h2>{items}</section>'


def strip_tags(t):
  return re.sub(r'<[^>]+>', '', t)


def write_page(path, title, desc, canon, content, jsonld, extra_head='', extra_body=''):  # noqa
  page = (TPL.replace('{{TITLE}}', esc(title)).replace('{{DESC}}', esc(desc)).replace('{{CANON}}', canon)
          .replace('{{JSONLD}}', json.dumps(jsonld, indent=1, ensure_ascii=False).replace('</', '<\\/'))
          .replace('{{EXTRA_HEAD}}', extra_head).replace('{{EXTRA_BODY}}', extra_body).replace('{{CONTENT}}', content))
  os.makedirs(os.path.dirname(path), exist_ok=True)
  open(path, 'w').write(fill(page))


ORG = {'@type': 'Organization', '@id': SITE + '/#org', 'name': 'Isotopic Studios', 'url': SITE + '/'}
for g in guides:
  slug, canon = g['slug'], f"{SITE}/guides/{g['slug']}"
  for k in ('title', 'description', 'h1', 'updated'):
    if not g.get(k):
      raise SystemExit(f'guides/{slug}.html: meta needs "{k}"')
  cta = g.get('cta') or {}
  cta_html = (f'<aside class="g-cta"><h2>{esc(cta.get("heading", "Run it on your phones"))}</h2><p>{cta.get("text", "")}</p>'
              f'<a class="btn btn-big" data-app="{cta.get("path", "/create-account")}" href="{{{{APP}}}}{cta.get("path", "/create-account")}">'
              f'{esc(cta.get("button", "Start a crawl, free"))} {{{{icon:cheers:orange}}}}</a><p class="small">Free for up to 8 players. No app to download.</p></aside>')
  rel = [by_slug[s] for s in g.get('related', []) if s in by_slug and s != slug] or [x for x in guides if x['slug'] != slug][:3]
  rel_html = ('<nav class="g-related" aria-label="More guides"><h2>More guides</h2><ul>' +
              ''.join(f'<li><a href="/guides/{r["slug"]}"><b>{esc(r["h1"])}</b><span>{esc(r.get("card", ""))}</span></a></li>' for r in rel) +
              '</ul></nav>') if rel else ''
  updated = datetime.date.fromisoformat(g['updated'])
  body = g['body']
  # Contents box goes in the header; the rest is split at each <h2> into its own coloured card.
  toc = ''
  tm = re.search(r'<(div|nav) class="toc"[^>]*>.*?</\1>', body, re.S)
  if tm:
    toc, body = tm.group(0), body[:tm.start()] + body[tm.end():]
    links = re.findall(r'<a href="(#[^"]+)">(.*?)</a>', toc)
    toc = ('<nav class="g-toc" aria-label="On this page">' +
           ''.join(f'<a href="{h}"><span>{i}</span>{t}</a>' for i, (h, t) in enumerate(links, 1)) + '</nav>')
  parts = re.split(r'(?=<h2[\s>])', body)
  intro, secs = (parts[0].strip(), parts[1:]) if not parts[0].lstrip().startswith('<h2') else ('', parts)
  body_html = (f'<div class="g-sec g-intro">{intro}</div>' if intro else '') + ''.join(
    f'<section class="g-sec c{i % 4}">{sec.strip()}</section>'
    for i, sec in enumerate(secs))
  words = len(strip_tags(g['body'] + ' '.join(f['a'] for f in g.get('faq', []))).split())
  chips = [f'{max(1, round(words / 230))} min read'] + g.get('chips', [])
  hot = g.get('sticker', 'Free guide')
  hero_icon = g.get('icon', 'cheers')
  content = (f'<article class="guide g-{slug}">\n<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/guides">Guides</a> › <span>{esc(g["h1"])}</span></nav>\n'
             f'<header class="g-hero"><div class="g-badge" aria-hidden="true">{{{{icon:{hero_icon}:orange}}}}</div>'
             f'<h1>{esc(g["h1"])}</h1>' +
             (f'<p class="lead">{g["lead"]}</p>' if g.get('lead') else '') +
             '<ul class="g-chips">' + f'<li class="g-chip-hot">{esc(hot)}</li>' + ''.join(f'<li>{esc(c)}</li>' for c in chips) + '</ul>' +
             f'<p class="g-meta">Updated {updated.day} {updated.strftime("%B %Y")} · by the CRAWLR team</p>{toc}</header>\n'
             f'<div class="g-body">{body_html}</div>\n{faq_html(g.get("faq"))}\n{cta_html}\n{rel_html}\n</article>'
             '<div class="g-pint" aria-hidden="true"><span></span></div>')
  graph = [
    {'@type': 'Article', 'headline': g['h1'], 'description': g['description'], 'url': canon, 'mainEntityOfPage': canon,
     'datePublished': g.get('published', g['updated']), 'dateModified': g['updated'], 'inLanguage': 'en-GB',
     'image': SITE + '/og-image.png', 'author': {'@id': SITE + '/#org'}, 'publisher': {'@id': SITE + '/#org'}},
    {'@type': 'BreadcrumbList', 'itemListElement': [
      {'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE + '/'},
      {'@type': 'ListItem', 'position': 2, 'name': 'Guides', 'item': SITE + '/guides'},
      {'@type': 'ListItem', 'position': 3, 'name': g['h1'], 'item': canon}]},
    ORG,
  ]
  if g.get('faq'):
    graph.append({'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': f['q'],
                  'acceptedAnswer': {'@type': 'Answer', 'text': strip_tags(f['a'])}} for f in g['faq']]})
  head, body = '', f'<script src="/guide.js?v={GJV}" defer></script>'
  for ext in ('css', 'js'):
    src = os.path.join(GDIR, f'{slug}.{ext}')
    if os.path.exists(src):
      v = hashlib.sha1(open(src, 'rb').read()).hexdigest()[:10]
      os.makedirs(os.path.join(out, 'guides'), exist_ok=True)
      shutil.copy(src, os.path.join(out, 'guides', f'{slug}.{ext}'))
      if ext == 'css':
        head = f'<link rel="stylesheet" href="/guides/{slug}.css?v={v}">'
      else:
        body += f'<script src="/guides/{slug}.js?v={v}" defer></script>'
  for asset in g.get('assets', []):  # extra files (e.g. a PDF) from site/guides/
    shutil.copy(os.path.join(GDIR, asset), os.path.join(out, 'guides', asset))
  write_page(os.path.join(out, 'guides', slug, 'index.html'), g['title'], g['description'], canon, content,
             {'@context': 'https://schema.org', '@graph': graph}, head, body)

if guides:
  cards = ''.join(f'<a class="g-card" href="/guides/{g["slug"]}"><h2>{esc(g["h1"])}</h2><p>{esc(g.get("card", g["description"]))}</p>'
                  f'<span class="more">Read the guide {{{{icon:arrowRight}}}}</span></a>' for g in guides)
  content = ('<section class="g-index"><nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <span>Guides</span></nav>'
             '<h1 class="section-title">Pub crawl guides</h1><p class="section-sub">Rules, games and printables for your next night out. '
             'Free to use, whether or not you use CRAWLR.</p>' + f'<div class="g-cards">{cards}</div></section>')
  write_page(os.path.join(out, 'guides', 'index.html'), 'Pub crawl guides: rules, games and printables · CRAWLR',
             'Free pub crawl guides: 12 Pubs of Christmas rules, pub golf rules, a printable pub golf scorecard and more.',
             SITE + '/guides', content,
             {'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': 'Pub crawl guides', 'url': SITE + '/guides',
              'hasPart': [{'@type': 'Article', 'headline': g['h1'], 'url': f"{SITE}/guides/{g['slug']}"} for g in guides]})

urls = [(SITE + '/', today)] + ([(SITE + '/guides', today)] if guides else []) + [(f"{SITE}/guides/{g['slug']}", g['updated']) for g in guides]
open(os.path.join(out, 'sitemap.xml'), 'w').write(
  '<?xml version="1.0" encoding="UTF-8"?>\n'
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  ''.join(f'  <url><loc>{u}</loc><lastmod>{d}</lastmod></url>\n' for u, d in urls) +
  '</urlset>\n')
print(f'built {len(guides)} guide(s)')
shutil.copytree(os.path.join(HERE, 'fonts'), os.path.join(out, 'fonts'), dirs_exist_ok=True)
for f in ('site.css', 'site.js', 'guide.js'):
  shutil.copy(os.path.join(HERE, f), os.path.join(out, f))
for f in ('favicon.ico', 'icon.svg', 'apple-touch-icon.png'):  # same icons as the app
  shutil.copy(os.path.join(HERE, '..', 'public', f), os.path.join(out, f))
print(f'built site/public (app links -> {APP_URL})')
