// Asking people directly (usage insights plan): a one-tap rating card and a "Something not working?" link.
// Feedback is sent even when usage counts are switched off: writing to us is something people choose to do.
import { ChangeDetectorRef, Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { UsageService } from './usage';

const FACES = [
  { v: 3, face: '😀', label: 'Great' },
  { v: 2, face: '😐', label: 'Okay' },
  { v: 1, face: '😞', label: 'Hard work' },
];

const STYLES = `
  .fb-card { background: #f0f8ff; border: 3px solid #111827; border-radius: 16px; box-shadow: 6px 6px 0 #fbbf24; padding: 1rem;
    margin: 0 0 1.2rem; color: #111827; text-align: left; }
  .fb-card h3 { margin: 0 0 .7rem; font-size: 1.2rem; font-weight: 900; text-transform: uppercase; }
  .faces { display: flex; gap: .6rem; }
  .face { flex: 1; min-height: 72px; border: 3px solid #111827; border-radius: 14px; background: #fff; box-shadow: 3px 3px 0 #000;
    font: inherit; font-weight: 900; font-size: .9rem; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: .15rem; cursor: pointer; color: #111827; }
  .face span { font-size: 2rem; line-height: 1; }
  .face.on { background: #fbbf24; }
  textarea { width: 100%; box-sizing: border-box; min-height: 90px; margin-top: .8rem; border: 3px solid #111827; border-radius: 12px;
    padding: .6rem; font: inherit; font-size: max(16px, 1rem); font-weight: 700; resize: vertical; }
  .send { margin-top: .6rem; width: 100%; min-height: 52px; border: 3px solid #111827; border-radius: 12px; background: #fbbf24;
    font: inherit; font-weight: 900; font-size: 1.05rem; box-shadow: 3px 3px 0 #000; cursor: pointer; color: #111827; }
  .send:disabled { opacity: .55; }
  .thanks { margin: 0; font-weight: 900; font-size: 1.1rem; }
  .err { color: #b91c1c; font-weight: 800; margin: .5rem 0 0; }
  .hint { margin: .3rem 0 0; font-size: .85rem; font-weight: 700; color: #475569; }
`;

/** One-tap rating, once per crawl and kind. A 😐 or 😞 asks "What was hard?". */
@Component({
  selector: 'app-rate',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styles: [STYLES],
  template: `
    <section class="fb-card" *ngIf="!hidden" aria-live="polite">
      <ng-container *ngIf="!done; else thanksT">
        <h3>{{ question }}</h3>
        <div class="faces" role="group" [attr.aria-label]="question">
          <button type="button" class="face" *ngFor="let f of faces" [class.on]="rating === f.v" [attr.aria-pressed]="rating === f.v"
                  [attr.data-track]="'rate-' + f.v" (click)="pick(f.v)"><span aria-hidden="true">{{ f.face }}</span>{{ f.label }}</button>
        </div>
        <ng-container *ngIf="rating">
          <textarea [(ngModel)]="text" maxlength="500" [placeholder]="rating < 3 ? 'What was hard? (optional)' : 'Anything to tell us? (optional)'"
                    aria-label="Tell us more"></textarea>
          <p class="hint">Goes only to the person who runs CRAWLR. No names needed.</p>
          <button type="button" class="send" data-track="rate-send" (click)="send()" [disabled]="sending">{{ text.trim() ? 'Send' : 'Done' }}</button>
          <p class="err" *ngIf="error">{{ error }}</p>
        </ng-container>
      </ng-container>
      <ng-template #thanksT><p class="thanks">Cheers! That helps us make CRAWLR better.</p></ng-template>
    </section>`,
})
export class RateComponent implements OnInit {
  @Input() kind: 'recap' | 'setup' = 'recap';
  @Input() eventId: string | null = null;
  @Input() question = 'How was CRAWLR tonight?';
  private http = inject(HttpClient);
  private usage = inject(UsageService);
  private cdr = inject(ChangeDetectorRef);
  faces = FACES;
  rating = 0;
  text = '';
  sending = false;
  done = false;
  hidden = false;
  error = '';
  private sentRating = false;

  private get key() { return `crawlr-rated:${this.kind}:${this.eventId ?? ''}`; }

  ngOnInit() {
    try { this.hidden = localStorage.getItem(this.key) === '1'; } catch { /* */ }
    if (!this.hidden) this.usage.track('rating_shown', { kind: this.kind }, this.eventId);
  }

  pick(v: number) {
    this.rating = v;
    // Save the tap straight away so a rating counts even if they never press Done
    if (!this.sentRating) { this.sentRating = true; this.post(false); }
  }

  send() {
    if (this.text.trim()) this.post(true); else this.finish();
  }

  private post(withText: boolean) {
    this.sending = withText;
    this.error = '';
    const body = { kind: this.kind, event_id: this.eventId, rating: this.rating, text: withText ? this.text.trim() : '', screen: this.usage.currentRoute, sid: this.usage.sid, qa: this.usage.isQa || undefined };
    this.http.post('/api/feedback', body).subscribe({
      next: () => { if (withText) this.finish(); },
      error: () => { if (withText) { this.sending = false; this.error = 'Could not send that. Try again in a bit.'; this.cdr.markForCheck(); } },
    });
  }

  private finish() {
    this.done = true;
    this.sending = false;
    try { localStorage.setItem(this.key, '1'); } catch { /* */ }
    this.cdr.markForCheck();
  }
}

/** Small "Something not working?" link under every page; opens a text box. */
@Component({
  selector: 'app-report-link',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styles: [STYLES + `
    .link { background: none; border: 0; color: #bfdbfe; font: inherit; font-weight: 800; text-decoration: underline; cursor: pointer;
      padding: .8rem; min-height: 44px; }
    .wrap { position: fixed; inset: 0; background: rgba(15,23,42,.75); display: flex; align-items: flex-end; justify-content: center; z-index: 1000; padding: 1rem; }
    .wrap .fb-card { width: 100%; max-width: 520px; margin: 0; }
    .row { display: flex; gap: .6rem; }
    .row .send { flex: 1; }
    .send.light { background: #fff; }
  `],
  template: `
    <button type="button" class="link" data-track="report-open" (click)="openIt()">Something not working?</button>
    <div class="wrap" *ngIf="open" (click)="close()">
      <section class="fb-card" role="dialog" aria-modal="true" aria-labelledby="fb-h" (click)="$event.stopPropagation()">
        <ng-container *ngIf="!done; else thanksT">
          <h3 id="fb-h">What's not working?</h3>
          <textarea [(ngModel)]="text" maxlength="500" placeholder="What were you trying to do, and what happened?" aria-label="What's not working"></textarea>
          <p class="hint">Goes only to the person who runs CRAWLR, with the name of this screen.</p>
          <div class="row">
            <button type="button" class="send light" (click)="close()">Cancel</button>
            <button type="button" class="send" data-track="report-send" (click)="send()" [disabled]="sending || !text.trim()">Send</button>
          </div>
          <p class="err" *ngIf="error">{{ error }}</p>
        </ng-container>
        <ng-template #thanksT>
          <p class="thanks">Thanks, we'll look into it.</p>
          <button type="button" class="send" (click)="close()">Close</button>
        </ng-template>
      </section>
    </div>`,
})
export class ReportLinkComponent {
  private http = inject(HttpClient);
  private usage = inject(UsageService);
  private cdr = inject(ChangeDetectorRef);
  open = false;
  text = '';
  sending = false;
  done = false;
  error = '';

  openIt() { this.open = true; this.done = false; this.error = ''; this.usage.track('feedback_opened'); }
  close() { this.open = false; this.text = this.done ? '' : this.text; }

  send() {
    this.sending = true;
    this.error = '';
    this.http.post('/api/feedback', { kind: 'report', event_id: this.usage.currentCrawl, text: this.text.trim(), screen: this.usage.currentRoute, sid: this.usage.sid, qa: this.usage.isQa || undefined }).subscribe({
      next: () => { this.done = true; this.sending = false; this.text = ''; this.cdr.markForCheck(); },
      error: () => { this.sending = false; this.error = 'Could not send that. Try again in a bit.'; this.cdr.markForCheck(); },
    });
  }
}
