// Usage insights (plan_cc8014ffb93bd71f): anonymous, cookie-free usage counts so we can see where people struggle.
// A random id per tab (sessionStorage, gone when the tab closes), batched to POST /api/t every 15 s and when the
// page is hidden. Never sends anything typed into the app. Off when the person opts out on the Privacy page, or
// their browser sends Do Not Track / Global Privacy Control.
import { ErrorHandler, Injectable, NgZone, inject } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { HttpErrorResponse, HttpEvent, HttpHandlerFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

const OPT_OUT_KEY = 'crawlr-usage-off';
const QA_KEY = 'crawlr-qa';
const FLUSH_MS = 15000;
const MAX_QUEUE = 200;
// Pages whose :id is a crawl
const CRAWL_ROUTES = /^(ref|event-play|recap|event-details|map-view|plan|upload|reveal)\//;

// Screens that are funnel steps by themselves
const SCREEN_STEPS: Record<string, string> = {
  '/try/:code': 'try_opened', '/join/:token': 'join_opened', '/recap/:id': 'recap_viewed', '/ref/:id': 'ref_opened',
};
// Successful API calls that are funnel steps (one place, so the screens need no tracking code)
const API_STEPS: Record<string, string> = {
  '/api/create-user': 'signup_done', '/api/claim-account': 'signup_done', '/api/create-crawl': 'crawl_created',
  '/api/join': 'join_done', '/api/start-crawl': 'crawl_started', '/api/end-crawl': 'crawl_ended',
  '/api/redeem-access-code': 'code_applied', '/api/payments/checkout': 'checkout_started', '/api/payments/confirm': 'checkout_returned',
  '/api/give-user-points': 'score_entered', '/api/golf/score': 'score_entered', '/api/hunt/judge': 'score_entered',
  '/api/hunt/submit': 'score_submitted', '/api/hunt/checkin': 'score_submitted', '/api/claim-task-done': 'score_submitted',
  '/api/set-current-pub': 'pub_advanced', '/api/cast-award-vote': 'vote_cast',
  '/api/welfare/check': 'welfare_tap', '/api/welfare/headcount': 'welfare_tap', '/api/welfare/leaving': 'welfare_tap',
  '/api/assign-player-task': 'mini_event_sent', '/api/spin-direct-wheel': 'mini_event_sent', '/api/deal-secret-missions': 'mini_event_sent',
  '/api/unstart-crawl': 'undo', '/api/hunt/undo-checkin': 'undo',
};

interface Ev { n: string; r: string; e?: string | null; p?: Record<string, unknown>; at: number; }

export function usageEnabled(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === '1') return false;
    return localStorage.getItem(OPT_OUT_KEY) !== '1';
  } catch { return false; }
}

export function setUsageEnabled(on: boolean) {
  try { on ? localStorage.removeItem(OPT_OUT_KEY) : localStorage.setItem(OPT_OUT_KEY, '1'); } catch { /* private mode */ }
}

export function browserBlocksUsage(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return !!nav.globalPrivacyControl || nav.doNotTrack === '1';
}

@Injectable({ providedIn: 'root' })
export class UsageService {
  private router = inject(Router);
  private zone = inject(NgZone);
  private queue: Ev[] = [];
  private route = '';
  private eventId: string | null = null;
  private screenAt = performance.now();
  private started = false;
  private loadSent = false;
  private taps: { el: string; at: number; burst: boolean }[] = [];
  readonly sid = this.sessionId();

