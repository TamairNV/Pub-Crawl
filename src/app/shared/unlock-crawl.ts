import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { IconComponent } from './icon';
import { PlanPromptService } from './plan-prompt';
import { getPendingCode, clearPendingCode } from './pending-code';
import { UsageService } from './usage';

export interface PlanLimits { label: string; teams: number | null; players: number | null; refs: number | null; media: boolean }
export interface PaymentState {
  available: boolean;
  stripe?: boolean;
  paid?: boolean;
  tier?: string | null;
  plan?: 'free' | 'group' | 'society';
  plans?: Record<string, PlanLimits>;
  usage?: { teams: number; players: number; refs: number };
  buyable?: string[];
  society_name?: string | null;
  lock_days?: number;
  locks_at?: string | null;
  locked?: boolean;
  enforced?: boolean;
  tiers?: { [key: string]: { amount: number; label: string } };
}

// The plan card on Crawl Setup: what this crawl's plan allows and how much is used, the plans you can buy
// (or the Group -> Society upgrade), a free-access code box, and after paying, what you got plus the
// society name form. Coming back from Stripe (?paid=1&session_id=…) it asks the server to confirm the
// payment with Stripe straight away, then polls; the signed webhook does the same job in the background.
@Component({
  selector: 'app-unlock-crawl',
  standalone: true,
  imports: [IconComponent, FormsModule],
  template: `
    @if (state(); as s) {
      @if (s.available) {
        <section class="unlock" id="unlock" [class.unlocked]="s.plan !== 'free'">
          @if (waiting()) {
            <div class="wait">
              <span class="spinner" aria-hidden="true"></span>
              <h3>Checking your payment…</h3>
              <p>This takes a few seconds. Don't close the page.</p>
            </div>
          } @else {
            @if (justPaid() && s.paid) {
              <div class="celebrate">
                <app-icon name="party"></app-icon>
                @if (s.tier === 'code') {
                  <div>
                    <h3>Your free code worked!</h3>
                    <p>This is a Society crawl: unlimited teams, players and refs, photos, and your society's name below.</p>
                  </div>
                } @else {
                  <div>
                    <h3>Payment received. Crawl unlocked!</h3>
                    <p>Stripe has emailed you a receipt.</p>
                  </div>
                }
              </div>
            }

            <div class="plan-head">
              <span class="plan-badge" [class]="'p-' + s.plan">{{ planLabel(s) }}</span>
              <h3>{{ s.plan === 'free' ? 'Free crawl' : (s.plan === 'group' ? 'Group crawl' : 'Society crawl') }}</h3>
            </div>
            @if (s.locks_at) {
              @if (s.locked) {
                <p class="lock-line locked"><app-icon name="flag"></app-icon> Finished on {{ day(s.locks_at) }}. This crawl is read-only now: the recap and photos stay here.</p>
              } @else {
                <p class="lock-line"><app-icon name="hourglass"></app-icon> Open until {{ day(s.locks_at) }} ({{ daysLeft(s.locks_at) }}). After that it locks so the scores stay put.</p>
              }
            }

            <!-- What this crawl has and how much is used -->
            <ul class="meters">
              @for (m of meters(s); track m.key) {
                <li [class.full]="m.full" [class.over]="m.over">
                  <span class="m-name">{{ m.label }}</span>
                  <span class="m-val">{{ m.text }}</span>
                  @if (m.max) { <span class="bar"><i [style.width.%]="m.pct"></i></span> }
                </li>
              }
              <li [class.locked]="!lim(s).media">
                <span class="m-name">Photo gallery &amp; videos</span>
                <span class="m-val">@if (lim(s).media) { <app-icon name="check"></app-icon> Included } @else { <app-icon name="lock"></app-icon> Locked }</span>
              </li>
            </ul>

            <!-- Society: the name shown on everything -->
            @if (s.plan === 'society' && s.paid) {
              <form class="society" (submit)="saveSociety($event)">
                <label for="soc-name"><strong>{{ s.society_name ? 'Your society' : "What's your society called?" }}</strong>
                  <small>Shown on the team reveal, the recap and the winners poster.</small></label>
                <div class="row">
                  <input id="soc-name" name="society" [(ngModel)]="societyDraft" maxlength="80" placeholder="e.g. Newcastle Uni Hiking Society" autocomplete="off">
                  <button type="submit" class="small-btn" [disabled]="busy()">{{ savedSociety() ? 'Saved' : 'Save' }}</button>
                </div>
              </form>
            }

            @if (s.buyable?.length && s.stripe) {
              <div class="tiers">
                @for (key of s.buyable!; track key) {
                  <button type="button" class="tier" [class.hl]="highlight() === tierGives(key)" [disabled]="busy()" (click)="buy(key)">
                    <span class="t-top"><strong>{{ s.tiers![key].label }}</strong><span class="price">{{ price(s.tiers![key].amount) }}</span></span>
                    <ul>
                      @for (line of perks(s, key); track line) { <li><app-icon name="check"></app-icon> {{ line }}</li> }
                    </ul>
                    <span class="t-cta">{{ key === 'upgrade' ? 'Upgrade' : 'Unlock' }} <app-icon name="arrowRight"></app-icon></span>
                  </button>
                }
              </div>
              <p class="fine">One-off payment for this crawl, by card on Stripe. No subscription.</p>
            }

            @if (!s.paid) {
              <form class="code-form" (submit)="redeem($event, codeInput.value)">
                <input #codeInput class="code-input" name="code" placeholder="Got a code?" [value]="pendingCode" autocomplete="off" autocapitalize="characters">
                <button type="submit" class="small-btn" [disabled]="busy()">Use code</button>
              </form>
            }
            @if (cancelled()) { <p class="note">Payment cancelled. Nothing was charged.</p> }
            @if (error()) { <p class="error">{{ error() }}</p> }
          }
        </section>
      }
    }
  `,
  styles: [`
    .unlock { margin: 1.5rem 0; padding: 1.2rem; border: 4px solid #111827; border-radius: 18px; background: #fef3c7;
      box-shadow: 6px 6px 0 #111827; color: #111827; font-family: "Nunito", sans-serif; scroll-margin-top: 1rem; }
    .unlock.unlocked { background: #ecfdf5; }
    h3 { margin: 0; font-size: 1.45rem; font-weight: 900; text-transform: uppercase; letter-spacing: .5px; }
    p { margin: 0; font-weight: 700; }
    .plan-head { display: flex; align-items: center; gap: .7rem; margin-bottom: .8rem; }
    .plan-badge { font-weight: 900; font-size: .85rem; text-transform: uppercase; letter-spacing: .08em; padding: .25rem .65rem;
      border: 2px solid #111827; border-radius: 999px; background: #fff; }
    .plan-badge.p-group { background: #bfdbfe; } .plan-badge.p-society { background: #bbf7d0; }
    .meters { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
    .meters li { background: #fff; border: 3px solid #111827; border-radius: 12px; padding: .5rem .7rem; display: flex; flex-direction: column; gap: .15rem; }
    .meters li.full { background: #fff7ed; } .meters li.over { background: #fee2e2; } .meters li.locked { background: #f3f4f6; }
    .m-name { font-size: .85rem; font-weight: 800; color: #4b5563; text-transform: uppercase; letter-spacing: .04em; }
    .m-val { font-size: 1.2rem; font-weight: 900; display: inline-flex; align-items: center; gap: .3rem; }
    .bar { height: 8px; border: 2px solid #111827; border-radius: 99px; background: #fff; overflow: hidden; }
    .bar i { display: block; height: 100%; background: #22c55e; }
    .full .bar i { background: #f59e0b; } .over .bar i { background: #ef4444; }
    .tiers { display: flex; flex-direction: column; gap: .8rem; }
    .tier { text-align: left; width: 100%; padding: .9rem 1rem; border: 4px solid #111827; border-radius: 16px; background: #fff; color: #111827;
      font-family: inherit; cursor: pointer; box-shadow: 4px 4px 0 #111827; display: flex; flex-direction: column; gap: .4rem; touch-action: manipulation; }
    .tier.hl { background: #fef08a; box-shadow: 4px 4px 0 #111827, 0 0 0 4px #fbbf24; }
    .tier:active:not(:disabled) { transform: translate(3px, 3px); box-shadow: 1px 1px 0 #111827; }
    .tier:disabled { opacity: .6; cursor: wait; }
    .t-top { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; }
    .t-top strong { font-size: 1.3rem; font-weight: 900; }
    .price { font-size: 1.7rem; font-weight: 900; }
    .tier ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .15rem; }
    .tier li { font-weight: 800; font-size: 1rem; display: flex; gap: .35rem; align-items: center; --icon-size: 1rem; }
    .tier li app-icon { color: #16a34a; }
    .t-cta { align-self: stretch; text-align: center; margin-top: .2rem; padding: .55rem; border: 3px solid #111827; border-radius: 12px;
      background: #fbbf24; font-weight: 900; font-size: 1.2rem; display: inline-flex; align-items: center; justify-content: center; gap: .35rem; }
    .lock-line { display: flex; gap: .45rem; align-items: center; margin: -.2rem 0 .9rem; padding: .5rem .7rem; border: 2px dashed #111827;
      border-radius: 10px; background: #fff; font-weight: 800; }
    .lock-line.locked { background: #e5e7eb; border-style: solid; }
    .fine { margin-top: .6rem; font-size: .9rem; color: #4b5563; }
    .code-form, .society .row { display: flex; gap: .6rem; margin-top: 1rem; }
    .code-input, .society input { flex: 1; min-width: 0; padding: .8rem 1rem; font-weight: 900; font-size: max(16px, 1.1rem); font-family: inherit;
      border: 3px solid #111827; border-radius: 12px; background: #fff; color: #111827; }
    .code-input { letter-spacing: .12em; text-transform: uppercase; }
    .small-btn { min-width: 6.5rem; min-height: 52px; border: 3px solid #111827; border-radius: 12px; background: #bbf7d0; font-weight: 900;
      font-size: 1.05rem; font-family: inherit; color: #111827; box-shadow: 3px 3px 0 #111827; cursor: pointer; }
    .small-btn:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827; }
    .society { margin: 0 0 1rem; padding: .8rem; border: 3px dashed #111827; border-radius: 14px; background: #fff; }
    .society label { display: flex; flex-direction: column; gap: .1rem; }
    .society strong { font-size: 1.15rem; font-weight: 900; }
    .society small { font-weight: 700; color: #4b5563; }
    .society .row { margin-top: .6rem; }
    .celebrate { display: flex; gap: .8rem; align-items: center; background: #bbf7d0; border: 3px solid #111827; border-radius: 14px;
      padding: .8rem; margin-bottom: 1rem; --icon-size: 2.4rem; animation: pop .4s cubic-bezier(.2,1.4,.4,1); }
    .celebrate h3 { font-size: 1.2rem; }
    .wait { text-align: center; padding: 1rem 0; display: flex; flex-direction: column; align-items: center; gap: .5rem; }
    .spinner { width: 44px; height: 44px; border: 5px solid #111827; border-top-color: #fbbf24; border-radius: 50%; animation: spin .8s linear infinite; }
    .note { margin-top: 1rem; }
    .error { margin-top: 1rem; color: #b91c1c; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pop { from { transform: scale(.8); opacity: 0; } }
  `]
})
export class UnlockCrawlComponent implements OnInit, OnDestroy {
  @Input({ required: true }) eventId!: string;
  /** Fires with every fresh payment/plan state, so the page can show limits next to each section. */
  @Output() stateChange = new EventEmitter<PaymentState>();

  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private prompts = inject(PlanPromptService);
  private usage = inject(UsageService);
  private offerSeen = false;
  highlight = this.prompts.highlight;

