import { ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { IconComponent } from './icon';

// Pub golf, an optional way to score a crawl. Each pub is a hole with a par; sips + penalties are strokes;
// lowest against par wins. mode: 'ref' (score anyone at this hole), 'player' (your own score + table),
// 'setup' (pars for every pub).
interface GPub { id: string; name: string; order: number; par: number; drink: string | null }
interface GPlayer { user_id: string; name: string; team: string | null; team_id: string | null; colour: string | null; holes: number; strokes: number; vs_par: number }
interface GTeam { team_id: string; team: string; colour: string; avg_vs_par: number }
interface GState { pubs: GPub[]; current_pub_id: string | null; scores: Record<string, Record<string, { strokes: number; penalties: number }>>;
  players: GPlayer[]; teams: GTeam[]; me: string; can_manage: boolean; drinks: Record<string, number> }

@Component({
  selector: 'app-pub-golf',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  template: `
  <section class="golf" *ngIf="s">
    <!-- SETUP: a par for every pub -->
    <ng-container *ngIf="mode === 'setup'">
      <h2><span class="flag"><app-icon name="flag"></app-icon></span> Pub golf pars</h2>
      <p class="hint">Each pub is a hole. Par = the sips it should take: pint 4, wine or cocktail 3, shot 1. Lowest score wins.</p>
      <p class="hint" *ngIf="!s.pubs.length">Add your pubs first.</p>
      <div class="par-row" *ngFor="let p of s.pubs; let i = index">
        <span class="hole">{{ i + 1 }}</span>
        <strong class="pname">{{ p.name }}</strong>
        <select [ngModel]="p.drink || ''" (ngModelChange)="setDrink(p, $event)" [name]="'drink-' + p.id" aria-label="Drink">
          <option value="">Any drink</option>
          <option *ngFor="let d of drinkNames" [value]="d">{{ d | titlecase }}</option>
        </select>
        <div class="mini-step">
          <button type="button" (click)="setPar(p, p.par - 1)" aria-label="Lower par">−</button>
          <span>Par {{ p.par }}</span>
          <button type="button" (click)="setPar(p, p.par + 1)" aria-label="Raise par">+</button>
        </div>
      </div>
    </ng-container>

    <!-- REF + PLAYER: this hole -->
    <ng-container *ngIf="mode !== 'setup' && hole as h">
      <div class="hole-head">
        <span class="flag"><app-icon name="flag"></app-icon></span>
        <div>
          <small>Pub golf · hole {{ holeNumber }} of {{ s.pubs.length }}</small>
          <strong>Par {{ h.par }}<ng-container *ngIf="h.drink"> · {{ h.drink | titlecase }}</ng-container></strong>
        </div>
        <div class="par-edit" *ngIf="mode === 'ref' && s.can_manage">
          <button type="button" (click)="setPar(h, h.par - 1)" aria-label="Lower par">−</button>
          <button type="button" (click)="setPar(h, h.par + 1)" aria-label="Raise par">+</button>
        </div>
      </div>

      <!-- player: just me -->
      <div class="me-score" *ngIf="mode === 'player' && isPlaying">
        <div class="score-line">
          <span class="lbl">Sips</span>
          <button type="button" class="st minus" (click)="bump(s.me, 'strokes', -1)">−</button>
          <span class="num">{{ score(s.me).strokes }}</span>
          <button type="button" class="st plus" (click)="bump(s.me, 'strokes', 1)">+</button>
        </div>
        <div class="score-line">
          <span class="lbl">Penalties</span>
          <button type="button" class="st minus" (click)="bump(s.me, 'penalties', -1)">−</button>
          <span class="num">{{ score(s.me).penalties }}</span>
          <button type="button" class="st plus" (click)="bump(s.me, 'penalties', 1)">+</button>
        </div>
        <p class="you">You: <strong>{{ fmt(mine?.vs_par ?? 0) }}</strong> after {{ mine?.holes || 0 }} {{ (mine?.holes || 0) === 1 ? 'hole' : 'holes' }}</p>
      </div>

      <!-- ref: everyone at this hole -->
      <div class="ref-list" *ngIf="mode === 'ref'">
        <div class="r-row" *ngFor="let p of refRows; trackBy: trackUser">
          <span class="dot" [style.background]="p.colour || '#d1d5db'"></span>
          <span class="r-name">{{ p.name }}<small>{{ p.holes ? fmt(p.vs_par) : "no score yet" }}</small></span>
          <button type="button" class="st minus" (click)="bump(p.user_id, 'strokes', -1)" aria-label="One fewer sip">−</button>
          <span class="num">{{ score(p.user_id).strokes }}</span>
          <button type="button" class="st plus" (click)="bump(p.user_id, 'strokes', 1)" aria-label="One more sip">+</button>
          <button type="button" class="pen" [class.on]="score(p.user_id).penalties" (click)="bump(p.user_id, 'penalties', 1)"
                  (contextmenu)="$event.preventDefault(); bump(p.user_id, 'penalties', -1)" title="Penalty (+1 stroke). Long-press to remove">
            +P<ng-container *ngIf="score(p.user_id).penalties">{{ score(p.user_id).penalties }}</ng-container>
          </button>
        </div>
        <p class="hint">Tap +P for a penalty stroke; long-press it to take one off.</p>
      </div>
    </ng-container>

    <!-- table -->
    <ng-container *ngIf="mode !== 'setup' && s.players.length">
      <h3>Golf table</h3>
      <div class="teams" *ngIf="s.teams.length > 1">
        <span *ngFor="let t of s.teams; let i = index" class="t-chip" [style.--c]="t.colour">#{{ teamRank(t) }} {{ t.team }} <b>{{ fmt(t.avg_vs_par) }}</b></span>
      </div>
      <ol class="board">
        <li *ngFor="let p of shownBoard; let i = index" [class.me]="p.user_id === s.me">
          <span class="pos">{{ p.holes ? rank(p) : '–' }}</span>
          <span class="b-name">{{ p.name }}</span>
          <span class="b-holes">{{ p.holes }}/{{ s.pubs.length }}</span>
          <b>{{ p.holes ? fmt(p.vs_par) : '' }}</b>
        </li>
      </ol>
      <button type="button" class="more" *ngIf="s.players.length > 8" (click)="all = !all">{{ all ? 'Show top 8' : 'Show everyone' }}</button>
    </ng-container>
    <p class="err" *ngIf="error">{{ error }}</p>
  </section>
  `,
  styles: [`
    .golf { background: #ecfdf5; color: #111827; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #22c55e; padding: 1rem;
      margin: 0 0 1.5rem; font-family: "Nunito", sans-serif; }
    h2 { margin: 0 0 .5rem; font-size: 1.4rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; }
    h3 { margin: 1rem 0 .5rem; font-size: 1.1rem; font-weight: 900; text-transform: uppercase; }
    .hint { margin: .2rem 0 .6rem; color: #4b5563; font-weight: 700; font-size: .95rem; }
    .flag { display: inline-grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #22c55e; border: 3px solid #111827;
      --icon-size: 1.3rem; flex: none; }
    .par-row { display: grid; grid-template-columns: auto 1fr auto; grid-template-areas: "h n n" "h d s"; gap: .3rem .6rem; align-items: center;
      background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .5rem .6rem; margin-bottom: .45rem; }
    .hole { grid-area: h; width: 30px; height: 30px; border-radius: 50%; background: #fbbf24; border: 2px solid #111827; display: grid; place-items: center; font-weight: 900; }
    .pname { grid-area: n; } .par-row select { grid-area: d; min-height: 40px; border: 2px solid #111827; border-radius: 10px; font-weight: 800; padding: 0 .4rem; }
    .mini-step { grid-area: s; display: flex; align-items: center; gap: .3rem; font-weight: 900; }
    .mini-step button, .par-edit button { width: 44px; height: 44px; flex: none; border: 2px solid #111827; border-radius: 10px; background: #fff; font-weight: 900; font-size: 1.2rem; cursor: pointer; }
    .hole-head { display: flex; align-items: center; gap: .7rem; }
    .hole-head small { display: block; font-weight: 800; color: #047857; text-transform: uppercase; letter-spacing: .05em; font-size: .78rem; }
    .hole-head strong { font-size: 1.4rem; font-weight: 900; }
    .par-edit { margin-left: auto; display: flex; gap: .3rem; }
    .me-score { margin-top: .8rem; display: flex; flex-direction: column; gap: .5rem; }
    .score-line { display: flex; align-items: center; gap: .6rem; }
    .lbl { flex: 1; font-weight: 900; font-size: 1.15rem; }
    .st { width: 56px; height: 56px; border-radius: 50%; border: 3px solid #111827; font-size: 1.8rem; font-weight: 900; cursor: pointer;
      box-shadow: 2px 2px 0 #111827; touch-action: manipulation; color: #111827; }
    .st.minus { background: #fecaca; } .st.plus { background: #bbf7d0; }
    .st:active { transform: translate(2px, 2px); box-shadow: none; }
    .num { min-width: 2.2ch; text-align: center; font-size: 1.8rem; font-weight: 900; }
    .you { margin: .2rem 0 0; font-weight: 800; }
    .ref-list { margin-top: .8rem; display: flex; flex-direction: column; gap: .45rem; }
    .r-row { display: flex; align-items: center; gap: .45rem; background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .35rem .5rem; }
    .r-row .st { width: 48px; height: 48px; font-size: 1.5rem; }
    .r-row .num { font-size: 1.5rem; }
    .dot { width: 12px; height: 12px; border-radius: 50%; border: 2px solid #111827; flex: none; }
    .r-name { flex: 1; min-width: 0; font-weight: 900; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .r-name small { display: block; color: #047857; font-weight: 800; }
    .pen { min-width: 48px; height: 48px; border: 2px dashed #111827; border-radius: 12px; background: #fff; font-weight: 900; cursor: pointer; color: #111827; }
    .pen.on { background: #fef3c7; border-style: solid; }
    .teams { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: .5rem; }
    .t-chip { border: 2px solid #111827; border-left: 8px solid var(--c); border-radius: 999px; padding: .15rem .6rem; background: #fff; font-weight: 800; }
    .board { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .3rem; }
    .board li { display: flex; align-items: center; gap: .5rem; background: #fff; border: 2px solid #111827; border-radius: 10px; padding: .35rem .6rem; font-weight: 800; }
    .board li.me { background: #fef3c7; }
    .pos { width: 1.8rem; font-weight: 900; } .b-name { flex: 1; } .b-holes { color: #6b7280; font-size: .85rem; }
    .board b { min-width: 2.5rem; text-align: right; font-size: 1.1rem; }
    .more { margin-top: .5rem; border: 0; background: none; color: #047857; font-weight: 900; text-decoration: underline; cursor: pointer; }
    .err { color: #b91c1c; font-weight: 800; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class PubGolfComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) eventId!: string;
  @Input() mode: 'ref' | 'player' | 'setup' = 'player';
  /** The ref's current pub (players follow the crawl's current pub). */
  @Input() pubId: string | null = null;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  s: GState | null = null;
  error = '';
  all = false;
  private timer: any;
  private pending = 0;

  get drinkNames() { return Object.keys(this.s?.drinks || {}); }

  ngOnInit() { this.load(); this.timer = setInterval(() => { if (!this.pending) this.load(); }, this.mode === 'setup' ? 60000 : 8000); }
  ngOnChanges() { if (this.s) this.cdr.detectChanges(); }
  ngOnDestroy() { clearInterval(this.timer); }

  load() {
    if (!this.eventId) return;
    this.http.post<any>('/api/golf/state', { event_id: this.eventId }).subscribe({
      next: (r) => { if (!this.pending) { this.s = r.received; this.cdr.detectChanges(); } },
      error: () => {},
    });
  }

  get hole(): GPub | null {
    if (!this.s?.pubs.length) return null;
    const id = this.pubId || this.s.current_pub_id;
    return this.s.pubs.find(p => p.id === id) || this.s.pubs[0];
  }
  get holeNumber() { return this.s && this.hole ? this.s.pubs.indexOf(this.hole) + 1 : 0; }
  get mine() { return this.s?.players.find(p => p.user_id === this.s!.me); }
  get isPlaying() { return !!this.mine; }
  /** The ref's entry list keeps a fixed order (team, then name). It used to be the ranked board, which re-sorted on
   *  every tap, so a second tap on the same spot landed on a different player. */
  get refRows() {
    return [...(this.s?.players || [])].sort((a, b) =>
      String(a.team || '').localeCompare(String(b.team || '')) || String(a.name).localeCompare(String(b.name)));
  }
  get shownBoard() { return this.all ? this.s!.players : this.s!.players.slice(0, 8); }

  score(uid: string) { const h = this.hole; return (h && this.s?.scores[uid]?.[h.id]) || { strokes: 0, penalties: 0 }; }
  fmt(v: number) { return v === 0 ? 'E' : (v > 0 ? `+${v}` : `${v}`).replace('-', '−'); }
  teamRank(t: GTeam) { return this.s!.teams.filter(x => x.avg_vs_par < t.avg_vs_par).length + 1; }
  rank(p: GPlayer) { return this.s!.players.filter(x => x.holes && x.vs_par < p.vs_par).length + 1; }
  trackUser = (_: number, p: GPlayer) => p.user_id;

  bump(uid: string, field: 'strokes' | 'penalties', d: number) {
    const h = this.hole; if (!h || !this.s) return;
    const cur = { ...this.score(uid) };
    cur[field] = Math.max(0, cur[field] + d);
    (this.s.scores[uid] ||= {})[h.id] = cur;
    this.recalc();
    this.pending++;
    this.http.post('/api/golf/score', { event_id: this.eventId, pub_id: h.id, user_id: uid, ...cur }).subscribe({
      next: () => { this.pending--; this.error = ''; },
      error: (e) => { this.pending--; this.error = e?.error?.received || "Couldn't save that score."; this.load(); },
    });
    try { navigator.vibrate?.(10); } catch { /* not supported */ }
  }

  /** Update totals on the phone straight away (the server's numbers arrive on the next poll). */
  private recalc() {
    const s = this.s!; const par: Record<string, number> = {};
    s.pubs.forEach(p => par[p.id] = p.par);
    for (const p of s.players) {
      const mine = s.scores[p.user_id] || {};
      const holes = Object.keys(mine).filter(id => par[id] !== undefined && (mine[id].strokes || mine[id].penalties));
      p.holes = holes.length;
      p.strokes = holes.reduce((a, id) => a + mine[id].strokes + mine[id].penalties, 0);
      p.vs_par = p.strokes - holes.reduce((a, id) => a + par[id], 0);
    }
    s.players.sort((a, b) => (a.holes === 0 ? 1 : 0) - (b.holes === 0 ? 1 : 0) || a.vs_par - b.vs_par || b.holes - a.holes);
    this.cdr.detectChanges();
  }

  setPar(p: GPub, par: number) {
    par = Math.max(1, Math.min(15, par));
    p.par = par; this.recalc();
    this.http.post('/api/golf/set-par', { pub_id: p.id, par, drink: p.drink }).subscribe({ error: () => this.load() });
  }

  setDrink(p: GPub, drink: string) {
    p.drink = drink || null;
    const par = drink ? (this.s!.drinks[drink] ?? p.par) : p.par;
    this.setPar(p, par);
  }
}