  /** Called once from AppComponent. */
  start() {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    try { if (new URLSearchParams(location.search).get('qa') === '1') localStorage.setItem(QA_KEY, '1'); } catch { /* */ }
    this.router.events.subscribe(e => { if (e instanceof NavigationEnd) this.onScreen(); });
    this.zone.runOutsideAngular(() => {
      setInterval(() => this.flush(), FLUSH_MS);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(true); });
      window.addEventListener('pagehide', () => this.flush(true));
      window.addEventListener('offline', () => this.track('offline'));
      window.addEventListener('online', () => { this.track('back_online'); this.flush(); });
      document.addEventListener('pointerdown', ev => this.onTap(ev), { capture: true, passive: true });
    });
  }

  /** Record one event. `eventId` defaults to the crawl in the current URL. */
  track(name: string, props?: Record<string, unknown>, eventId?: string | number | null) {
    if (!usageEnabled()) return;
    if (this.queue.length >= MAX_QUEUE) this.queue.shift();
    this.queue.push({ n: name, r: this.route, e: eventId != null ? String(eventId) : this.eventId, p: props, at: Date.now() });
  }

  /** A validation message we showed the person (e.g. 'Type your name first.'): `code` is ours, never their input. */
  formError(code: string) { this.track('form_error', { el: code }); }

  get currentRoute() { return this.route; }
  get currentCrawl() { return this.eventId; }
  get isQa() { try { return localStorage.getItem(QA_KEY) === '1'; } catch { return false; } }

  flush(leaving = false) {
    if (!this.queue.length || !usageEnabled()) { this.queue = []; return; }
    if (!leaving && typeof navigator !== 'undefined' && navigator.onLine === false) return;  // keep for later
    const now = Date.now();
    const events = this.queue.splice(0, 50).map(e => ({ n: e.n, r: e.r, e: e.e, p: e.p, ago: now - e.at }));
    const body = JSON.stringify({ sid: this.sid, device: this.device(), ua: this.ua(), build: this.build(), qa: this.isQa || undefined, events });
    try {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon && navigator.sendBeacon('/api/t', blob)) return;
      fetch('/api/t', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true, credentials: 'same-origin' }).catch(() => {});
    } catch { /* never let analytics break the app */ }
  }

  private onScreen() {
    let snap: ActivatedRouteSnapshot = this.router.routerState.snapshot.root;
    while (snap.firstChild) snap = snap.firstChild;
    const pattern = '/' + (snap.routeConfig?.path ?? '');
    const prev = this.route;
    const prevMs = Math.round(performance.now() - this.screenAt);
    this.route = pattern;
    this.eventId = CRAWL_ROUTES.test(pattern.slice(1)) ? (snap.paramMap.get('id') ?? null) : null;
    this.screenAt = performance.now();
    this.track('screen_view', prev ? { prev, prev_ms: prevMs } : undefined);
    if (SCREEN_STEPS[pattern]) this.track(SCREEN_STEPS[pattern]);
    if (!this.loadSent) {
      this.loadSent = true;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      // 'ready' = first screen rendered; 'dom' = HTML parsed
      setTimeout(() => this.track('load_time', { ready: Math.round(performance.now()), dom: nav ? Math.round(nav.domContentLoadedEventEnd) : null }), 0);
    }
  }

  private onTap(ev: Event) {
    const t = ev.target as HTMLElement | null;
    const el = t?.closest?.('button, a, [role=button], input, select, label, [data-track]') as HTMLElement | null;
    if (!el) return;
    const name = this.label(el);
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
      this.track('dead_tap', { el: name });
      return;
    }
    // <button data-funnel="landing_cta">: a tap that is itself a funnel step
    const funnel = el.getAttribute('data-funnel');
    if (funnel) this.track(funnel, { el: name });
    // Steppers (+ / −) and anything marked data-repeat are meant to be tapped fast
    if (el.hasAttribute('data-repeat') || /^\s*[+\-−]\s*\d*\s*$/.test(el.textContent || '')) return;
    const now = performance.now();
    this.taps = this.taps.filter(x => now - x.at < 1500);
    const same = this.taps.filter(x => x.el === name);
    if (same.length >= 2 && !same.some(x => x.burst)) {
      this.track('rage_tap', { el: name });
      this.taps.push({ el: name, at: now, burst: true });
    } else {
      this.taps.push({ el: name, at: now, burst: same.some(x => x.burst) });
    }
  }

  /** Name an element without ever using what a person typed or their name: data-track, else tag.class#id. */
  private label(el: HTMLElement): string {
    const own = el.getAttribute('data-track');
    if (own) return own.slice(0, 60);
    const cls = Array.from(el.classList).filter(c => !c.startsWith('ng-')).slice(0, 2).join('.');
    const id = el.id && !/\d{3,}/.test(el.id) ? '#' + el.id : '';
    const type = el.tagName === 'INPUT' ? `[${(el as HTMLInputElement).type}]` : '';
    return (el.tagName.toLowerCase() + type + (cls ? '.' + cls : '') + id).slice(0, 60);
  }

  private sessionId(): string {
    try {
      let s = sessionStorage.getItem('crawlr-sid');
      if (!s) { s = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem('crawlr-sid', s); }
      return s;
    } catch { return Math.random().toString(16).slice(2, 18).padEnd(16, '0'); }
  }

  private device(): string {
    const w = Math.min(screen.width, screen.height);
    return w < 600 ? 'phone' : w < 1024 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop';
  }

  private ua(): string {
    const u = navigator.userAgent;
    const os = /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(u) ? 'android' : /Windows/.test(u) ? 'win' : /Mac/.test(u) ? 'mac' : 'other';
    const br = /SamsungBrowser/.test(u) ? 'samsung' : /CriOS|Chrome/.test(u) ? 'chrome' : /FxiOS|Firefox/.test(u) ? 'firefox' : /Safari/.test(u) ? 'safari' : 'other';
    return `${os}-${br}`;
  }

  private build(): string {
    const s = Array.from(document.scripts).map(x => x.src).find(x => /main-[A-Z0-9]+\.js/.test(x));
    return s ? (s.match(/main-([A-Z0-9]+)\.js/)?.[1] ?? '') : 'dev';
  }
}

