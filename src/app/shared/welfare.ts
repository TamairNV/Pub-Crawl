import { ChangeDetectorRef, Component, EventEmitter, Input, Output, OnChanges, OnDestroy, OnInit, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon';
import { OfflineService } from '../offline/offline.service';

// Welfare kit. mode 'setup': plan details + welfare contact + link to the printable event plan.
// mode 'ref': headcount at this pub (tap to tick people in) and who has gone home / got home safe.
// mode 'player': who to call, "I'm here", "I'm heading home", "I got home safe".
interface WPlan { date: string; start_time: string; meeting_point: string; finish_time: string; welfare_name: string; welfare_phone: string; notes: string }
interface Person { user_id: string; name: string; team: string | null; colour: string | null; here: boolean; left: boolean; home_safe: boolean }

@Component({
  selector: 'app-welfare',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, IconComponent],
  template: `
  <!-- SETUP -->
  <section class="wf" *ngIf="mode === 'setup'">
    <h2><span class="badge"><app-icon name="hand"></app-icon></span> Plan &amp; welfare</h2>
    <p class="hint">Fill this in and you get a one-page event plan to send your Students' Union or keep on your phone.</p>
    <div class="grid">
      <label>Date<input type="date" [(ngModel)]="plan.date" (change)="savePlan()"></label>
      <label>Start<input type="time" [(ngModel)]="plan.start_time" (change)="savePlan()"></label>
      <label class="wide">Meeting point<input [(ngModel)]="plan.meeting_point" (blur)="savePlan()" placeholder="e.g. Outside the SU bar" maxlength="80"></label>
      <label>Finish<input type="time" [(ngModel)]="plan.finish_time" (change)="savePlan()"></label>
      <label>Welfare contact<input [(ngModel)]="plan.welfare_name" (blur)="savePlan()" placeholder="Name" maxlength="80"></label>
      <label>Their phone<input type="tel" [(ngModel)]="plan.welfare_phone" (blur)="savePlan()" placeholder="07..." maxlength="30"></label>
      <label class="wide">Notes<textarea rows="2" [(ngModel)]="plan.notes" (blur)="savePlan()" maxlength="300" placeholder="Taxis home from 11:30, first aider: Sam, water at every pub..."></textarea></label>
    </div>
    <label class="toggle">
      <input type="checkbox" [checked]="headcount" (change)="headcountToggle.emit()">
      <span><strong>Headcount at each pub</strong><small>Players get an "I'm here" button and refs see who hasn't turned up yet.</small></span>
    </label>
    <div class="row">
      <a class="btn-go" [routerLink]="['/plan', eventId]"><app-icon name="note"></app-icon> Event plan (print or PDF)</a>
      <span class="saved" *ngIf="saved">Saved</span>
    </div>
    <p class="hint small">Players see the welfare contact on their screen, with a button to call them.</p>
  </section>

  <!-- REF -->
  <section class="wf" *ngIf="mode === 'ref' && hc && (headcount || gone.length)">
    <div class="hc-head" *ngIf="headcount">
      <span class="badge"><app-icon name="users"></app-icon></span>
      <div><small>Headcount here</small><strong>{{ hc.here }} of {{ hc.still_out }} checked in</strong></div>
      <button type="button" class="btn-light" (click)="open = !open">{{ open ? 'Hide' : 'Check' }}</button>
    </div>
    <p class="warn" *ngIf="headcount && missing.length && !open">Not seen here yet: {{ missingNames }}</p>
    <div class="people" *ngIf="headcount && open">
      <p class="hint">Tap a name to tick them in. People can also tap "I'm here" themselves.</p>
      <button type="button" *ngFor="let p of active" class="person" [class.on]="p.here" (click)="toggle(p)">
        <span class="dot" [style.background]="p.colour || '#d1d5db'"></span>{{ p.name }}
        <app-icon *ngIf="p.here" name="check"></app-icon>
      </button>
    </div>
    <div class="gone" *ngIf="gone.length">
      <strong>Gone home ({{ gone.length }}):</strong>
      <span *ngFor="let p of gone" class="g" [class.safe]="p.home_safe">{{ p.name }}<ng-container *ngIf="p.home_safe"> · home safe</ng-container><ng-container *ngIf="!p.home_safe"> · on their way</ng-container></span>
    </div>
  </section>

  <!-- PLAYER -->
  <section class="wf player" *ngIf="mode === 'player'">
    <div class="row-btns">
      <ng-container *ngIf="!me?.left">
        <button type="button" class="btn-go" *ngIf="headcount" [class.done]="me?.here" (click)="imHere()" [disabled]="me?.here">
          <app-icon [name]="me?.here ? 'check' : 'pin'"></app-icon> {{ me?.here ? "You're checked in here" : "I'm here" }}
        </button>
        <button type="button" class="btn-light" (click)="headingHome()"><app-icon name="arrowRight"></app-icon> I'm heading home</button>
      </ng-container>
      <ng-container *ngIf="me?.left">
        <button type="button" class="btn-go" *ngIf="!me?.home_safe" (click)="setLeaving('home_safe')"><app-icon name="check"></app-icon> I got home safe</button>
        <p class="safe-msg" *ngIf="me?.home_safe">Glad you're home. Night!</p>
        <button type="button" class="btn-light" (click)="setLeaving('back')">I'm back out</button>
      </ng-container>
    </div>
    <a class="call" *ngIf="contact.welfare_phone" [href]="'tel:' + contact.welfare_phone">
      <app-icon name="hand"></app-icon> Need help? Call {{ contact.welfare_name || 'the welfare contact' }}: {{ contact.welfare_phone }}
    </a>
  </section>
  `,
  styles: [`
    .wf { background: #eff6ff; color: #111827; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #3b82f6; padding: 1rem;
      margin: 0 0 1.5rem; font-family: "Nunito", sans-serif; }
    h2 { margin: 0 0 .4rem; font-size: 1.4rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; }
    .badge { display: inline-grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #bfdbfe; border: 3px solid #111827; --icon-size: 1.3rem; flex: none; }
    .hint { margin: .2rem 0 .7rem; color: #4b5563; font-weight: 700; font-size: .95rem; } .hint.small { margin: .6rem 0 0; font-size: .85rem; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .7rem; }
    .grid label { display: flex; flex-direction: column; gap: .25rem; font-weight: 900; font-size: .9rem; min-width: 0; }
    @media (max-width: 460px) { .grid { grid-template-columns: minmax(0, 1fr); } }
    .grid .wide { grid-column: 1 / -1; }
    input, textarea { min-height: 46px; padding: .5rem .7rem; border: 2px solid #111827; border-radius: 10px; font-weight: 800; font-size: max(16px, 1rem);
      background: #fff; color: #111827; font-family: inherit; box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; display: block; margin: 0; }
    /* iPad/iPhone Safari gives date/time inputs a fixed intrinsic width and its own styling: let them shrink like text boxes */
    input[type=date], input[type=time] { -webkit-appearance: none; appearance: none; text-align: left; line-height: 1.3; }
    input::-webkit-date-and-time-value { text-align: left; }
    .row { display: flex; align-items: center; gap: .8rem; margin-top: .9rem; flex-wrap: wrap; }
    .btn-go, .btn-light { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; min-height: 52px; padding: .45rem 1rem;
      border: 3px solid #111827; border-radius: 12px; font-weight: 900; font-size: 1.05rem; color: #111827; text-decoration: none; cursor: pointer;
      box-shadow: 3px 3px 0 #111827; touch-action: manipulation; }
    .btn-go { background: #fbbf24; } .btn-light { background: #fff; }
    .btn-go.done { background: #bbf7d0; } .btn-go:disabled { cursor: default; }
    .toggle { display: flex; align-items: flex-start; gap: .7rem; margin-top: .9rem; padding: .7rem .8rem; background: #fff; border: 2px solid #111827;
      border-radius: 12px; cursor: pointer; }
    .toggle input { width: 28px; height: 28px; min-height: 0; flex: none; margin: 0; accent-color: #111827; display: inline-block; }
    .toggle strong { display: block; font-weight: 900; } .toggle small { display: block; color: #4b5563; font-weight: 700; }
    .saved { color: #15803d; font-weight: 900; }
    .hc-head { display: flex; align-items: center; gap: .7rem; }
    .hc-head small { display: block; font-weight: 800; color: #1d4ed8; text-transform: uppercase; letter-spacing: .05em; font-size: .78rem; }
    .hc-head strong { font-size: 1.3rem; font-weight: 900; }
    .hc-head .btn-light { margin-left: auto; min-height: 44px; }
    .warn { margin: .6rem 0 0; font-weight: 800; color: #92400e; background: #fef3c7; border: 2px solid #111827; border-radius: 10px; padding: .4rem .6rem; }
    .people { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .6rem; }
    .person { display: inline-flex; align-items: center; gap: .35rem; min-height: 44px; padding: .2rem .8rem; border: 2px solid #111827; border-radius: 999px;
      background: #fff; font-weight: 800; color: #111827; cursor: pointer; --icon-size: 1rem; }
    .person.on { background: #bbf7d0; }
    .dot { width: 10px; height: 10px; border-radius: 50%; border: 2px solid #111827; }
    .gone { margin-top: .7rem; display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; font-weight: 800; }
    .g { padding: .1rem .55rem; border: 2px dashed #111827; border-radius: 999px; background: #fff; font-size: .9rem; }
    .g.safe { border-style: solid; background: #dcfce7; }
    .player { box-shadow: 4px 4px 0 #3b82f6; }
    .row-btns { display: flex; flex-wrap: wrap; gap: .6rem; }
    .row-btns > * { flex: 1 1 12rem; }
    .safe-msg { margin: 0; font-weight: 900; color: #15803d; align-self: center; }
    .call { display: flex; align-items: center; gap: .5rem; margin-top: .8rem; padding: .7rem .8rem; background: #fff; border: 2px solid #111827;
      border-radius: 12px; color: #111827; font-weight: 900; text-decoration: none; --icon-size: 1.3rem; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class WelfareComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) eventId!: string;
  @Input() mode: 'setup' | 'ref' | 'player' = 'player';
  @Input() pubId: string | null = null;
  /** Feature switch 'headcount': off hides "I'm here" and the ref's headcount (heading home / home safe stay). */
  @Input() headcount = true;
  @Output() headcountToggle = new EventEmitter<void>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private offline = inject(OfflineService);
  plan: WPlan = { date: '', start_time: '', meeting_point: '', finish_time: '', welfare_name: '', welfare_phone: '', notes: '' };
  contact: Partial<WPlan> = {};
  hc: { pub_id: string; people: Person[]; here: number; still_out: number; me: Person | null } | null = null;
  me: Person | null = null;
  private myPub: string | null = null;  // the pub 'I'm here' means, even if it's sent later
  open = false;
  saved = false;
  private timer: any;

  get active() { return (this.hc?.people || []).filter(p => !p.left); }
  get gone() { return (this.hc?.people || []).filter(p => p.left); }
  get missing() { return this.active.filter(p => !p.here); }
  get missingNames() { const m = this.missing; return m.slice(0, 6).map(p => p.name).join(', ') + (m.length > 6 ? ` and ${m.length - 6} more` : ''); }

  ngOnInit() {
    this.loadPlan();
    if (this.mode !== 'setup') { this.loadHeadcount(); this.timer = setInterval(() => this.loadHeadcount(), 15000); }
  }
  ngOnChanges(c: SimpleChanges) { if (c['pubId'] && !c['pubId'].firstChange) this.loadHeadcount(); }
  ngOnDestroy() { clearInterval(this.timer); }

  loadPlan() {
    this.http.post<any>('/api/welfare/plan', { event_id: this.eventId }).subscribe({
      next: (r) => { const p = r?.received || {}; if (this.mode === 'setup') this.plan = { ...this.plan, ...p }; else this.contact = p; this.cdr.detectChanges(); },
      error: () => {},
    });
  }

  savePlan() {
    this.http.post<any>('/api/welfare/plan', { event_id: this.eventId, plan: this.plan }).subscribe({
      next: () => { this.saved = true; this.cdr.detectChanges(); setTimeout(() => { this.saved = false; this.cdr.detectChanges(); }, 1500); },
      error: () => {},
    });
  }

  loadHeadcount() {
    this.http.post<any>('/api/welfare/headcount', { event_id: this.eventId, pub_id: this.pubId }).subscribe({
      next: (r) => { const x = r?.received; if (this.mode === 'ref') this.hc = x;
        // a tap still waiting for signal beats the (cached) server answer
        if (!(this.mode === 'player' && this.offline.pending())) this.me = x?.me || null;
        this.myPub = x?.pub_id || null; this.cdr.detectChanges(); },
      error: () => {},
    });
  }

  toggle(p: Person) {
    p.here = !p.here;
    if (this.hc) this.hc.here += p.here ? 1 : -1;
    this.http.post('/api/welfare/check', { event_id: this.eventId, pub_id: this.hc?.pub_id, user_id: p.user_id, here: p.here })
      .subscribe({ error: () => this.loadHeadcount() });
  }

  // Player taps go through the offline queue: no signal on the walk home must not lose "heading home" / "home safe".
  // The button flips straight away; the queue sends it (once) when there's signal.
  imHere() {
    if (this.me) { this.me = { ...this.me, here: true }; this.cdr.detectChanges(); }
    this.offline.send('/api/welfare/check', { event_id: this.eventId, pub_id: this.myPub, here: true }, `here:${this.eventId}:${this.myPub}`)
      .then(() => { if (!this.offline.pending()) this.loadHeadcount(); });
    try { navigator.vibrate?.(20); } catch { /* not supported */ }
  }

  headingHome() {
    if (!confirm("Heading home? We'll let the ref know. Tap \"I got home safe\" when you're in.")) return;
    this.setLeaving('heading_home');
  }

  setLeaving(state: 'heading_home' | 'home_safe' | 'back') {
    const me: any = this.me || {};
    this.me = { ...me, left: state !== 'back', home_safe: state === 'home_safe' };
    this.cdr.detectChanges();
    this.offline.send('/api/welfare/leaving', { event_id: this.eventId, state }).then(() => { if (!this.offline.pending()) this.loadHeadcount(); });
  }
}