  state = signal<PaymentState | null>(null);
  busy = signal(false);
  waiting = signal(false);
  justPaid = signal(false);
  cancelled = signal(false);
  savedSociety = signal(false);
  error = signal('');
  societyDraft = '';
  pendingCode = getPendingCode();
  private pollTimer: any = null;
  private polls = 0;

  ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    const paid = q.get('paid');
    this.cancelled.set(paid === '0');
    if (q.get('unlocked') === 'code') {
      this.justPaid.set(true);
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
    if (paid === '1') {
      this.waiting.set(true);
      const sessionId = q.get('session_id');
      // Tidy the URL so a refresh doesn't re-run this
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
      if (sessionId) {
        this.http.post<any>('/api/payments/confirm', { event_id: this.eventId, session_id: sessionId }).subscribe({
          next: () => this.load(), error: () => this.load(),
        });
        return;
      }
    }
    this.load();
  }

  ngOnDestroy() { if (this.pollTimer) clearTimeout(this.pollTimer); }

  lim(s: PaymentState): PlanLimits {
    return s.plans?.[s.plan || 'free'] || { label: 'Free', teams: null, players: null, refs: null, media: true };
  }

  planLabel(s: PaymentState) { return s.tier === 'code' ? 'Code' : this.lim(s).label; }

