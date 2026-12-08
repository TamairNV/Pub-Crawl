import { ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, OnInit, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon';

// Lobby + start button (backend: flask-backend/app/lobby.py).
// 'player': until the crawl starts, a checklist (you're in, your team, account, notifications) and then a countdown.
// 'ref': who's here, who has no team, who can't get notifications, and the big Start button (undo if pressed by mistake).
interface LobbyState {
  ended?: boolean; ended_at?: string | null;
  started: boolean; starts_in_ms: number; started_at: string | null; game_type: string;
  me: { name: string; guest: boolean; team: string | null; colour: string | null; push: boolean } | null;
  manage?: { players: number; guests: number; no_team: string[]; no_push: number; pubs: number; riddles?: boolean; no_clue?: string[]; can_undo: boolean;
    teams: { name: string; colour: string; players: number }[] };
}

@Component({
  selector: 'app-lobby',
  standalone: true,
  imports: [CommonModule, IconComponent, RouterLink],
  template: `
  <ng-container *ngIf="s">
    <!-- Countdown (both modes) -->
    <section class="lb count" *ngIf="left > 0">
      <small>{{ isHunt ? 'First riddles in' : 'Starting in' }}</small>
      <strong class="num">{{ left }}</strong>
      <span>Get your team together!</span>
    </section>
    <section class="lb go" *ngIf="showGo || confirming"><strong>GO!</strong><span>{{ isHunt ? 'Your first riddle is below.' : "The crawl's on." }}</span></section>

    <!-- PLAYER: the ref ended the night -->
    <section class="lb wrap" *ngIf="mode === 'player' && s.ended">
      <strong>That's a wrap!</strong>
      <span>Thanks for playing. Here's who won, the awards and the photos.</span>
      <a class="start" [routerLink]="['/recap', eventId]"><app-icon name="trophy"></app-icon> See the results</a>
    </section>

    <!-- PLAYER: waiting -->
    <section class="lb" *ngIf="mode === 'player' && !s.started && left <= 0">
      <h2><span class="badge"><app-icon name="hourglass"></app-icon></span> Waiting for the start</h2>
      <p class="lead">{{ isHunt ? 'When the leader presses Start, every team gets its first riddle at the same time.' : 'The leader will start the crawl soon.' }} Get these sorted while you wait:</p>
      <ul class="check">
        <li class="ok"><app-icon name="check"></app-icon><span>You're in as <b>{{ s.me?.name }}</b></span></li>
        <li [class.ok]="s.me?.team">
          <app-icon [name]="s.me?.team ? 'check' : 'users'"></app-icon>
          <span *ngIf="s.me?.team">Your team: <b><i class="dot" [style.background]="s.me?.colour"></i>{{ s.me?.team }}</b></span>
          <span *ngIf="!s.me?.team">No team yet. You'll be put in one when it starts.</span>
        </li>
        <li class="ok" *ngIf="!s.me?.guest"><app-icon name="check"></app-icon><span>Account sorted</span></li>
        <!-- still to do: the whole row is the button (was a 23px inline link, #47) -->
        <li class="act" *ngIf="s.me?.guest">
          <button type="button" class="row-btn" (click)="jump('app-claim-account')">
            <app-icon name="key"></app-icon>
            <span>Playing as a guest. <u>Make an account</u> to keep your scores and help ref.</span>
            <app-icon name="arrowRight" class="go"></app-icon>
          </button>
        </li>
        <li class="ok" *ngIf="s.me?.push"><app-icon name="check"></app-icon><span>Notifications on: you'll hear when it starts</span></li>
        <li class="act" *ngIf="!s.me?.push">
          <button type="button" class="row-btn" (click)="jump('app-notify')">
            <app-icon name="megaphone"></app-icon>
            <span>Turn on <u>notifications</u> so your phone buzzes when it starts.</span>
            <app-icon name="arrowRight" class="go"></app-icon>
          </button>
        </li>
      </ul>
    </section>

    <!-- REF: lobby + Start -->
    <section class="lb ref" *ngIf="mode === 'ref' && s.manage as m">
      <ng-container *ngIf="!s.started && left <= 0">
        <h2><span class="badge"><app-icon name="flag"></app-icon></span> Lobby</h2>
        <div class="stats">
          <div><strong>{{ m.players }}</strong><small>players in</small></div>
          <div><strong>{{ m.guests }}</strong><small>guests</small></div>
          <div [class.bad]="m.no_team.length"><strong>{{ m.no_team.length }}</strong><small>no team</small></div>
          <div [class.bad]="m.no_push > 0"><strong>{{ m.no_push }}</strong><small>no alerts</small></div>
        </div>
        <div class="teams" *ngIf="m.teams.length">
          <span class="tm" *ngFor="let t of m.teams" [class.empty]="!t.players"><i class="dot" [style.background]="t.colour"></i>{{ t.name }} <b>{{ t.players }}</b></span>
        </div>
        <ul class="warn">
          <li *ngIf="m.no_team.length">No team yet: {{ names(m.no_team) }}. They go into the smallest teams when you start.</li>
          <li *ngIf="emptyTeams.length">{{ names(emptyTeams) }} {{ emptyTeams.length === 1 ? 'has' : 'have' }} nobody yet.</li>
          <li *ngIf="m.no_push">{{ m.no_push }} {{ m.no_push === 1 ? "phone won't" : "phones won't" }} buzz. Tell people to tap "Turn on notifications" or just shout.</li>
          <li *ngIf="isHunt && m.riddles && m.no_clue?.length">{{ m.no_clue!.length === m.pubs ? 'No riddles written' : 'No riddle for ' + names(m.no_clue!) }}: teams will see {{ m.no_clue!.length === 1 ? 'that pub' : 'those pubs' }} by name. Write riddles in Crawl Setup.</li>
          <li *ngIf="isHunt && !m.teams.length" class="stop">A scavenger hunt needs teams. Add them in Crawl Setup.</li>
          <li *ngIf="!m.pubs" class="stop">Add at least one pub in Crawl Setup.</li>
          <li *ngIf="!m.players" class="stop">Nobody's in yet. Share the invite link or QR code from Crawl Setup first.</li>
          <li class="calm">People can still join after the start: they land in the smallest team{{ isHunt ? ' with its current riddle' : '' }}.</li>
        </ul>
        <button type="button" class="start" (click)="start()" [disabled]="busy || !m.pubs || !m.players || (isHunt && !m.teams.length)">
          <app-icon name="flag"></app-icon> {{ isHunt ? 'Start the hunt' : 'Start the crawl' }}
        </button>
        <p class="err" *ngIf="err">{{ err }}</p>
      </ng-container>
      <div class="started" *ngIf="s.started && !s.ended">
        <app-icon name="check"></app-icon>
        <span>Started at {{ s.started_at }}</span>
        <button type="button" class="ghost" *ngIf="m.can_undo" (click)="undo()" [disabled]="busy">Undo start</button>
        <button type="button" class="ghost end" *ngIf="!m.can_undo" (click)="end()" [disabled]="busy"><app-icon name="flag"></app-icon> End the crawl</button>
      </div>
      <div class="started ended" *ngIf="s.ended">
        <app-icon name="trophy"></app-icon>
        <span>Ended at {{ s.ended_at }}</span>
        <a class="ghost" [routerLink]="['/recap', eventId]" [queryParams]="{ from: 'ref' }">See the recap</a>
        <button type="button" class="ghost" (click)="reopen()" [disabled]="busy">Reopen</button>
      </div>
      <p class="err" *ngIf="err && s.started">{{ err }}</p>
    </section>
  </ng-container>
  `,
  styles: [`
    :host { display: block; font-family: "Nunito", sans-serif; }
    .lb { background: #ecfdf5; color: #111827; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #22c55e; padding: 1rem; margin: 0 0 1.2rem; }
    h2 { margin: 0 0 .4rem; font-size: 1.4rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; }
    .badge { display: inline-grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #bbf7d0; border: 3px solid #111827; --icon-size: 1.3rem; flex: none; }
    .lead { margin: 0 0 .7rem; font-weight: 800; color: #374151; }
    .check { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .45rem; }
    .check li { display: flex; gap: .6rem; align-items: center; background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .6rem .7rem;
      font-weight: 800; font-size: 1.05rem; --icon-size: 1.3rem; border-left-width: 8px; border-left-color: #f59e0b; }
    .check li.ok { border-left-color: #22c55e; }
    .dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 2px solid #111827; margin-right: .3rem; vertical-align: -1px; }
    .check li.act { padding: 0; }
    .row-btn { display: flex; gap: .6rem; align-items: center; width: 100%; min-height: 52px; padding: .6rem .7rem; border: 0; border-radius: 10px;
      background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; touch-action: manipulation; }
    .row-btn u { font-weight: 900; color: #1d4ed8; }
    .row-btn .go { margin-left: auto; flex: none; }
    .row-btn:active { background: #fef3c7; }
    .link { border: none; background: none; padding: 0; font: inherit; font-weight: 900; color: #1d4ed8; text-decoration: underline; cursor: pointer; }
    .count, .go { text-align: center; background: #111827; color: #f0f8ff; box-shadow: 4px 4px 0 #fbbf24; display: flex; flex-direction: column; align-items: center; gap: .2rem; }
    .count small { font-weight: 900; text-transform: uppercase; letter-spacing: .08em; color: #fbbf24; }
    .count .num { font-size: 5.5rem; line-height: 1; font-weight: 900; color: #fbbf24; animation: pop 1s ease-out infinite; }
    .count span, .go span { font-weight: 800; }
    .go strong { font-size: 4rem; font-weight: 900; color: #4ade80; line-height: 1; animation: pop .6s ease-out; }
    @keyframes pop { 0% { transform: scale(1.35); } 100% { transform: scale(1); } }
    .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .4rem; margin: .4rem 0 .6rem; }
    @media (max-width: 480px) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    .stats div { background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .4rem; text-align: center; }
    .stats strong { display: block; font-size: 1.7rem; font-weight: 900; line-height: 1.1; }
    .stats small { display: block; font-weight: 800; color: #4b5563; font-size: .78rem; line-height: 1.15; overflow-wrap: anywhere; }
    .stats .bad { background: #fef3c7; }
    .teams { display: flex; flex-wrap: wrap; gap: .35rem; margin-bottom: .5rem; }
    .tm { display: inline-flex; align-items: center; gap: .2rem; background: #fff; border: 2px solid #111827; border-radius: 999px; padding: .2rem .7rem; font-weight: 800; }
    .tm b { margin-left: .2rem; } .tm.empty { border-style: dashed; color: #6b7280; }
    .warn { margin: 0 0 .8rem; padding-left: 1.1rem; font-weight: 700; color: #374151; }
    .warn li { margin-bottom: .2rem; } .warn .stop { color: #b91c1c; font-weight: 900; } .warn .calm { color: #15803d; }
    .start { width: 100%; min-height: 64px; display: inline-flex; align-items: center; justify-content: center; gap: .5rem; border: 3px solid #111827;
      border-radius: 14px; background: #22c55e; color: #111827; font: inherit; font-weight: 900; font-size: 1.4rem; box-shadow: 4px 4px 0 #111827; cursor: pointer;
      --icon-size: 1.5rem; transition: transform .08s ease, box-shadow .08s ease; }
    .start:not(:disabled):active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827; }
    .start:disabled { opacity: .5; cursor: default; }
    .started { display: flex; align-items: center; gap: .5rem; font-weight: 900; --icon-size: 1.2rem; }
    .lb.ref:has(.started) { padding: .6rem .8rem; }
    .ghost { margin-left: auto; min-height: 40px; padding: 0 .8rem; border: 2px solid #111827; border-radius: 10px; background: #fff; font: inherit; font-weight: 900; cursor: pointer; }
    .ghost:not(:disabled):active { transform: translate(2px, 2px); }
    .err { margin: .5rem 0 0; color: #b91c1c; font-weight: 900; }
    .started { flex-wrap: wrap; }
    .ghost { display: inline-flex; align-items: center; gap: .35rem; min-height: 44px; color: #111827; text-decoration: none; --icon-size: 1.1rem; }
    .ghost + .ghost { margin-left: 0; }
    .ghost.end { background: #fbbf24; }
    .wrap { text-align: center; background: #111827; color: #f0f8ff; box-shadow: 4px 4px 0 #fbbf24; display: flex; flex-direction: column; align-items: center; gap: .5rem; }
    .wrap strong { font-size: 2.6rem; font-weight: 900; color: #fbbf24; line-height: 1.05; }
    .wrap span { font-weight: 800; }
    .wrap .start { background: #fbbf24; text-decoration: none; margin-top: .3rem; }
  `]
})
export class LobbyComponent implements OnInit, OnDestroy {
  @Input({ required: true }) eventId!: string;
  @Input() mode: 'player' | 'ref' = 'player';
  /** Fires once when the crawl goes live (after the countdown), so the page can load riddles and missions. */
  @Output() started = new EventEmitter<void>();
  /** Fires on every lobby load with whether the crawl has started (the page hides game sections before). */
  @Output() state = new EventEmitter<boolean>();
  /** Fires on every lobby load with whether the ref has ended the crawl (the page hides live-only sections after). */
  @Output() ended = new EventEmitter<boolean>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  s: LobbyState | null = null;
  busy = false;
  err = '';
  showGo = false;
  private startsAt = 0;          // local clock time the countdown ends (ms)
  /** Countdown hit zero; waiting for the server to say it's started before loading riddles. */
  confirming = false;
  private wasStarted: boolean | null = null;
  private poll: any; private tick: any;

  get isHunt() { return this.s?.game_type === 'hunt'; }
  get left() { return this.startsAt ? Math.max(0, Math.ceil((this.startsAt - Date.now()) / 1000)) : 0; }
  get emptyTeams() { return (this.s?.manage?.teams || []).filter(t => !t.players).map(t => t.name); }
  names(a: string[]) { return a.slice(0, 5).join(', ') + (a.length > 5 ? ` and ${a.length - 5} more` : ''); }

  ngOnInit() { this.load(); this.schedule(); }
  ngOnDestroy() { clearTimeout(this.poll); clearInterval(this.tick); }

  /** Poll fast in the lobby (everyone should set off together), slowly once it's going. */
  private schedule() {
    clearTimeout(this.poll);
    const ms = !this.s || !this.s.started ? 3000 : 30000;
    this.poll = setTimeout(() => { this.load(); this.schedule(); }, ms);
  }

  load() {
    this.http.post<any>('/api/lobby', { event_id: this.eventId }).subscribe({
      next: (r) => this.apply(r.received),
      error: () => {},
    });
  }

  private apply(st: LobbyState, fromUndo = false) {
    // A slow reply from the countdown must never put a started phone back in the lobby
    // (a reply sent during the countdown still has started_at; an undo clears it, so undo still reaches everyone)
    if (!fromUndo && this.wasStarted === true && !st.started && !st.starts_in_ms && st.started_at) st = { ...st, started: true };
    this.s = st;
    if (st.starts_in_ms > 0) {
      this.startsAt = Date.now() + st.starts_in_ms;
      this.runTick();
    } else if (!st.started && !this.confirming) {
      this.startsAt = 0;
    }
    if (st.started && this.wasStarted !== true) {
      if (this.wasStarted === false) this.goLive();
      this.wasStarted = true;
    } else if (this.wasStarted === null) {
      this.wasStarted = st.started;
    }
    if (st.started) this.confirming = false;
    this.state.emit(st.started);
    this.ended.emit(!!st.ended);
    this.cdr.detectChanges();
  }

  private runTick() {
    clearInterval(this.tick);
    this.tick = setInterval(() => {
      if (this.left <= 0) {
        clearInterval(this.tick); this.startsAt = 0;
        this.confirming = true;
        this.confirm();
      }
      this.cdr.detectChanges();
    }, 200);
  }

  /** Ask the server until it says the crawl has started (phone clocks drift), then go live. */
  private confirm(tries = 0) {
    if (!this.confirming) return;
    setTimeout(() => {
      this.http.post<any>('/api/lobby', { event_id: this.eventId }).subscribe({
        next: (r) => { this.apply(r.received); if (!r.received.started && tries < 20) this.confirm(tries + 1); else this.schedule(); },
        error: () => { if (tries < 20) this.confirm(tries + 1); },
      });
    }, tries ? 700 : 300);
  }

  private goLive() {
    this.wasStarted = true;
    this.showGo = true;
    try { navigator.vibrate?.([80, 60, 80]); } catch { /* not supported */ }
    this.started.emit();
    setTimeout(() => { this.showGo = false; this.cdr.detectChanges(); }, 3500);
  }

  start() {
    const m = this.s?.manage;
    if (!m) return;
    const extra = m.no_team.length ? `\n${m.no_team.length} without a team will be put in teams.` : '';
    if (!confirm(`${this.isHunt ? 'Start the hunt' : 'Start the crawl'} for ${m.players} players?${extra}\nEveryone gets a 10 second countdown.`)) return;
    this.busy = true; this.err = '';
    this.wasStarted = false;
    this.http.post<any>('/api/start-crawl', { event_id: this.eventId }).subscribe({
      next: (r) => { this.busy = false; this.apply(r.received); this.schedule(); },
      error: (e) => { this.busy = false; this.err = e?.error?.received || "Couldn't start. Try again."; this.cdr.detectChanges(); },
    });
  }

  undo() {
    if (!confirm('Go back to the lobby? Riddles hide again until you press Start.')) return;
    this.busy = true;
    this.http.post<any>('/api/unstart-crawl', { event_id: this.eventId }).subscribe({
      next: (r) => { this.busy = false; this.startsAt = 0; this.confirming = false; this.wasStarted = false; this.apply(r.received, true); this.schedule(); },
      error: (e) => { this.busy = false; this.err = e?.error?.received || "Couldn't undo."; this.cdr.detectChanges(); },
    });
  }

  end() {
    if (!confirm("End the crawl? Every phone switches to the results. You can still fix scores, and Reopen if it's a mistake.")) return;
    this.busy = true; this.err = '';
    this.http.post<any>('/api/end-crawl', { event_id: this.eventId }).subscribe({
      next: (r) => { this.busy = false; this.apply(r.received); },
      error: (e) => { this.busy = false; this.err = e?.error?.received || "Couldn't end it. Try again."; this.cdr.detectChanges(); },
    });
  }

  reopen() {
    this.busy = true; this.err = '';
    this.http.post<any>('/api/reopen-crawl', { event_id: this.eventId }).subscribe({
      next: (r) => { this.busy = false; this.apply(r.received); },
      error: (e) => { this.busy = false; this.err = e?.error?.received || "Couldn't reopen."; this.cdr.detectChanges(); },
    });
  }

  jump(selector: string) { document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}
