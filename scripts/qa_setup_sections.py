"""Measure Crawl Setup on a phone: each top-level card's height, a fresh crawl from the /try flow."""
import os
from playwright.sync_api import sync_playwright
from qa_lib import *
with sync_playwright() as p:
    b = p.chromium.launch(); org, ev, jpath = make_crawl(b, os.environ['CODE'], os.environ['RUN'], name='QA Setup Size', game=os.environ.get('GAME') or None)
    rows = org.evaluate("""() => [...document.querySelector('.admin-dashboard').children].map(e => {
        const r = e.getBoundingClientRect(); const h = e.querySelector('h1,h2,h3');
        return [Math.round(r.height), e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + [...e.classList].join('.'), (h ? h.innerText : e.innerText).slice(0, 40).replace(/\\n/g, ' ')];
      }).filter(x => x[0] > 0)""")
    tot = 0
    for h, tag, t in rows: tot += h; print(f'{h:6d}  {tag[:45]:45s} {t}')
    print('total', tot)