  meters(s: PaymentState) {
    const l = this.lim(s), u = s.usage || { teams: 0, players: 0, refs: 1 };
    return (['teams', 'players', 'refs'] as const).map(key => {
      const max = l[key], used = u[key];
      return {
        key, max, label: key === 'refs' ? 'Refs' : key[0].toUpperCase() + key.slice(1),
        text: max === null ? `${used} · unlimited` : `${used} of ${max}`,
        pct: max ? Math.min(100, Math.round(used / max * 100)) : 0,
        full: max !== null && used >= max, over: max !== null && used > max,
      };
    });
  }

  tierGives(key: string) { return key === 'upgrade' ? 'society' : key; }

  perks(s: PaymentState, key: string): string[] {
    const p = s.plans?.[this.tierGives(key)];
    if (!p) return [];
    const n = (v: number | null, word: string) => v === null ? `Unlimited ${word}` : `Up to ${v} ${word}`;
    const out = [p.teams === null ? 'Unlimited teams' : `Up to ${p.teams} teams`, n(p.players, 'players'),
      p.refs === null ? 'Unlimited refs' : `${p.refs} refs (you + ${p.refs - 1})`, 'Photo gallery & videos'];
    if (this.tierGives(key) === 'society') out.push("Your society's name on the reveal, recap and poster");
    if (key !== 'upgrade') out.push(`Open for ${s.lock_days || 20} days from when it starts`);
    if (key === 'upgrade') return out.filter(x => !x.startsWith('Photos'));
    return out;
  }

