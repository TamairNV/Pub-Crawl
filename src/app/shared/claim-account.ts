import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../auth';
import { IconComponent } from './icon';

// Shown to guests (joined by QR with just a name). One small form turns them into a real account:
// same player, same team and points, and now they can log in on another phone or be made a ref.
@Component({
  selector: 'app-claim-account',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    @if (isGuest()) {
      <section class="claim" [class.open]="open()">
        @if (!open()) {
          <button type="button" class="claim-head" (click)="start()">
            <app-icon name="key"></app-icon>
            <span><strong>Playing as a guest</strong><small>Make it an account to keep your points, log in on any phone, or be a ref.</small></span>
            <app-icon name="arrowRight"></app-icon>
          </button>
        } @else {
          <form (ngSubmit)="save()">
            <h3><app-icon name="key"></app-icon> Make your account</h3>
            <p class="hint">You stay in this crawl with your team and points.</p>
            <input name="u" [(ngModel)]="name" placeholder="Username" autocomplete="username" autocapitalize="none" maxlength="60">
            <div class="pw">
              <input name="p" [type]="showPw ? 'text' : 'password'" [(ngModel)]="pw" placeholder="Password" autocomplete="new-password">
              <button type="button" class="eye" (click)="showPw = !showPw" [attr.aria-label]="showPw ? 'Hide password' : 'Show password'">
                <app-icon [name]="showPw ? 'eyeOff' : 'eye'"></app-icon>
              </button>
            </div>
            <ul class="rules">
              <li [class.ok]="pw.length >= 8"><app-icon [name]="pw.length >= 8 ? 'check' : 'cross'"></app-icon> At least 8 characters</li>
              <li [class.ok]="hasNumber()"><app-icon [name]="hasNumber() ? 'check' : 'cross'"></app-icon> At least one number</li>
            </ul>
            @if (error()) { <p class="err">{{ error() }}</p> }
            <div class="row">
              <button type="button" class="btn-x" (click)="open.set(false)">Not now</button>
              <button type="submit" class="btn-go" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Create account' }}</button>
            </div>
          </form>
        }
      </section>
    }
    @if (done()) {
      <p class="done"><app-icon name="check"></app-icon> Account made. Log in as <strong>{{ doneName() }}</strong> next time. Your organiser can now add you as a ref.</p>
    }
  `,
  styles: [`
    :host { display: block; font-family: "Nunito", sans-serif; }
    .claim { margin: 1rem 0; background: #fef3c7; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #111827; color: #111827; }
    .claim-head { width: 100%; display: flex; align-items: center; gap: .7rem; padding: .8rem 1rem; background: none; border: 0; text-align: left;
      color: #111827; cursor: pointer; --icon-size: 1.5rem; }
    .claim-head span { flex: 1; display: flex; flex-direction: column; gap: .1rem; }
    .claim-head strong { font-size: 1.15rem; font-weight: 900; }
    .claim-head small { font-weight: 700; color: #4b5563; font-size: .95rem; }
    form { padding: 1rem; display: flex; flex-direction: column; gap: .6rem; }
    h3 { margin: 0; font-size: 1.3rem; font-weight: 900; text-transform: uppercase; display: flex; gap: .4rem; align-items: center; }
    .hint { margin: 0; font-weight: 700; color: #4b5563; }
    input { width: 100%; box-sizing: border-box; padding: .8rem 1rem; font-size: max(16px, 1.1rem); font-weight: 800;
      border: 3px solid #111827; border-radius: 12px; background: #fff; color: #111827; }
    .pw { position: relative; } .pw input { padding-right: 3.4rem; }
    .eye { position: absolute; right: .3rem; top: 50%; transform: translateY(-50%); width: 44px; height: 44px; border: 0; background: none;
      color: #111827; --icon-size: 1.4rem; cursor: pointer; }
    .rules { list-style: none; margin: 0; padding: 0; } .rules li { font-weight: 800; color: #b91c1c; display: flex; gap: .35rem; align-items: center; }
    .rules li.ok { color: #15803d; }
    .err { margin: 0; color: #b91c1c; font-weight: 800; }
    .row { display: flex; gap: .6rem; }
    .row button { min-height: 52px; border: 3px solid #111827; border-radius: 12px; font-weight: 900; font-size: 1.05rem; box-shadow: 3px 3px 0 #111827; cursor: pointer; color: #111827; }
    .btn-x { flex: 0 0 35%; background: #fff; } .btn-go { flex: 1; background: #fbbf24; }
    .row button:disabled { opacity: .6; }
    .done { margin: 1rem 0; padding: .8rem 1rem; background: #bbf7d0; border: 3px solid #111827; border-radius: 14px; font-weight: 800; color: #111827; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class ClaimAccountComponent {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  open = signal(false);
  busy = signal(false);
  error = signal('');
  done = signal(false);
  doneName = signal('');
  name = '';
  pw = '';
  showPw = false;

  isGuest() { return String(this.auth.getSession()()?.role || '').toLowerCase() === 'guest'; }
  hasNumber() { return /\d/.test(this.pw); }

  start() { this.name = this.auth.getSession()()?.name || ''; this.open.set(true); }

  save() {
    this.error.set('');
    if (!this.name.trim()) { this.error.set('Pick a username.'); return; }
    if (this.pw.length < 8 || !this.hasNumber()) { this.error.set('Your password needs at least 8 characters and a number.'); return; }
    this.busy.set(true);
    this.http.post<any>('/api/claim-account', { name: this.name.trim(), passkey: this.pw }).subscribe({
      next: (res) => {
        this.busy.set(false);
        const r = res?.received || {};
        this.auth.setSession({ ...(this.auth.getSession()() || {}), id: r.id, name: r.name, role: 'player' } as any);
        this.doneName.set(r.name); this.done.set(true); this.open.set(false); this.pw = '';
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.status === 429 ? 'Too many tries. Wait a few minutes.' : (err?.error?.received || "Couldn't save. Try again."));
      },
    });
  }
}
