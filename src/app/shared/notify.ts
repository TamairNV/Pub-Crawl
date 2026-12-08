import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { IconComponent } from './icon';

// "Get notified" card: turns on web push for this phone (new missions, your tasks, next pub).
// iPhone: web push only works once CRAWLR is added to the home screen and opened from there (Apple's rule),
// so in Safari we explain that instead of offering a button that can't work.
type State = 'checking' | 'unsupported' | 'ios-install' | 'off' | 'on' | 'denied' | 'unavailable';

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

@Component({
  selector: 'app-notify',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
  <section class="nt" *ngIf="state !== 'checking' && state !== 'on' && state !== 'unavailable' && !dismissed">
    <span class="bell"><app-icon name="megaphone"></app-icon></span>
    <div class="txt">
      <strong>Get notified</strong>
      <ng-container [ngSwitch]="state">
        <small *ngSwitchCase="'off'">New missions, your tasks and the next pub, even with the app closed.</small>
        <small *ngSwitchCase="'ios-install'">On iPhone: tap <b>Share</b>, then <b>Add to Home Screen</b>, and open CRAWLR from there. Then turn notifications on.</small>
        <small *ngSwitchCase="'denied'">Notifications are blocked for this site. Allow them in your browser settings to get them.</small>
        <small *ngSwitchCase="'unsupported'">This browser can't do notifications. Keep CRAWLR open and you'll still see pop-ups.</small>
      </ng-container>
    </div>
    <button type="button" class="go" *ngIf="state === 'off'" (click)="turnOn()" [disabled]="busy">{{ busy ? '…' : 'Turn on' }}</button>
    <button type="button" class="x" (click)="dismiss()" aria-label="Hide"><app-icon name="cross"></app-icon></button>
  </section>
  <p class="on-note" *ngIf="justOn">Notifications are on for this phone.</p>
  `,
  styles: [`
    :host { display: block; font-family: "Nunito", sans-serif; }
    .nt { display: flex; align-items: center; gap: .6rem; background: #fef9c3; color: #111827; border: 3px solid #111827; border-radius: 14px;
      box-shadow: 3px 3px 0 #111827; padding: .6rem .7rem; margin: 0 0 1rem; }
    .bell { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: #fde047; border: 2px solid #111827; flex: none; --icon-size: 1.2rem; }
    .txt { flex: 1; min-width: 0; } .txt strong { display: block; font-size: 1.05rem; font-weight: 900; }
    .txt small { display: block; color: #4b5563; font-weight: 700; font-size: .88rem; line-height: 1.3; }
    .go { min-height: 44px; padding: 0 .9rem; border: 3px solid #111827; border-radius: 12px; background: #fbbf24; font-weight: 900; color: #111827;
      box-shadow: 2px 2px 0 #111827; cursor: pointer; font-family: inherit; flex: none; }
    .x { width: 44px; height: 44px; margin: -5px -5px -5px 0; border: 0; background: none; color: #6b7280; cursor: pointer; --icon-size: 1rem; flex: none; }
    .on-note { margin: 0 0 1rem; font-weight: 800; color: #bbf7d0; text-align: center; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class NotifyComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  state: State = 'checking';
  busy = false;
  justOn = false;
  dismissed = false;

  async ngOnInit() {
    try { this.dismissed = localStorage.getItem('crawlr-notify-hidden') === '1'; } catch { /* private mode */ }
    this.state = await this.check();
    this.cdr.detectChanges();
  }

  private async check(): Promise<State> {
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const standalone = (window.matchMedia?.('(display-mode: standalone)').matches) || (navigator as any).standalone === true;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      return ios && !standalone ? 'ios-install' : 'unsupported';
    }
    try {
      const r = await fetch('/api/push/key'); if (!r.ok) return 'unavailable';
    } catch { return 'unavailable'; }
    if (Notification.permission === 'denied') return 'denied';
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') {
      this.http.post('/api/push/subscribe', { subscription: sub.toJSON() }).subscribe({ error: () => {} });  // keep it linked to this user
      return 'on';
    }
    return 'off';
  }

  async turnOn() {
    this.busy = true; this.cdr.detectChanges();
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { this.state = perm === 'denied' ? 'denied' : 'off'; return; }
      const key: any = await firstValueFrom(this.http.get('/api/push/key'));
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key.received.key) });
      await firstValueFrom(this.http.post('/api/push/subscribe', { subscription: sub.toJSON() }));
      await firstValueFrom(this.http.post('/api/push/test', {}));
      this.state = 'on'; this.justOn = true;
      setTimeout(() => { this.justOn = false; this.cdr.detectChanges(); }, 5000);
    } catch {
      this.state = 'off';
    } finally {
      this.busy = false; this.cdr.detectChanges();
    }
  }

  dismiss() {
    this.dismissed = true;
    try { localStorage.setItem('crawlr-notify-hidden', '1'); } catch { /* private mode */ }
  }
}
