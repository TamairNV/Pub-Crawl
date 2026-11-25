import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { IconComponent } from '../shared/icon';

// One-page event plan for a crawl: what Students' Unions ask for before a social (route, timings, who's in
// charge, welfare contact, numbers, rules, safety measures). "Print / Save as PDF" uses the browser's print.
@Component({
  selector: 'app-plan-doc',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
  <div class="bar no-print">
    <button type="button" class="b light" (click)="back()"><app-icon name="arrowLeft"></app-icon> Back</button>
    <button type="button" class="b" (click)="print()"><app-icon name="share"></app-icon> Print / Save as PDF</button>
  </div>
  <article class="doc" *ngIf="d">
    <header>
      <p class="kicker">Event plan<ng-container *ngIf="d.event.society_name"> · {{ d.event.society_name }}</ng-container></p>
      <h1>{{ d.event.name }}</h1>
      <p class="meta">
        <span *ngIf="d.plan.date">{{ day(d.plan.date) }}</span>
        <span *ngIf="d.plan.start_time">Start {{ d.plan.start_time }}</span>
        <span *ngIf="d.plan.finish_time">Finish {{ d.plan.finish_time }}</span>
      </p>
    </header>

    <section class="cols">
      <div>
        <h2>Who's in charge</h2>
        <dl>
          <dt>Organiser</dt><dd>{{ d.event.organiser || '—' }}</dd>
          <dt>Refs</dt><dd>{{ d.refs.length ? d.refs.join(', ') : 'Organiser only' }}</dd>
          <dt>Welfare contact</dt><dd>{{ d.plan.welfare_name || '— add one on the setup page' }}<ng-container *ngIf="d.plan.welfare_phone"> · {{ d.plan.welfare_phone }}</ng-container></dd>
          <dt>Meeting point</dt><dd>{{ d.plan.meeting_point || '—' }}</dd>
        </dl>
      </div>
      <div>
        <h2>Numbers</h2>
        <dl>
          <dt>Players signed up</dt><dd>{{ d.players }}</dd>
          <dt>Teams</dt><dd>{{ d.teams.length ? teamsLine() : 'No teams' }}</dd>
          <dt>Pubs</dt><dd>{{ d.pubs.length }}</dd>
        </dl>
      </div>
    </section>

    <section>
      <h2>Route</h2>
      <ol class="route">
        <li *ngFor="let p of d.pubs">
          <strong>{{ p.name }}</strong>
          <span *ngFor="let r of p.rules" class="rule">Challenge: {{ r.name }}<ng-container *ngIf="r.description"> ({{ r.description }})</ng-container></span>
        </li>
      </ol>
    </section>

    <section *ngIf="d.general_rules.length">
      <h2>Crawl rules</h2>
      <ul><li *ngFor="let r of d.general_rules"><strong>{{ r.name }}</strong><ng-container *ngIf="r.description">: {{ r.description }}</ng-container></li></ul>
    </section>

    <section>
      <h2>Safety and welfare</h2>
      <ul class="checks">
        <li>Nobody has to drink alcohol. Soft drinks count for every challenge and score the same.</li>
        <li>Water or a soft drink is encouraged at every pub; refs can award points for it.</li>
        <li *ngIf="d.headcount !== false">Headcount at every pub in the app: refs see who hasn't checked in yet.</li>
        <li>Anyone leaving taps "I'm heading home", then "I got home safe"; refs see who is still on their way.</li>
        <li>Players can call the welfare contact from their screen at any time.</li>
        <li>Challenges are social (photos, singing, quizzes), not drinking speed or quantity.</li>
        <li>Refs and staff follow the venue's rules; anyone refused service or unwell stops playing and is looked after.</li>
        <li>In an emergency call 999. Non-emergency medical advice: 111.</li>
      </ul>
    </section>

    <section *ngIf="d.plan.notes">
      <h2>Notes</h2>
      <p>{{ d.plan.notes }}</p>
    </section>

    <footer>Made with CRAWLR · pub-crawler.uk · printed {{ today }}</footer>
  </article>
  <p class="err" *ngIf="error">{{ error }}</p>
  `,
  styles: [`
    :host { display: block; width: 100%; font-family: "Nunito", Arial, sans-serif; }
    .bar { display: flex; gap: .6rem; justify-content: space-between; max-width: 820px; margin: .6rem auto; padding: 0 12px; box-sizing: border-box; }
    .b { display: inline-flex; align-items: center; gap: .4rem; min-height: 50px; padding: .4rem 1rem; border: 3px solid #111827; border-radius: 12px;
      background: #fbbf24; color: #111827; font-weight: 900; font-size: 1.05rem; box-shadow: 3px 3px 0 #000; cursor: pointer; }
    .b.light { background: #fff; }
    .doc { max-width: 820px; margin: 0 auto 3rem; background: #fff; color: #111827; padding: 2rem 2.2rem; box-sizing: border-box; border-radius: 10px; }
    .kicker { margin: 0; text-transform: uppercase; letter-spacing: .12em; font-weight: 900; color: #b45309; font-size: .85rem; }
    h1 { margin: .2rem 0 .3rem; font-size: 2rem; font-weight: 900; }
    .meta { display: flex; gap: 1rem; flex-wrap: wrap; margin: 0; font-weight: 800; color: #374151; }
    h2 { font-size: 1.1rem; font-weight: 900; text-transform: uppercase; letter-spacing: .04em; border-bottom: 3px solid #111827; padding-bottom: .2rem; margin: 1.4rem 0 .6rem; }
    .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }
    dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: .3rem .8rem; }
    dt { font-weight: 900; } dd { margin: 0; font-weight: 700; }
    .route { margin: 0; padding-left: 1.4rem; } .route li { margin-bottom: .45rem; }
    .rule { display: block; font-weight: 700; color: #4b5563; font-size: .95rem; }
    ul { margin: 0; padding-left: 1.2rem; } li { margin-bottom: .3rem; font-weight: 700; }
    footer { margin-top: 2rem; color: #6b7280; font-size: .85rem; font-weight: 700; text-align: center; }
    .err { text-align: center; color: #fecaca; font-weight: 800; }
    @media (max-width: 640px) { .doc { padding: 1.2rem; border-radius: 0; } .cols { grid-template-columns: 1fr; gap: 0; } }
    @media print {
      .no-print { display: none !important; }
      .doc { max-width: none; margin: 0; padding: 0; border-radius: 0; }
      :host { color: #000; }
    }
  `]
})
export class PlanDocComponent implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private cdr = inject(ChangeDetectorRef);
  d: any = null;
  error = '';
  today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    this.http.post<any>('/api/welfare/plan-doc', { event_id: id }).subscribe({
      next: (r) => { this.d = r.received; this.cdr.detectChanges(); },
      error: (e) => { this.error = e?.error?.received || "Couldn't load the plan."; this.cdr.detectChanges(); },
    });
  }

  day(iso: string) { return new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  teamsLine() { return this.d.teams.map((t: any) => `${t.name} (${t.players})`).join(', '); }
  back() { this.location.back(); }
  print() { window.print(); }
}
