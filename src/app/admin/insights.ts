// OWNER-only usage insights (plan_cc8014ffb93bd71f): funnels, struggle board, errors, speed, feedback, crawl timeline.
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

const STEP_LABELS: Record<string, string> = {
  landing_cta: 'Tapped Start on the homepage', signup_done: 'Made an account', crawl_created: 'Created a crawl',
  invite_copied: 'Shared the invite', crawl_started: 'Started the crawl', crawl_ended: 'Ended the crawl',
  recap_viewed: 'Opened a recap', run_again: 'Tapped Run it again',
  join_opened: 'Opened an invite link', join_name_entered: 'Typed a name', join_team_picked: 'Picked a team', join_done: 'Joined',
  unlock_opened: 'Saw the plans', checkout_started: 'Went to Stripe', checkout_returned: 'Paid',
};
const FUNNEL_TITLES: Record<string, string> = { organiser: 'Organisers', join: 'Players joining', money: 'Paying' };

@Component({
  selector: 'app-insights',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DatePipe],
  styles: [`
    .wrap { width: min(980px, 100%); padding: 0 .8rem 3rem; box-sizing: border-box; color: #111827; }
    .top { display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; margin-bottom: 1rem; }
    .top h2 { color: #f0f8ff; margin: 0 auto 0 0; font-weight: 900; text-transform: uppercase; }
    .btn { min-height: 44px; padding: .4rem .9rem; border: 3px solid #111827; border-radius: 12px; background: #fff; font: inherit; font-weight: 900;
      box-shadow: 3px 3px 0 #000; cursor: pointer; color: #111827; text-decoration: none; display: inline-flex; align-items: center; }
    .btn.on { background: #fbbf24; }
    .card { background: #f0f8ff; border: 3px solid #111827; border-radius: 16px; box-shadow: 6px 6px 0 #fbbf24; padding: 1rem; margin-bottom: 1.2rem; overflow-x: auto; }
    .card h3 { margin: 0 0 .7rem; font-size: 1.15rem; font-weight: 900; text-transform: uppercase; border-bottom: 3px solid #111827; padding-bottom: .3rem; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: .6rem; }
    .stat { background: #fff; border: 3px solid #111827; border-radius: 12px; padding: .6rem; text-align: center; font-weight: 800; }
    .stat b { display: block; font-size: 1.6rem; }
    .step { display: grid; grid-template-columns: minmax(9rem, 1.2fr) 2fr 4.5rem; gap: .6rem; align-items: center; padding: .3rem 0; font-weight: 800; }
    .bar { height: 22px; background: #e2e8f0; border: 2px solid #111827; border-radius: 8px; overflow: hidden; }
    .bar i { display: block; height: 100%; background: #fbbf24; }
    .drop { color: #b91c1c; font-size: .8rem; display: block; }
    table { width: 100%; border-collapse: collapse; font-weight: 700; font-size: .92rem; }
    th, td { text-align: left; padding: .35rem .4rem; border-bottom: 2px dashed #cbd5e1; vertical-align: top; }
    th { font-weight: 900; }
    td.n, th.n { text-align: right; white-space: nowrap; }
    .hot { color: #b91c1c; font-weight: 900; }
    .muted { color: #64748b; font-weight: 700; }
    .comment { padding: .5rem 0; border-bottom: 2px dashed #cbd5e1; }
    .comment p { margin: .2rem 0 0; font-weight: 700; white-space: pre-wrap; }
    .face { font-size: 1.3rem; }
    select { min-height: 44px; border: 3px solid #111827; border-radius: 12px; font: inherit; font-weight: 800; padding: 0 .5rem; max-width: 100%; }
    .tl { font-family: ui-monospace, monospace; font-size: .82rem; }
    .err { color: #fecaca; font-weight: 800; }
    @media (max-width: 640px) { .stats { grid-template-columns: 1fr 1fr 1fr; } .stat b { font-size: 1.2rem; } .step { grid-template-columns: 1fr 1fr 3.5rem; } }
  `],
  template: `
  <div class="wrap">
    <div class="top">
      <h2>Insights</h2>
      <button class="btn" *ngFor="let d of [7, 30, 90]" [class.on]="days === d" (click)="days = d; load()">{{ d }} days</button>
      <button class="btn" [class.on]="staff" (click)="staff = !staff; load()">{{ staff ? 'Incl. staff/QA' : 'Real people only' }}</button>
      <a class="btn" routerLink="/admin-dashboard">Back</a>
    </div>
    <p class="err" *ngIf="error">{{ error }}</p>

    <ng-container *ngIf="d">
      <section class="card">
        <h3>Last {{ d.days }} days</h3>
        <div class="stats">
          <div class="stat"><b>{{ d.totals.people || 0 }}</b>people</div>
          <div class="stat"><b>{{ d.totals.sessions || 0 }}</b>visits</div>
          <div class="stat"><b>{{ d.totals.events || 0 }}</b>events</div>
        </div>
      </section>

      <section class="card" *ngFor="let f of funnelKeys">
        <h3>{{ titles[f] }}</h3>
        <div class="step" *ngFor="let s of d.funnels[f]; let i = index">
          <span>{{ label(s.step) }}<span class="drop" *ngIf="i > 0 && dropAt(f, i) !== null">−{{ dropAt(f, i) }}% from the step above</span></span>
          <div class="bar"><i [style.width.%]="width(f, s.people)"></i></div>
          <span class="n">{{ s.people }}</span>
        </div>
        <p class="muted" *ngIf="f === 'organiser' && d.wizard.length">Wizard steps reached:
          <span *ngFor="let w of d.wizard; let last = last">step {{ w.step }}: {{ w.people }}{{ last ? '' : ' · ' }}</span></p>
      </section>

      <section class="card">
        <h3>Where people struggle</h3>
        <p class="muted" *ngIf="!d.struggle.length">Nothing yet.</p>
        <table *ngIf="d.struggle.length">
          <tr><th>Screen</th><th class="n">Views</th><th class="n">Rage taps</th><th class="n">Dead taps</th><th class="n">Form errors</th><th class="n">Errors</th><th class="n">Per 100 views</th></tr>
          <tr *ngFor="let r of d.struggle">
            <td>{{ r.route || '(start)' }}</td><td class="n">{{ r.views }}</td><td class="n">{{ r.rage }}</td><td class="n">{{ r.dead }}</td>
            <td class="n">{{ r.form }}</td><td class="n">{{ r.errors }}</td><td class="n" [class.hot]="r.per100 >= 10">{{ r.per100 }}</td></tr>
        </table>
        <ng-container *ngIf="d.elements.length">
          <h3 style="margin-top:1rem">Which buttons</h3>
          <table>
            <tr><th>Screen</th><th>What</th><th>Element</th><th class="n">Times</th></tr>
            <tr *ngFor="let e of d.elements"><td>{{ e.route }}</td><td>{{ kind(e.name) }}</td><td>{{ e.el }}</td><td class="n">{{ e.n }}</td></tr>
          </table>
        </ng-container>
      </section>

      <section class="card">
        <h3>What people said</h3>
        <table *ngIf="d.ratings.length">
          <tr><th>Asked</th><th class="n">😀</th><th class="n">😐</th><th class="n">😞</th><th class="n">Answers</th></tr>
          <tr *ngFor="let r of d.ratings"><td>{{ r.kind === 'recap' ? 'After the crawl' : r.kind === 'setup' ? 'Setting up' : r.kind }}</td>
            <td class="n">{{ r.happy }}</td><td class="n">{{ r.meh }}</td><td class="n" [class.hot]="r.sad > 0">{{ r.sad }}</td><td class="n">{{ r.n }}</td></tr>
        </table>
        <p class="muted" *ngIf="!d.comments.length">No comments yet.</p>
        <div class="comment" *ngFor="let c of d.comments">
          <span class="face">{{ c.rating === 3 ? '😀' : c.rating === 2 ? '😐' : c.rating === 1 ? '😞' : '💬' }}</span>
          <span class="muted"> {{ c.ts | date:'d MMM HH:mm' }} · {{ c.kind }} · {{ c.screen }}<ng-container *ngIf="c.crawl"> · {{ c.crawl }}</ng-container></span>
          <p>{{ c.text }}</p>
        </div>
      </section>

      <section class="card">
        <h3>Errors</h3>
        <p class="muted" *ngIf="!d.js_errors.length && !d.api.length">None. Nice.</p>
        <table *ngIf="d.api.length">
          <tr><th>Server call</th><th class="n">Status</th><th class="n">Times</th><th>Last</th></tr>
          <tr *ngFor="let a of d.api"><td>{{ a.path }}</td><td class="n">{{ a.status }}</td><td class="n">{{ a.n }}</td><td>{{ a.last | date:'d MMM HH:mm' }}</td></tr>
        </table>
        <table *ngIf="d.js_errors.length" style="margin-top:.8rem">
          <tr><th>App error</th><th>Screen</th><th class="n">Times</th><th>Last</th></tr>
          <tr *ngFor="let e of d.js_errors"><td>{{ e.msg }}</td><td>{{ e.route }}</td><td class="n">{{ e.n }}</td><td>{{ e.last | date:'d MMM HH:mm' }}</td></tr>
        </table>
      </section>

      <section class="card">
        <h3>Speed and screens</h3>
        <table>
          <tr><th>Device</th><th class="n">Loads</th><th class="n">Typical</th><th class="n">Slowest 10%</th></tr>
          <tr *ngFor="let k of ['phone', 'tablet', 'desktop']"><td>{{ k }}</td><td class="n">{{ d.speed[k].n }}</td>
            <td class="n">{{ secs(d.speed[k].median) }}</td><td class="n" [class.hot]="d.speed[k].p90 > 6000">{{ secs(d.speed[k].p90) }}</td></tr>
        </table>
        <table *ngIf="d.screens.length" style="margin-top:.8rem">
          <tr><th>Screen</th><th class="n">Visits</th><th class="n">Avg time</th></tr>
          <tr *ngFor="let s of d.screens"><td>{{ s.route }}</td><td class="n">{{ s.n }}</td><td class="n">{{ s.avg_s }} s</td></tr>
        </table>
      </section>

      <section class="card">
        <h3>One crawl, step by step</h3>
        <select [(ngModel)]="crawlId" (change)="loadCrawl()" aria-label="Pick a crawl">
          <option value="">Pick a crawl…</option>
          <option *ngFor="let c of d.crawls" [value]="c.id">{{ c.name }} ({{ c.n }} events, {{ c.last | date:'d MMM' }})</option>
        </select>
        <p class="muted" *ngIf="tl">{{ tl.people }} people (letters, not names). Newest last.</p>
        <table class="tl" *ngIf="tl?.events?.length">
          <tr><th>Time</th><th>Who</th><th>What</th><th>Screen</th><th>Details</th></tr>
          <tr *ngFor="let e of tl.events"><td>{{ e.ts.slice(11) }}</td><td>{{ e.who }} <span class="muted">{{ e.role }}</span></td>
            <td [class.hot]="bad(e.name)">{{ e.name }}</td><td>{{ e.route }}</td><td>{{ e.props ? (e.props | json) : '' }}</td></tr>
        </table>
      </section>
    </ng-container>
  </div>`,
})
export class InsightsComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  d: any = null;
  tl: any = null;
  days = 30;
  staff = false;
  crawlId = '';
  error = '';
  funnelKeys = ['organiser', 'join', 'money'];
  titles = FUNNEL_TITLES;

  ngOnInit() { this.load(); }

  load() {
    this.http.get<any>(`/api/owner/insights?days=${this.days}&staff=${this.staff ? 1 : 0}`).subscribe({
      next: r => { this.d = r; this.error = ''; this.cdr.detectChanges(); },
      error: e => { this.error = e.status === 403 || e.status === 401 ? 'Owner only.' : "Couldn't load insights."; this.cdr.detectChanges(); },
    });
  }

  loadCrawl() {
    if (!this.crawlId) { this.tl = null; return; }
    this.http.get<any>(`/api/owner/insights/crawl/${encodeURIComponent(this.crawlId)}`).subscribe({
      next: r => { this.tl = r; this.cdr.detectChanges(); },
    });
  }

  label(s: string) { return STEP_LABELS[s] || s; }
  kind(n: string) { return n === 'rage_tap' ? 'Tapped again and again' : n === 'dead_tap' ? 'Tapped a greyed-out button' : 'Got an error message'; }
  bad(n: string) { return ['rage_tap', 'dead_tap', 'form_error', 'api_fail', 'js_error'].includes(n); }
  secs(ms: number | null) { return ms == null ? '–' : (ms / 1000).toFixed(1) + ' s'; }
  width(f: string, people: number) {
    const top = Math.max(...this.d.funnels[f].map((s: any) => s.people), 1);
    return Math.round(100 * people / top);
  }
  dropAt(f: string, i: number): number | null {
    const steps = this.d.funnels[f];
    const prev = steps[i - 1].people;
    if (!prev) return null;
    const drop = Math.round(100 * (prev - steps[i].people) / prev);
    return drop > 0 ? drop : null;
  }
}
