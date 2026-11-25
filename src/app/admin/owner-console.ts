import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

// Owner console (OWNER only, on the admin dashboard): business numbers, weekly trends, every crawl in one table,
// payments, organisers and people. Data: GET /api/owner/overview (flask-backend/app/owner_console.py).
type Status = 'live' | 'played' | 'setup';
interface Crawl { id: string; name: string; created_at: string; organiser: string | null; type: string; plan: string; society: string | null;
  paid: number; teams: number; players: number; guests: number; pubs: number; refs: number; points: number; photos: number;
  last_activity: string | null; status: Status }
interface Series { key: string; label: string; money?: boolean }

@Component({
  selector: 'app-owner-console',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
  <section class="oc" *ngIf="d; else loading">
    <div class="oc-head">
      <h2>Owner console</h2>
      <span class="muted">Updated {{ d.generated_at }}</span>
      <button type="button" class="tiny" (click)="load()">Refresh</button>
    </div>

    <!-- Headline numbers -->
    <div class="kpis">
      <div class="kpi hero"><small>Revenue</small><strong>£{{ d.kpis.revenue | number:'1.2-2' }}</strong><span>£{{ d.kpis.revenue_30d | number:'1.2-2' }} in the last 30 days</span></div>
      <div class="kpi hero"><small>Paid crawls</small><strong>{{ d.kpis.paid_crawls }}</strong><span>{{ d.kpis.conversion }}% of crawls · {{ d.kpis.codes_used }} by code</span></div>
      <div class="kpi"><small>Crawls</small><strong>{{ d.kpis.crawls }}</strong><span>{{ d.kpis.crawls_30d }} in 30 days · {{ d.kpis.played }} played</span></div>
      <div class="kpi" [class.hot]="d.kpis.live_now"><small>Live now</small><strong>{{ d.kpis.live_now }}</strong><span>activity in the last 3 h</span></div>
      <div class="kpi"><small>Players</small><strong>{{ d.kpis.players_total }}</strong><span>{{ d.kpis.avg_players }} per crawl on average</span></div>
      <div class="kpi"><small>People</small><strong>{{ d.kpis.accounts }}</strong><span>accounts · {{ d.kpis.guests }} guests</span></div>
      <div class="kpi"><small>Organisers</small><strong>{{ d.kpis.organisers }}</strong><span>made at least one crawl</span></div>
      <div class="kpi"><small>Checkouts</small><strong>{{ d.kpis.checkouts_paid }}/{{ d.kpis.checkouts }}</strong><span>paid / started</span></div>
      <div class="kpi"><small>Points logged</small><strong>{{ d.kpis.points | number }}</strong><span>{{ d.kpis.photos | number }} photos</span></div>
      <div class="kpi"><small>Push subscribers</small><strong>{{ d.kpis.push_subs }}</strong><span>phones with notifications</span></div>
      <div class="kpi" [class.warn]="d.kpis.failed_logins_24h > 20"><small>Failed logins</small><strong>{{ d.kpis.failed_logins_24h }}</strong><span>last 24 h</span></div>
    </div>

    <!-- Weekly trends: one small chart per measure, same 12 weeks -->
    <h3>Last 12 weeks <button type="button" class="tiny" (click)="showTable = !showTable">{{ showTable ? 'Charts' : 'Table' }}</button></h3>
    <div class="multiples" *ngIf="!showTable">
      <figure class="mini" *ngFor="let s of series">
        <figcaption><span>{{ s.label }}</span><b>{{ total(s) }}</b></figcaption>
        <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none" role="img" [attr.aria-label]="s.label + ' per week'">
          <line class="base" x1="0" [attr.y1]="H - 1" [attr.x2]="W" [attr.y2]="H - 1"></line>
          <g *ngFor="let v of d.weekly[s.key]; let i = index">
            <rect class="hit" [attr.x]="i * step" y="0" [attr.width]="step" [attr.height]="H"
                  (mouseenter)="tip = { s: s, i: i }" (mouseleave)="tip = null" (click)="tip = { s: s, i: i }"></rect>
            <path class="bar" [class.on]="tip?.s === s && tip?.i === i" [attr.d]="bar(v, i, s.key)"></path>
          </g>
        </svg>
        <div class="axis"><span>{{ d.weekly.labels[0] }}</span><span>this week</span></div>
        <div class="tip" *ngIf="tip?.s === s">w/c {{ d.weekly.labels[tip!.i] }}: <b>{{ fmt(d.weekly[s.key][tip!.i], s) }}</b></div>
      </figure>
    </div>
    <div class="table-wrap" *ngIf="showTable">
      <table>
        <thead><tr><th>Week of</th><th *ngFor="let s of series" class="num">{{ s.label }}</th></tr></thead>
        <tbody><tr *ngFor="let l of d.weekly.labels; let i = index"><td>{{ l }}</td><td *ngFor="let s of series" class="num">{{ fmt(d.weekly[s.key][i], s) }}</td></tr></tbody>
      </table>
    </div>

    <!-- Mix -->
    <div class="mix-grid">
      <div class="mix">
        <h4>Plans</h4>
        <div class="mrow" *ngFor="let m of mix(d.plan_mix)"><span>{{ planLabel[m.k] || m.k }}</span><i><em [style.width.%]="m.pct"></em></i><b>{{ m.v }}</b></div>
      </div>
      <div class="mix">
        <h4>Crawl types</h4>
        <div class="mrow" *ngFor="let m of mix(d.type_mix)"><span>{{ typeLabel[m.k] || m.k }}</span><i><em [style.width.%]="m.pct"></em></i><b>{{ m.v }}</b></div>
      </div>
      <div class="mix">
        <h4>Features switched on</h4>
        <div class="mrow" *ngFor="let f of featureRows()"><span>{{ f.label }}</span><i><em [style.width.%]="f.pct"></em></i><b>{{ f.pct }}%</b></div>
      </div>
    </div>

    <!-- Every crawl -->
    <h3>Crawls <span class="muted">{{ shownCrawls().length }} of {{ d.crawls.length }}</span></h3>
    <div class="filters">
      <input type="search" [(ngModel)]="q" placeholder="Search crawl, organiser or society…">
      <button type="button" *ngFor="let f of filters" class="chip" [class.on]="filter === f.k" (click)="filter = f.k">{{ f.label }} <small>{{ count(f.k) }}</small></button>
    </div>
    <div class="table-wrap">
      <table class="crawls">
        <thead><tr>
          <th *ngFor="let c of cols" [class.num]="c.num" (click)="sortBy(c.k)" class="sortable">{{ c.label }}<span *ngIf="sort === c.k">{{ dir > 0 ? ' ▲' : ' ▼' }}</span></th>
        </tr></thead>
        <tbody>
          <tr *ngFor="let c of shownCrawls()">
            <td><span class="st" [class]="c.status">{{ c.status }}</span></td>
            <td class="name"><a [routerLink]="['/event-details', c.id]">{{ c.name }}</a><small *ngIf="c.society">{{ c.society }}</small></td>
            <td>{{ c.organiser || '—' }}</td>
            <td>{{ typeLabel[c.type] || c.type }}</td>
            <td><span class="plan" [class]="c.plan">{{ planLabel[c.plan] || c.plan }}</span></td>
            <td class="num">{{ c.paid ? '£' + (c.paid | number:'1.2-2') : '' }}</td>
            <td class="num">{{ c.teams }}</td>
            <td class="num">{{ c.players }}<small *ngIf="c.guests"> ({{ c.guests }}g)</small></td>
            <td class="num">{{ c.pubs }}</td>
            <td class="num">{{ c.points }}</td>
            <td class="num">{{ c.photos }}</td>
            <td class="date">{{ c.created_at }}</td>
            <td class="date">{{ c.last_activity || '—' }}</td>
            <td class="links"><a [routerLink]="['/ref', c.id]">Ref</a> <a [routerLink]="['/recap', c.id]">Recap</a></td>
          </tr>
          <tr *ngIf="!shownCrawls().length"><td [attr.colspan]="cols.length + 1" class="muted">No crawls match.</td></tr>
        </tbody>
      </table>
    </div>

    <div class="two">
      <div>
        <h3>Payments <span class="muted">latest 15</span></h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Crawl</th><th>Tier</th><th class="num">£</th><th>Status</th></tr></thead>
            <tbody>
              <tr *ngFor="let p of d.payments"><td class="date">{{ p.at }}</td><td>{{ p.crawl }}</td><td>{{ p.tier }}</td>
                <td class="num">{{ p.amount | number:'1.2-2' }}</td><td><span class="st" [class]="p.status === 'paid' ? 'live' : 'setup'">{{ p.status }}</span></td></tr>
              <tr *ngIf="!d.payments.length"><td colspan="5" class="muted">No checkouts yet.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div>
        <h3>Top organisers</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Organiser</th><th class="num">Crawls</th><th class="num">Players</th><th class="num">Paid £</th><th>Latest</th></tr></thead>
            <tbody>
              <tr *ngFor="let o of d.organisers"><td>{{ o.name }}</td><td class="num">{{ o.crawls }}</td><td class="num">{{ o.players }}</td>
                <td class="num">{{ o.paid | number:'1.2-2' }}</td><td class="date">{{ o.last }}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <h3>People with accounts <span class="muted">newest first</span></h3>
    <input type="search" class="people-q" [(ngModel)]="pq" placeholder="Search people…">
    <div class="table-wrap short">
      <table>
        <thead><tr><th>Name</th><th>Role</th><th class="num">Crawls played</th><th class="num">Organised</th><th>Joined</th></tr></thead>
        <tbody><tr *ngFor="let u of shownPeople()"><td>{{ u.name }}</td><td><span class="role" [class]="u.role.toLowerCase()">{{ u.role.toLowerCase() }}</span></td>
          <td class="num">{{ u.crawls }}</td><td class="num">{{ u.organised }}</td><td class="date">{{ u.joined }}</td></tr></tbody>
      </table>
    </div>
  </section>
  <ng-template #loading><section class="oc"><p class="muted">{{ error || 'Loading the numbers…' }}</p></section></ng-template>
  `,
  styles: [`
    :host { display: block; }
    .oc { --ink: #111827; --muted: #4b5563; --line: #e5e7eb; --bar: #f59e0b; --bar-on: #b45309; --card: #fff;
      background: #f8fafc; color: var(--ink); border: 3px solid var(--ink); border-radius: 16px; box-shadow: 5px 5px 0 #fbbf24;
      padding: 1rem; font-family: "Nunito", sans-serif; font-variant-numeric: tabular-nums; }
    .oc-head { display: flex; align-items: baseline; gap: .8rem; flex-wrap: wrap; }
    h2 { margin: 0; font-size: 1.6rem; font-weight: 900; }
    h3 { margin: 1.4rem 0 .5rem; font-size: 1.05rem; font-weight: 900; text-transform: uppercase; letter-spacing: .04em; display: flex; gap: .6rem; align-items: center; }
    h4 { margin: 0 0 .4rem; font-size: .85rem; font-weight: 900; text-transform: uppercase; color: var(--muted); }
    .muted { color: var(--muted); font-weight: 700; font-size: .85rem; text-transform: none; letter-spacing: 0; }
    .tiny { border: 2px solid var(--ink); border-radius: 8px; background: #fff; font: inherit; font-weight: 800; font-size: .8rem; padding: .15rem .55rem; cursor: pointer; text-transform: none; letter-spacing: 0; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: .5rem; margin-top: .8rem; }
    .kpi { background: var(--card); border: 2px solid var(--ink); border-radius: 12px; padding: .55rem .7rem; display: flex; flex-direction: column; min-width: 0; }
    .kpi small { font-weight: 900; font-size: .72rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
    .kpi strong { font-size: 1.7rem; font-weight: 900; line-height: 1.15; }
    .kpi span { font-size: .78rem; font-weight: 700; color: var(--muted); }
    .kpi.hero { background: #fef3c7; } .kpi.hero strong { font-size: 2rem; }
    .kpi.hot { background: #dcfce7; } .kpi.warn { background: #fee2e2; }
    .multiples { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: .5rem; }
    .mini { margin: 0; background: var(--card); border: 2px solid var(--ink); border-radius: 12px; padding: .5rem .6rem .4rem; position: relative; }
    .mini figcaption { display: flex; justify-content: space-between; font-weight: 900; font-size: .8rem; margin-bottom: .3rem; }
    .mini figcaption span { color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
    .mini svg { width: 100%; height: 64px; display: block; }
    .bar { fill: var(--bar); pointer-events: none; } .bar.on { fill: var(--bar-on); }
    .hit { fill: transparent; cursor: pointer; }
    .base { stroke: #9ca3af; stroke-width: 1; vector-effect: non-scaling-stroke; }
    .axis { display: flex; justify-content: space-between; font-size: .68rem; font-weight: 700; color: var(--muted); margin-top: .15rem; }
    .tip { position: absolute; right: .5rem; top: 1.7rem; background: var(--ink); color: #fff; font-size: .75rem; font-weight: 700; padding: .15rem .45rem; border-radius: 6px; pointer-events: none; }
    .mix-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: .5rem; margin-top: 1rem; }
    .mix { background: var(--card); border: 2px solid var(--ink); border-radius: 12px; padding: .6rem .7rem; }
    .mrow { display: grid; grid-template-columns: 7.5rem 1fr 2.6rem; align-items: center; gap: .4rem; font-size: .82rem; font-weight: 800; margin-bottom: .25rem; }
    .mrow i { height: 10px; background: var(--line); border-radius: 0 4px 4px 0; overflow: hidden; }
    .mrow em { display: block; height: 100%; background: var(--bar); border-radius: 0 4px 4px 0; }
    .mrow b { text-align: right; }
    .filters { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: .5rem; }
    .filters input, .people-q { flex: 1 1 14rem; min-height: 40px; border: 2px solid var(--ink); border-radius: 10px; padding: .3rem .6rem; font: inherit; font-weight: 700; font-size: max(16px, .95rem); box-sizing: border-box; }
    .people-q { width: 100%; margin-bottom: .4rem; }
    .chip { min-height: 40px; border: 2px solid var(--ink); border-radius: 999px; background: #fff; font: inherit; font-weight: 800; padding: 0 .8rem; cursor: pointer; }
    .chip.on { background: var(--ink); color: #fff; } .chip small { opacity: .7; }
    .table-wrap { overflow-x: auto; background: var(--card); border: 2px solid var(--ink); border-radius: 12px; }
    .table-wrap.short { max-height: 420px; overflow-y: auto; }
    table { border-collapse: collapse; width: 100%; font-size: .85rem; }
    th, td { padding: .4rem .55rem; text-align: left; border-bottom: 1px solid var(--line); white-space: nowrap; }
    th { position: sticky; top: 0; background: #f1f5f9; font-weight: 900; font-size: .72rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
    th.sortable { cursor: pointer; user-select: none; }
    td { font-weight: 700; }
    .num { text-align: right; }
    .date { color: var(--muted); font-size: .8rem; }
    td.name a { color: var(--ink); font-weight: 900; } td.name small { display: block; color: var(--muted); font-size: .72rem; }
    td small { color: var(--muted); }
    .links a { color: #1d4ed8; font-weight: 800; margin-right: .3rem; }
    tbody tr:hover { background: #fffbeb; }
    .st, .plan, .role { display: inline-block; padding: .05rem .45rem; border-radius: 999px; font-size: .72rem; font-weight: 900; border: 1.5px solid var(--ink); text-transform: uppercase; }
    .st.live { background: #bbf7d0; } .st.played { background: #e0e7ff; } .st.setup { background: #f3f4f6; }
    .plan.free { background: #f3f4f6; } .plan.group { background: #fde68a; } .plan.society { background: #fdba74; } .plan.code { background: #c7d2fe; }
    .role.owner { background: #fdba74; } .role.admin { background: #fde68a; } .role.player { background: #f3f4f6; }
    .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 1rem; }
  `]
})
export class OwnerConsoleComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  d: any = null;
  error = '';
  showTable = false;
  tip: { s: Series; i: number } | null = null;
  q = ''; pq = '';
  filter: 'all' | Status | 'paid' | 'free' = 'all';
  sort: keyof Crawl = 'created_at'; dir = -1;
  readonly W = 120; readonly H = 60;
  get step() { return this.W / (this.d?.weekly?.labels?.length || 12); }

  series: Series[] = [
    { key: 'crawls', label: 'New crawls' }, { key: 'revenue', label: 'Revenue', money: true },
    { key: 'accounts', label: 'New accounts' }, { key: 'guests', label: 'Guest joins' }, { key: 'points', label: 'Points logged' },
  ];
  filters = [
    { k: 'all' as const, label: 'All' }, { k: 'live' as const, label: 'Live' }, { k: 'played' as const, label: 'Played' },
    { k: 'setup' as const, label: 'Set up only' }, { k: 'paid' as const, label: 'Paid' }, { k: 'free' as const, label: 'Free' },
  ];
  cols: { k: keyof Crawl; label: string; num?: boolean }[] = [
    { k: 'status', label: 'Status' }, { k: 'name', label: 'Crawl' }, { k: 'organiser', label: 'Organiser' }, { k: 'type', label: 'Type' },
    { k: 'plan', label: 'Plan' }, { k: 'paid', label: '£', num: true }, { k: 'teams', label: 'Teams', num: true },
    { k: 'players', label: 'Players', num: true }, { k: 'pubs', label: 'Pubs', num: true }, { k: 'points', label: 'Points', num: true },
    { k: 'photos', label: 'Photos', num: true }, { k: 'created_at', label: 'Created' }, { k: 'last_activity', label: 'Last activity' },
  ];
  planLabel: Record<string, string> = { free: 'Free', group: 'Group', society: 'Society', code: 'Code', upgrade: 'Society' };
  typeLabel: Record<string, string> = { rules: 'Rules', golf: 'Pub golf', hunt: 'Hunt' };
  featureLabel: Record<string, string> = { teams: 'Teams', general_rules: 'Crawl rules', pub_rules: 'Pub rules', wheel: 'Spin the wheel',
    awards: 'Awards', photos: 'Photos', qr_join: 'QR join', welfare: 'Welfare kit', hunt: 'Missions', pub_golf: 'Pub golf',
    headcount: 'Headcount', secret_missions: 'Secret missions' };

  ngOnInit() { this.load(); }

  load() {
    this.http.get<any>('/api/owner/overview').subscribe({
      next: (r) => { this.d = r.received; this.error = ''; this.cdr.detectChanges(); },
      error: () => { this.error = "Couldn't load the numbers."; this.cdr.detectChanges(); },
    });
  }

  /** A bar with a 2px-rounded top, anchored to the baseline, 2px gap between bars. */
  bar(v: number, i: number, key: string) {
    const max = Math.max(1, ...this.d.weekly[key]);
    const h = v ? Math.max(2, (v / max) * (this.H - 4)) : 0;
    if (!h) return '';
    const gap = 2, x = i * this.step + gap / 2, w = this.step - gap, y = this.H - 1 - h, r = Math.min(2, w / 2, h);
    return `M${x},${this.H - 1}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${this.H - 1}Z`;
  }
  total(s: Series) { return this.fmt(this.d.weekly[s.key].reduce((a: number, b: number) => a + b, 0), s); }
  fmt(v: number, s: Series) { return s.money ? '£' + (v || 0).toFixed(2) : String(Math.round(v || 0)); }

  mix(m: Record<string, number>) {
    const total = Object.values(m).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k, v, pct: Math.round(100 * v / total) }));
  }
  featureRows() {
    return Object.entries(this.d.features || {}).map(([k, v]) => ({ label: this.featureLabel[k] || k, pct: v as number })).sort((a, b) => b.pct - a.pct);
  }

  private matches(c: Crawl, f: string) {
    return f === 'all' || c.status === f || (f === 'paid' && c.plan !== 'free') || (f === 'free' && c.plan === 'free');
  }
  count(f: string) { return (this.d?.crawls || []).filter((c: Crawl) => this.matches(c, f)).length; }
  sortBy(k: keyof Crawl) { if (this.sort === k) this.dir = -this.dir; else { this.sort = k; this.dir = typeof this.d.crawls[0]?.[k] === 'number' ? -1 : 1; } }
  shownCrawls(): Crawl[] {
    const q = this.q.trim().toLowerCase();
    return (this.d.crawls as Crawl[])
      .filter(c => this.matches(c, this.filter))
      .filter(c => !q || [c.name, c.organiser, c.society].some(x => (x || '').toLowerCase().includes(q)))
      .sort((a, b) => {
        const x = a[this.sort] ?? '', y = b[this.sort] ?? '';
        return (x < y ? -1 : x > y ? 1 : 0) * this.dir;
      });
  }
  shownPeople() {
    const q = this.pq.trim().toLowerCase();
    return (this.d.people as any[]).filter(u => !q || u.name.toLowerCase().includes(q));
  }
}