  redeem(ev: Event, code: string) {
    ev.preventDefault();
    if (!code.trim() || this.busy()) return;
    this.busy.set(true); this.error.set('');
    this.http.post<any>('/api/redeem-access-code', { event_id: this.eventId, code }).subscribe({
      next: () => { this.busy.set(false); this.justPaid.set(true); clearPendingCode(); this.pendingCode = ''; this.load(); },
      error: (err) => { this.busy.set(false); this.error.set(err?.error?.received || "That code doesn't work."); },
    });
  }

  load() {
    this.http.post<any>('/api/payments/status', { event_id: this.eventId }).subscribe({
      next: (res) => {
        const s: PaymentState = res?.received || { available: false };
        this.state.set(s);
        if (!this.societyDraft) this.societyDraft = s.society_name || '';
        this.stateChange.emit(s);
        if (!s.paid && s.available && !this.offerSeen) { this.offerSeen = true; this.usage.track('unlock_opened', undefined, this.eventId); }
        // Back from Stripe: the confirm call above has already asked Stripe; poll in case it was slow
        const done = !!s.paid;
        if (this.waiting() && !done) {
          if (this.polls++ < 20) { this.pollTimer = setTimeout(() => this.load(), 3000); }
          else {
            this.waiting.set(false);
            this.error.set("Still waiting for Stripe. Refresh in a minute. If it still says not paid, you weren't charged.");
          }
        } else if (this.waiting()) {
          this.waiting.set(false); this.justPaid.set(true);
        }
      },
      error: () => this.state.set({ available: false })
    });
  }

  buy(tier: string) {
    this.busy.set(true);
    this.error.set('');
    this.http.post<any>('/api/payments/checkout', { event_id: this.eventId, tier }).subscribe({
      next: (res) => {
        const url = res?.received?.url;
        if (url) { window.location.href = url; } else { this.fail(res?.received); }
      },
      error: (err) => this.fail(err?.error?.received)
    });
  }

  saveSociety(ev: Event) {
    ev.preventDefault();
    this.busy.set(true); this.error.set('');
    this.http.post<any>('/api/set-society-name', { event_id: this.eventId, name: this.societyDraft }).subscribe({
      next: () => { this.busy.set(false); this.savedSociety.set(true); setTimeout(() => this.savedSociety.set(false), 2500); this.load(); },
      error: (err) => { this.busy.set(false); this.error.set(err?.error?.received || "Couldn't save the name."); },
    });
  }

  private fail(msg?: string) {
    this.busy.set(false);
    this.error.set(msg || 'Could not start the payment. Try again.');
  }

  day(iso: string) { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  daysLeft(iso: string) {
    const d = Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
    return d <= 1 ? 'last day' : `${d} days left`;
  }

  price(pence: number) { return '£' + (pence / 100).toFixed(2).replace(/\.00$/, ''); }
}
