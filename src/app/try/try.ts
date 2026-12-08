import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../auth';
import { IconComponent } from '../shared/icon';
import { setPendingCode, clearPendingCode } from '../shared/pending-code';

// /try/:code — the link Tamair sends to a society's social sec or president with a free code.
// One screen: what CRAWLR is, what the code gives them, and one button into sign-up -> new crawl.
// The code is kept in this browser; the wizard uses it on the first crawl they create.
@Component({
  selector: 'app-try',
  standalone: true,
  imports: [CommonModule, RouterLink, IconComponent],
  template: `
  <div class="try">
    <section class="hero">
      @if (state === 'checking') {
        <p class="kicker">Checking your code…</p>
      } @else if (state === 'valid') {
        <p class="kicker"><app-icon name="party" tone="orange"></app-icon> You've got a free Society crawl</p>
      } @else {
        <p class="kicker bad">That code has been used or has run out</p>
      }
      <h2>Your society's next social, sorted</h2>
      <p class="lead">CRAWLR runs your pub crawl, pub golf or scavenger hunt from everyone's phone: teams, a challenge at every pub,
        a ref who scores it live and a leaderboard that keeps the whole night going.</p>

      @if (state === 'valid') {
        <div class="ticket">
          <span>Your code</span>
          <strong>{{ code }}</strong>
          <small>Applied for you when you create your crawl{{ expires ? ' · use it by ' + expires : '' }}</small>
        </div>
      } @else if (state === 'invalid') {
        <p class="sorry">No worries: you can still run a free crawl (up to 3 teams and 8 players), or message us for a new code.</p>
      }

      <div class="cta">
        @if (loggedIn) {
          <a routerLink="/new-crawl" class="big-btn">Set up your crawl <app-icon name="arrowRight"></app-icon></a>
        } @else {
          <a routerLink="/create-account" [queryParams]="{ next: '/new-crawl' }" class="big-btn">Claim it: make an account <app-icon name="arrowRight"></app-icon></a>
          <a routerLink="/login" [queryParams]="{ next: '/new-crawl' }" class="small-link">I've already got an account</a>
        }
      </div>
    </section>

    <section class="card">
      <h3>How it works</h3>
      <ol class="steps">
        <li><app-icon name="note" tone="orange"></app-icon><div><strong>Set it up in 2 minutes</strong>Name it, pick a rule pack, type your pubs. Teams are made for you.</div></li>
        <li><app-icon name="users" tone="orange"></app-icon><div><strong>Members scan a QR code</strong>They type their name and they're in. No app to download, no account needed.</div></li>
        <li><app-icon name="whistle" tone="orange"></app-icon><div><strong>You (or a committee member) ref it</strong>Big buttons, works with no signal, the leaderboard updates on every phone.</div></li>
        <li><app-icon name="trophy" tone="orange"></app-icon><div><strong>Crown the winners</strong>A recap, awards and a winners poster with your society's name for the group chat and Instagram.</div></li>
      </ol>
    </section>

    @if (state === 'valid') {
      <section class="card gets">
        <h3>Your free Society crawl includes</h3>
        <ul>
          <li><app-icon name="check"></app-icon> Unlimited teams, players and refs</li>
          <li><app-icon name="check"></app-icon> Rules crawl, pub golf or scavenger hunt</li>
          <li><app-icon name="check"></app-icon> Spin the wheel, secret missions and awards</li>
          <li><app-icon name="check"></app-icon> Shared photo gallery for the night</li>
          <li><app-icon name="check"></app-icon> Your society's name on the reveal, recap and poster</li>
        </ul>
        <p class="fine">No card needed. The crawl stays open for 20 days from when you start it.</p>
      </section>
    }

    <p class="responsible">18+ only. Soft drinks count for every challenge and nobody has to drink to play.
      Questions? <a href="mailto:tamairapps@gmail.com">tamairapps&#64;gmail.com</a></p>
    <p class="more"><a href="https://pub-crawler.uk" target="_blank" rel="noopener">See it in action on pub-crawler.uk</a></p>
  </div>
  `,
  styles: [`
    .try { width: 100%; max-width: 680px; margin: 1rem auto 2rem; padding: 0 16px; box-sizing: border-box; font-family: "Nunito", sans-serif; color: #111827; }
    .hero { text-align: center; padding: .5rem 0 1rem; }
    .kicker { display: inline-flex; align-items: center; gap: .4rem; margin: 0; padding: .35rem .9rem; background: #fbbf24; color: #111827;
      border: 3px solid #111827; border-radius: 999px; font-weight: 900; font-size: 1rem; --icon-size: 1.3rem; }
    .kicker.bad { background: #fecaca; }
    h2 { color: #f0f8ff; font-size: clamp(2rem, 8vw, 3rem); font-weight: 900; line-height: 1.05; text-transform: uppercase;
      -webkit-text-stroke: 1.5px #111827; text-shadow: 4px 4px 0 #fbbf24; margin: 1rem 0 .8rem; }
    .lead { color: #e5e7eb; font-size: 1.15rem; font-weight: 700; margin: 0; }
    .ticket { margin: 1.3rem auto 0; max-width: 360px; background: #f0f8ff; border: 4px dashed #111827; border-radius: 16px; padding: .8rem 1rem;
      display: flex; flex-direction: column; gap: .15rem; }
    .ticket span { font-weight: 900; text-transform: uppercase; letter-spacing: .08em; font-size: .85rem; color: #4b5563; }
    .ticket strong { font-size: 1.9rem; font-weight: 900; letter-spacing: .08em; word-break: break-all; }
    .ticket small { font-weight: 700; color: #4b5563; }
    .sorry { color: #fde68a; font-weight: 800; font-size: 1.05rem; margin: 1rem 0 0; }
    .cta { display: flex; flex-direction: column; align-items: center; gap: .9rem; margin-top: 1.4rem; }
    .big-btn { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 68px; padding: 0 1.6rem; background: #fbbf24;
      border: 4px solid #111827; border-radius: 18px; box-shadow: 6px 6px 0 #000; font-size: 1.35rem; font-weight: 900; color: #111827;
      text-decoration: none; text-align: center; touch-action: manipulation; }
    .big-btn:active { transform: translate(3px, 3px); box-shadow: 3px 3px 0 #000; }
    .small-link { color: #bfdbfe; font-weight: 800; font-size: 1.05rem; min-height: 44px; display: inline-flex; align-items: center; }
    .card { background: #f0f8ff; border: 3px solid #111827; border-radius: 16px; box-shadow: 6px 6px 0 #fbbf24; padding: 1.1rem 1.2rem; margin: 1.4rem 0; }
    .card h3 { margin: 0 0 .8rem; font-size: 1.35rem; font-weight: 900; text-transform: uppercase; border-bottom: 3px solid #111827; padding-bottom: .3rem; }
    .steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .8rem; }
    .steps li { display: flex; gap: .7rem; align-items: flex-start; font-weight: 700; --icon-size: 1.9rem; }
    .steps strong { display: block; font-weight: 900; font-size: 1.1rem; }
    .gets ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .35rem; }
    .gets li { display: flex; align-items: center; gap: .45rem; font-weight: 800; --icon-size: 1.1rem; }
    .fine { margin: .8rem 0 0; font-weight: 700; color: #4b5563; }
    .responsible, .more { color: #e5e7eb; text-align: center; font-weight: 700; }
    .responsible a, .more a { color: #bfdbfe; }
    .more a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 .5rem; }
  `],
})
export class TryComponent implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);
  private auth = inject(AuthService);

  code = '';
  state: 'checking' | 'valid' | 'invalid' = 'checking';
  expires = '';

  get loggedIn() { return !!this.auth.currentUser(); }

  ngOnInit() {
    this.code = (this.route.snapshot.paramMap.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
    this.http.post<any>('/api/check-access-code', { code: this.code }).subscribe({
      next: (res) => {
        const r = res?.received || {};
        this.state = r.valid ? 'valid' : 'invalid';
        if (r.valid) {
          setPendingCode(this.code);
          if (r.expires_at) this.expires = new Date(r.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
        } else {
          clearPendingCode();
        }
        this.cdr.detectChanges();
      },
      // Can't check (offline, throttled): keep the code anyway, the setup page will try it
      error: () => { setPendingCode(this.code); this.state = 'valid'; this.cdr.detectChanges(); },
    });
  }
}
