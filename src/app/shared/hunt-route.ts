import { ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { IconComponent } from './icon';

// Scavenger-hunt crawls: each team's own route. 'player': your next stop (or its clue), "We're here", the
// move-on countdown and the final venue cutoff. 'ref': where every team is, reveal a stuck team's next pub.
// 'setup': staggered start, clues, minutes per stop, finale cutoff and late penalty, clue per pub.
interface Stop { pub_id: string; seq: number; name: string | null; clue: string | null; arrived: boolean; arrived_at: string | null; final: boolean;
  has_hint: boolean; hint: string | null; wrong: number; gave_up: boolean }
interface Route { stops: Stop[]; next_seq: number | null; here_seq: number | null; move_on: { at: string; seconds: number } | null; done: boolean }

@Component({
  selector: 'app-hunt-route',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  template: `
  <ng-container *ngIf="d?.active">
    <!-- PLAYER -->
    <section class="hr" *ngIf="mode === 'player' && d.started">
      <div class="finale" *ngIf="d.final">
        <app-icon name="flag"></app-icon>
        <span>Finale at <b>{{ d.final.name }}</b><ng-container *ngIf="d.final.cutoff"> by <b>{{ d.final.cutoff }}</b>. Late teams lose {{ d.settings.late_penalty }} pts</ng-container></span>
      </div>
      <p class="hint" *ngIf="!d.route">Join a team to get your route.</p>
      <ng-container *ngIf="d.route as r">
        <div class="dots"><span *ngFor="let s of r.stops" [class.done]="s.arrived" [class.here]="s.seq === r.here_seq" [class.final]="s.final">{{ s.seq }}</span></div>
        <div class="here" *ngIf="hereStop as h"><small>You're at</small><strong>{{ h.name }}</strong>
          <button type="button" class="back" (click)="undoCheckin(h)" [disabled]="busy">Wrong pub? Go back</button>
          <span class="mo" *ngIf="r.move_on" [class.over]="moveLeft <= 0">{{ moveLeft > 0 ? 'Move on by ' + r.move_on.at + ' (' + mins(moveLeft) + ' left)' : 'Time to move on!' }}</span>
        </div>
        <div class="next" *ngIf="nextStop as n">
          <small>{{ n.final ? 'Final venue' : (r.here_seq ? 'Next stop' : 'First stop') }}</small>
          <ng-container *ngIf="n.name; else clue">
            <strong>{{ n.name }}</strong>
            <button type="button" class="go" (click)="checkin()" [disabled]="busy"><app-icon name="pin"></app-icon> We're here</button>
          </ng-container>
          <ng-template #clue>
            <p class="clue"><app-icon name="note"></app-icon> {{ n.clue }}</p>
            <form class="ans" (ngSubmit)="solve()">
              <input name="a" [(ngModel)]="answer" placeholder="Which pub is it?" autocomplete="off">
              <button type="submit" class="go small" [disabled]="!answer.trim() || busy">Solve</button>
            </form>
            <p class="hint-box" *ngIf="n.hint"><app-icon name="bulb"></app-icon> Hint: {{ n.hint }}</p>
            <div class="stuck" [class.nudge]="n.wrong >= 3">
              <small>{{ n.wrong >= 3 ? 'Stuck? No shame.' : 'Stuck?' }}</small>
              <button type="button" class="ghost" *ngIf="n.has_hint && !n.hint" (click)="help('hint')" [disabled]="busy">
                Get a hint{{ d.settings.hint_penalty ? ' (−' + d.settings.hint_penalty + ' pt' + (d.settings.hint_penalty === 1 ? '' : 's') + ')' : '' }}
              </button>
              <button type="button" class="ghost" (click)="help('give_up')" [disabled]="busy">
                Just tell us the pub{{ d.settings.giveup_penalty ? ' (−' + d.settings.giveup_penalty + ' pts)' : '' }}
              </button>
              <small class="or">or ask the ref to reveal it</small>
            </div>
          </ng-template>
        </div>
        <p class="done" *ngIf="r.done"><app-icon name="trophy"></app-icon> Route done! Stay at the final venue for the results.</p>
      </ng-container>
      <p class="msg" *ngIf="msg">{{ msg }}</p>
    </section>

    <!-- REF -->
    <section class="hr" *ngIf="mode === 'ref'">
      <h2><span class="badge"><app-icon name="map"></app-icon></span> Teams on the route</h2>
      <div class="finale" *ngIf="d.final"><app-icon name="flag"></app-icon><span>Finale: <b>{{ d.final.name }}</b><ng-container *ngIf="d.final.cutoff"> by <b>{{ d.final.cutoff }}</b></ng-container></span></div>
      <div class="team" *ngFor="let t of d.board" [style.--c]="t.colour">
        <div class="t-main">
          <strong>{{ t.team }}</strong>
          <small *ngIf="t.done">Finished{{ t.late ? ' (late)' : '' }}</small>
          <small *ngIf="!t.done">{{ t.here ? 'At ' + t.here + ' since ' + t.since : 'Not started' }} · next: {{ t.next }} ({{ t.next_seq }}/{{ t.total }})</small>
          <small class="over" *ngIf="t.move_on && t.move_on.seconds < 0">Overstaying by {{ mins(-t.move_on.seconds) }}</small>
        </div>
        <button type="button" class="ghost" *ngIf="t.needs_reveal && !t.done" (click)="reveal(t)">Reveal next pub</button>
      </div>
    </section>

    <!-- SETUP -->
    <section class="hr" *ngIf="mode === 'setup'">
      <h2><span class="badge"><app-icon name="map"></app-icon></span> Hunt routes</h2>
      <p class="hint">Teams go at their own pace. The last pub is everyone's final venue.</p>
      <div class="opts">
        <label>Start
          <select [(ngModel)]="d.settings.stagger" (ngModelChange)="save({ stagger: $event })">
            <option value="rotate">Staggered: each team starts at a different pub</option>
            <option value="reverse">Every other team does the route backwards</option>
            <option value="same">Everyone in the same order</option>
          </select></label>
        <label>Riddles
          <select [(ngModel)]="d.settings.reveal" (ngModelChange)="save({ reveal: $event })">
            <option value="clue">On: teams solve a riddle to find each pub</option>
            <option value="show">Off: teams see each pub's name</option>
          </select></label>
        <label>Minutes per pub <input type="number" min="10" max="180" [(ngModel)]="d.settings.stop_minutes" (change)="save({ stop_minutes: d.settings.stop_minutes })"></label>
        <label>Finale cutoff <input type="time" [(ngModel)]="d.settings.cutoff" (change)="save({ cutoff: d.settings.cutoff })"></label>
        <label>Late penalty (pts) <input type="number" min="0" max="50" [(ngModel)]="d.settings.late_penalty" (change)="save({ late_penalty: d.settings.late_penalty })"></label>
        <ng-container *ngIf="d.settings.reveal === 'clue'">
          <label>Hint costs (pts) <input type="number" min="0" max="20" [(ngModel)]="d.settings.hint_penalty" (change)="save({ hint_penalty: d.settings.hint_penalty })"></label>
          <label>Giving up costs (pts) <input type="number" min="0" max="50" [(ngModel)]="d.settings.giveup_penalty" (change)="save({ giveup_penalty: d.settings.giveup_penalty })"></label>
        </ng-container>
      </div>
      <div class="clues" *ngIf="d.settings.reveal === 'clue' && d.pubs">
        <h3>Riddles</h3>
        <p class="warn" *ngIf="noClue.length">{{ noClue.length === d.pubs.length ? 'No riddles written yet' : noClue.length + ' of ' + d.pubs.length + ' pubs have no riddle' }}: teams just see {{ noClue.length === 1 ? 'that pub' : 'those pubs' }} by name and tap "We're here". Write one below.</p>
        <p class="hint">A riddle for each pub. Teams type the pub's name to unlock it (with or without "The").
          Every team gets the riddle for its first stop when you press Start in Ref Mode. A pub with no clue is just shown. Stuck teams can take the hint or give up for a points cost, or you reveal it free from Ref Mode.</p>
        <p class="hint" *ngIf="!d.pubs.length">Add pubs above and they appear here.</p>
        <div class="clue-row" *ngFor="let p of d.pubs; let i = index">
          <span class="num">{{ i + 1 }}</span>
          <div class="cl">
            <strong>{{ p.name }}</strong>
            <label class="lbl">Riddle</label>
            <input [(ngModel)]="p.clue" (blur)="saveClue(p)" [class.empty]="!p.clue?.trim()" placeholder="e.g. Where a ship's front meets a royal head" maxlength="300">
            <input [(ngModel)]="p.clue_hint" (blur)="saveClue(p)" placeholder="Hint if they're stuck (optional), e.g. Opposite the station" maxlength="300">
            <input [(ngModel)]="p.clue_answers" (blur)="saveClue(p)" placeholder="Extra accepted answers, comma separated (optional)" maxlength="300">
          </div>
        </div>
      </div>
      <button type="button" class="ghost" (click)="rebuild()">Reshuffle team routes</button>
      <p class="msg" *ngIf="msg">{{ msg }}</p>
    </section>
  </ng-container>
  `,
  styles: [`
    :host { display: block; font-family: "Nunito", sans-serif; }
    .hr { background: #fff7ed; color: #111827; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #fb923c; padding: 1rem; margin: 0 0 1.2rem; }
    h2 { margin: 0 0 .6rem; font-size: 1.3rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; }
    h3 { margin: .9rem 0 .3rem; font-size: 1rem; font-weight: 900; text-transform: uppercase; }
    .badge { display: inline-grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: #fdba74; border: 3px solid #111827; --icon-size: 1.2rem; }
    .hint { margin: .2rem 0 .7rem; color: #4b5563; font-weight: 700; font-size: .95rem; }
    .finale { display: flex; gap: .5rem; align-items: center; background: #111827; color: #f0f8ff; border-radius: 12px; padding: .5rem .7rem; margin-bottom: .8rem; font-weight: 800; --icon-size: 1.2rem; }
    .finale b { color: #fbbf24; }
    .dots { display: flex; flex-wrap: wrap; gap: .35rem; margin-bottom: .7rem; }
    .dots span { width: 30px; height: 30px; border-radius: 50%; border: 2px solid #111827; display: grid; place-items: center; font-weight: 900; background: #fff; font-size: .9rem; }
    .dots span.done { background: #bbf7d0; } .dots span.here { background: #fbbf24; } .dots span.final { border-style: dashed; }
    .here, .next { background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .6rem .7rem; margin-bottom: .6rem; display: flex; flex-direction: column; gap: .3rem; }
    .here small, .next small { font-weight: 900; text-transform: uppercase; font-size: .75rem; letter-spacing: .05em; color: #c2410c; }
    .here strong, .next strong { font-size: 1.35rem; font-weight: 900; }
    .mo { font-weight: 800; color: #4b5563; } .mo.over, .over { color: #b91c1c; font-weight: 900; }
    .back { align-self: flex-start; min-height: 36px; padding: 0 .7rem; border: 2px solid #111827; border-radius: 10px; background: #fff; font-weight: 800; font-family: inherit; color: #111827; cursor: pointer; font-size: .85rem; }
    .back:active { transform: translate(1px, 1px); }
    .go { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; min-height: 54px; border: 3px solid #111827; border-radius: 12px; background: #fbbf24;
      font-weight: 900; font-size: 1.15rem; font-family: inherit; color: #111827; box-shadow: 3px 3px 0 #111827; cursor: pointer; }
    .go.small { min-height: 46px; font-size: 1rem; padding: 0 .9rem; }
    .clue { margin: 0; font-weight: 800; font-size: 1.1rem; display: flex; gap: .4rem; }
    .ans { display: flex; gap: .4rem; } .ans input { flex: 1; min-width: 0; }
    input, select { min-height: 44px; padding: .4rem .6rem; border: 2px solid #111827; border-radius: 10px; font-weight: 800; font-size: max(16px, 1rem); font-family: inherit; background: #fff; color: #111827; box-sizing: border-box; }
    .done { font-weight: 900; color: #15803d; display: flex; gap: .4rem; align-items: center; }
    .msg { margin: .5rem 0 0; font-weight: 800; color: #9a3412; }
    .team { display: flex; align-items: center; gap: .6rem; background: #fff; border: 2px solid #111827; border-left: 8px solid var(--c); border-radius: 12px; padding: .5rem .6rem; margin-bottom: .45rem; }
    .t-main { flex: 1; min-width: 0; } .t-main strong { display: block; } .t-main small { display: block; color: #4b5563; font-weight: 700; }
    .ghost { min-height: 42px; padding: 0 .8rem; border: 2px solid #111827; border-radius: 10px; background: #fff; font-weight: 900; font-family: inherit; color: #111827; cursor: pointer; }
    .opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; margin-bottom: .8rem; }
    .opts label { display: flex; flex-direction: column; gap: .2rem; font-weight: 900; font-size: .85rem; min-width: 0; }
    .opts input, .opts select, .cl input { width: 100%; min-width: 0; }
    input[type=time] { -webkit-appearance: none; appearance: none; display: block; }
    @media (max-width: 420px) { .opts { grid-template-columns: minmax(0, 1fr); } }
    .hint-box { margin: .2rem 0 0; padding: .45rem .6rem; background: #fef9c3; border: 2px solid #111827; border-radius: 10px; font-weight: 800; display: flex; gap: .4rem; }
    .stuck { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; margin-top: .2rem; }
    .stuck small { font-weight: 900; color: #4b5563; } .stuck .or { font-weight: 700; }
    .stuck.nudge { background: #ffedd5; border-radius: 10px; padding: .4rem; }
    .opts label:nth-child(-n+2) { grid-column: 1 / -1; }
    .clue-row { display: flex; gap: .6rem; margin-bottom: .6rem; }
    .warn { margin: .2rem 0 .5rem; padding: .45rem .6rem; background: #fef3c7; border: 2px solid #111827; border-radius: 10px; font-weight: 800; }
    .lbl { font-weight: 900; font-size: .75rem; text-transform: uppercase; letter-spacing: .05em; color: #c2410c; }
    input.empty { border-color: #f59e0b; background: #fffbeb; }
    .num { width: 28px; height: 28px; border-radius: 50%; background: #fb923c; border: 2px solid #111827; display: grid; place-items: center; font-weight: 900; flex: none; }
    .cl { flex: 1; display: flex; flex-direction: column; gap: .3rem; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class HuntRouteComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) eventId!: string;
  @Input() mode: 'player' | 'ref' | 'setup' = 'player';
  /** Setup page: changes whenever pubs are added, removed or reordered, so the clue list reloads. */
  @Input() pubsKey = '';
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  d: any = null;
  answer = '';
  busy = false;
  msg = '';
  private loadedAt = Date.now();
  private timer: any;
  private tick: any;

  get noClue(): any[] { return (this.d?.pubs || []).filter((p: any) => !(p.clue || '').trim()); }
  get hereStop(): Stop | null { const r: Route = this.d?.route; return r?.stops.find(s => s.seq === r.here_seq) || null; }
  get nextStop(): Stop | null { const r: Route = this.d?.route; return r?.stops.find(s => s.seq === r.next_seq) || null; }
  get moveLeft() { const mo = this.d?.route?.move_on; return mo ? mo.seconds - Math.floor((Date.now() - this.loadedAt) / 1000) : 0; }
  mins(s: number) { const m = Math.max(0, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`; }

  ngOnInit() {
    this.load();
    if (this.mode !== 'setup') {
      // Players poll faster so a teammate's solve reaches every phone in the team within ~5 s (was 10 s), and a phone
      // coming back out of a pocket refreshes at once instead of showing the old riddle.
      this.timer = setInterval(() => this.load(), this.mode === 'player' ? 5000 : 10000);
      this.tick = setInterval(() => this.cdr.detectChanges(), 30000);
      document.addEventListener('visibilitychange', this.onVisible);
    }
  }
  private onVisible = () => { if (document.visibilityState === 'visible') this.load(); };
  ngOnChanges(c: SimpleChanges) { if (c['pubsKey'] && !c['pubsKey'].firstChange) this.load(); }
  ngOnDestroy() { clearInterval(this.timer); clearInterval(this.tick); document.removeEventListener('visibilitychange', this.onVisible); }

  /** Tell the missions card something changed (check-in unlocks location tasks). */
  private changed() { try { window.dispatchEvent(new Event('crawlr:hunt-changed')); } catch { /* old browser */ } }

  load() {
    this.http.post<any>('/api/hunt/route', { event_id: this.eventId }).subscribe({
      next: (r) => { this.d = r.received; this.loadedAt = Date.now(); this.cdr.detectChanges(); }, error: () => {},
    });
  }

  checkin() {
    this.busy = true; this.msg = '';
    this.http.post<any>('/api/hunt/checkin', { event_id: this.eventId }).subscribe({
      next: (r) => {
        this.busy = false; const x = r.received;
        this.msg = x.late ? `Checked in, but after the cutoff: -${this.d.settings.late_penalty} pts.` :
          (x.tasks ? `Checked in at ${x.pub}. ${x.tasks} location task${x.tasks === 1 ? '' : 's'} unlocked!` : `Checked in at ${x.pub}.`);
        try { navigator.vibrate?.(30); } catch { /* not supported */ }
        this.load(); this.changed();
      },
      error: (e) => { this.busy = false; this.msg = e?.error?.received || "Couldn't check in."; this.cdr.detectChanges(); },
    });
  }

  undoCheckin(h: Stop) {
    if (!confirm(`Undo checking in at ${h.name}? You go back to heading there.`)) return;
    this.busy = true; this.msg = '';
    this.http.post<any>('/api/hunt/undo-checkin', { event_id: this.eventId }).subscribe({
      next: () => { this.busy = false; this.msg = 'Check-in undone.'; this.load(); this.changed(); },
      error: (e) => { this.busy = false; this.msg = e?.error?.received || "Couldn't undo."; this.cdr.detectChanges(); },
    });
  }

  solve() {
    this.busy = true;
    this.http.post<any>('/api/hunt/solve-clue', { event_id: this.eventId, answer: this.answer }).subscribe({
      next: (r) => { this.busy = false; this.msg = r.received.correct ? `Solved! Next stop: ${r.received.pub}` : 'Not that one. Try again.'; this.answer = ''; this.load(); this.changed(); },
      error: () => { this.busy = false; },
    });
  }

  help(what: 'hint' | 'give_up') {
    const pts = what === 'hint' ? this.d.settings.hint_penalty : this.d.settings.giveup_penalty;
    if (what === 'give_up' && !confirm(pts ? `Show your team the next pub? It costs ${pts} points.` : 'Show your team the next pub?')) return;
    this.busy = true; this.msg = '';
    this.http.post<any>('/api/hunt/clue-help', { event_id: this.eventId, what }).subscribe({
      next: (r) => { this.busy = false; if (what === 'give_up') this.msg = `Next stop: ${r.received.pub}`; this.load(); this.changed(); },
      error: (e) => { this.busy = false; this.msg = e?.error?.received || "Couldn't do that."; this.cdr.detectChanges(); },
    });
  }

  reveal(t: any) { this.http.post('/api/hunt/reveal', { event_id: this.eventId, team_id: t.team_id }).subscribe({ next: () => this.load() }); }

  save(v: any) {
    this.http.post<any>('/api/hunt/route-settings', { event_id: this.eventId, settings: v }).subscribe({
      next: () => { this.msg = 'Saved'; this.cdr.detectChanges(); setTimeout(() => { this.msg = ''; this.cdr.detectChanges(); }, 1500); this.load(); },
    });
  }
  saveClue(p: any) { this.http.post('/api/hunt/set-clue', { event_id: this.eventId, pub_id: p.id, clue: p.clue, answers: p.clue_answers, hint: p.clue_hint }).subscribe(); }
  rebuild() {
    if (!confirm("Reshuffle every team's route? Check-ins so far are cleared.")) return;
    this.http.post('/api/hunt/route-settings', { event_id: this.eventId, settings: {}, rebuild: true }).subscribe({ next: () => { this.msg = 'Routes reshuffled.'; this.load(); } });
  }
}
