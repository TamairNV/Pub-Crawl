import { Component, Injectable, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { IconComponent } from './icon';

// Whenever the server refuses something because of the crawl's plan (HTTP 402), say so clearly and
// offer the way out, wherever on the site it happened. The server sends
// {received: "<message>", upgrade: {plan, need, limit}}.
export interface PlanPrompt { message: string; eventId: string | null; need: string; limit: string; plan: string }

@Injectable({ providedIn: 'root' })
export class PlanPromptService {
  readonly prompt = signal<PlanPrompt | null>(null);
  /** Bumped after a prompt so the unlock card can highlight the plan that fixes it. */
  readonly highlight = signal<string>('');
  show(p: PlanPrompt) { this.prompt.set(p); }
  close() { this.prompt.set(null); }
}

function eventIdFrom(body: any): string | null {
  if (!body) return null;
  if (body instanceof FormData) {
    if (body.get('event_id')) return String(body.get('event_id'));
    try { return JSON.parse(String(body.get('metadata') || '{}')).event_id || null; } catch { return null; }
  }
  if (Array.isArray(body)) return body[0]?.eventId || body[0]?.event_id || null;
  return body.event_id || body.eventId || null;
}

export const planInterceptor: HttpInterceptorFn = (req, next) => {
  const plans = inject(PlanPromptService);
  return next(req).pipe(
    catchError(err => {
      if (err?.status === 402 || err?.status === 423) {
        const up = err.error?.upgrade || {};
        plans.show({
          message: err.error?.received || 'That needs an unlocked crawl.',
          eventId: eventIdFrom(req.body),
          need: up.need || 'group', limit: up.limit || '', plan: up.plan || 'free',
        });
      }
      return throwError(() => err);
    })
  );
};

@Component({
  selector: 'app-plan-prompt',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
    @if (svc.prompt(); as p) {
      <div class="pp-backdrop" (click)="svc.close()">
        <div class="pp" role="alertdialog" aria-labelledby="pp-title" (click)="$event.stopPropagation()">
          <div class="pp-icon"><app-icon [name]="p.limit === 'locked' ? 'flag' : 'lock'"></app-icon></div>
          <h3 id="pp-title">{{ title(p) }}</h3>
          <p>{{ p.message }}</p>
          <div class="pp-actions">
            @if (p.limit === 'locked') {
              <button type="button" class="pp-btn go" (click)="newCrawl()">Start a new crawl <app-icon name="arrowRight"></app-icon></button>
            } @else if (p.eventId) {
              <button type="button" class="pp-btn go" (click)="unlock(p)">
                {{ p.plan === 'free' ? 'See plans' : 'Upgrade to Society' }} <app-icon name="arrowRight"></app-icon>
              </button>
            }
            <button type="button" class="pp-btn" (click)="svc.close()">Not now</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .pp-backdrop { position: fixed; inset: 0; z-index: 2000; background: rgba(17,24,39,.7); display: flex; align-items: center;
      justify-content: center; padding: 1rem; }
    .pp { width: 100%; max-width: 420px; background: #fef3c7; color: #111827; border: 4px solid #111827; border-radius: 20px;
      box-shadow: 8px 8px 0 #fbbf24; padding: 1.4rem 1.2rem 1.2rem; text-align: center; font-family: "Nunito", sans-serif;
      animation: pop .25s cubic-bezier(.2,1.3,.4,1); }
    .pp-icon { width: 64px; height: 64px; margin: -3rem auto .6rem; border: 4px solid #111827; border-radius: 50%; background: #fbbf24;
      display: grid; place-items: center; --icon-size: 2rem; box-shadow: 3px 3px 0 #111827; }
    h3 { margin: 0 0 .4rem; font-size: 1.5rem; font-weight: 900; text-transform: uppercase; }
    p { margin: 0 0 1.1rem; font-size: 1.15rem; font-weight: 700; line-height: 1.35; }
    .pp-actions { display: flex; flex-direction: column; gap: .6rem; }
    .pp-btn { min-height: 56px; border: 3px solid #111827; border-radius: 14px; background: #fff; font-weight: 900; font-size: 1.15rem;
      font-family: inherit; color: #111827; box-shadow: 3px 3px 0 #111827; cursor: pointer; display: inline-flex; align-items: center;
      justify-content: center; gap: .4rem; }
    .pp-btn.go { background: #fbbf24; font-size: 1.3rem; }
    .pp-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827; }
    @keyframes pop { from { transform: scale(.85); opacity: 0; } }
  `]
})
export class PlanPromptComponent {
  svc = inject(PlanPromptService);
  private router = inject(Router);

  title(p: PlanPrompt) {
    return ({ teams: 'Team limit reached', players: 'Player limit reached', refs: 'Ref limit reached',
              media: 'Photos are locked', locked: 'This crawl has finished' } as Record<string, string>)[p.limit] || 'Unlock this crawl';
  }

  newCrawl() { this.svc.close(); this.router.navigate(['/new-crawl']); }

  unlock(p: PlanPrompt) {
    this.svc.highlight.set(p.need);
    this.svc.close();
    const scroll = () => setTimeout(() => document.getElementById('unlock')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    if (this.router.url.startsWith('/event-details/' + p.eventId)) { scroll(); return; }
    this.router.navigate(['/event-details', p.eventId]).then(scroll);
  }
}
