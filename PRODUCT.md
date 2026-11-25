# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: uni society social secretaries** running crawls for 20–60 members (freshers, socials, end-of-term). They organise on a laptop or phone beforehand, then run the night as ref from a phone in loud, dark, crowded pubs, often with poor signal, while also being responsible for welfare. Many Students' Unions want an event plan before they approve a crawl. When needs conflict, design for this person first (Tamair, 2026-11-25).
- **Secondary: stag/hen and birthday organisers** (Group plan, up to 10 players): fewer welfare needs, more weight on the fun parts (wheel, dares, pub golf, hunts, winners poster).
- **Players**: anyone in the crawl, joining on their own phone by QR code and a name, usually a few drinks in. No account needed.

## Product Purpose

CRAWLR runs a pub crawl as a game: teams, a rule or challenge per pub, a live leaderboard, and a ref who scores it from a phone. It exists to give a night out structure and a winner without anyone needing an app download, and to make a society crawl easy to run safely. Success: an organiser sets a crawl up in minutes, nobody gets stuck joining, the ref can score one-handed in a noisy pub, and the night ends with a shareable recap and winners poster.

## Positioning

- No app to download: players join by QR code and type a name.
- Ref mode built to be "drunk-proof": huge buttons, high contrast, one thumb, and it keeps working with no signal (taps are saved and sent later).
- A welfare kit nobody else has: a one-page event plan for the Students' Union, headcount at every pub, "heading home" / "home safe" check-ins, a welfare contact on every phone.
- Three ways to play: rules crawl, pub golf, scavenger hunt (riddles unlock the next pub).
- Paid once per crawl, never a subscription.

## Operating Context

- Organisers set up on the web app (setup wizard, rule packs, route map with walking times via Apple MapKit), then hand out a QR code or show the team reveal on a big screen.
- On the night: phones in pubs, low light, noise, spilt drinks, patchy signal; refs score while walking between pubs. Players poll a live leaderboard.
- After: recap page, winners poster and team reveal as shareable images ("Made with CRAWLR" + QR), shared photo gallery.
- Marketing site pub-crawler.uk (static, `site/`) with free guides (`/guides`) as the main way people find it through search. App currently at staging; crawl.tamairnv.co.uk is the older live app.

## Capabilities and Constraints

- Plans (`flask-backend/app/plans.py`, owner can change): Free (3 teams, 8 players, 1 ref, no photos), Group £9.99 (10 players, 2 refs, photos), Society £15 (unlimited, society name on reveal/recap/poster). Paid crawls stay open 20 days. Prices include VAT. Stripe Checkout.
- 18+ only. Soft drinks count for every challenge; the product never requires or rewards drinking alcohol, and forfeits/penalties are points or strokes, never "drink more".
- No location tracking and no live location sharing (decided 2026-11-25). No planned per-pub timings or "running late" (timings fall apart on the night).
- Pub golf scoring needs signal (it posts straight to the API); rules-crawl ref scoring works offline.
- Stack: Angular 21 SPA + Flask/MariaDB app; static HTML/CSS/vanilla JS marketing site built by `site/build.py`. Self-hosted on a home server behind Cloudflare.

## Brand Commitments

- Name: **CRAWLR** (confirmed 2026-11-25). pub-crawler.uk is the address; "Pub Crawl" is the old working title. Made by Isotopic Studios, Newcastle upon Tyne.
- Keep the current look: big, high-contrast, "drunk-proof" (Tamair, binding). Do not restyle it into something generic or tone it down.
- Voice: UK English, plain words, short sentences, funny but sensible (a good social sec), never preachy; drinkaware at most once per page.
- Icons: the app's own icon set (`src/app/shared/icon.ts`), shared by the site; no emoji.

## Evidence on Hand

- Real crawls have been run (e.g. Beach, Crawl of John, Alan Car 1, Donegal, Phoebe 21st), but whether their names, photos or any numbers may be shown publicly is **not confirmed**.
- No testimonials, quotes, usage numbers, press or customer logos are confirmed. Future work must not invent any; leave proof out until Tamair supplies it.

## Product Principles

1. Zero friction on the night beats features: "people are lazy, so reducing friction is paramount" (Tamair). Fewest taps, sensible defaults, switched-off features disappear.
2. Built for the worst conditions: one thumb, dark pub, no signal, a few drinks in.
3. Safety is part of the game, not a lecture: welfare tools are designed in, soft drinks are normal, nobody is pressured to drink.
4. Fun earns the share: reveals, wheels, posters and recaps are where groups show the product to others.
5. The society organiser's credibility comes first: anything that helps them get an SU's approval or run a big group calmly wins ties.

## Accessibility & Inclusion

- Readable in low light by tired or tipsy people: large type and targets, strong contrast, no tiny tables on phones.
- Respect reduced-motion settings; never block content behind animation.
- Non-drinkers and drivers must be able to play and win on equal terms.