/** Sends uncaught errors to usage (message + first stack line only), then logs them as before. */
@Injectable()
export class UsageErrorHandler implements ErrorHandler {
  private usage = inject(UsageService);
  handleError(error: unknown) {
    try {
      const e = (error as { rejection?: unknown })?.rejection ?? error;
      const msg = e instanceof Error ? e.message : String(e);
      const at = e instanceof Error ? (e.stack || '').split('\n').find(l => l.includes('.js')) || '' : '';
      this.usage.track('js_error', { msg: msg.slice(0, 150), at: at.trim().replace(/https?:\/\/[^/]+/, '').slice(0, 120) });
    } catch { /* */ }
    console.error(error);
  }
}

/** Failed and slow API calls. Status 0 (no signal) is the offline badge's job, not an error. */
export function usageInterceptor(req: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> {
  const usage = inject(UsageService);
  if (!req.url.startsWith('/api/') || req.url.startsWith('/api/t')) return next(req);
  const t0 = performance.now();
  const path = req.url.split('?')[0].replace(/\/[0-9a-f-]{6,}(?=\/|$)/gi, '/:id').replace(/\/\d+(?=\/|$)/g, '/:n').slice(0, 80);
  return next(req).pipe(tap({
    next: ev => {
      if (!(ev instanceof HttpResponse)) return;
      const ms = Math.round(performance.now() - t0);
      if (ms > 3000) usage.track('api_slow', { path, ms, status: ev.status });
      const body = ev.body as { status?: string; received?: unknown } | null;
      // Most endpoints answer 200 {status: 'failed', received: '<message>'} for things the person got wrong
      if (body?.status === 'failed') { usage.track('form_error', { el: path }); return; }
      const step = API_STEPS[path];
      if (!step) return;
      const sent = (req.body ?? {}) as Record<string, unknown>;
      let crawl = (sent['event_id'] ?? sent['eventId'] ?? null) as string | null;
      if (step === 'crawl_created' && typeof body?.received === 'string') crawl = body.received;
      if (step === 'join_done') crawl = (body?.received as { event_id?: string } | null)?.event_id ?? null;
      const props = step === 'checkout_returned' ? { paid: (body?.received as { paid?: boolean } | null)?.paid !== false } : undefined;
      usage.track(step, props, crawl);
    },
    error: (err: HttpErrorResponse) => {
      if (err.status && err.status !== 401 && err.status !== 423) usage.track('api_fail', { path, status: err.status, ms: Math.round(performance.now() - t0) });
    },
  }));
}
