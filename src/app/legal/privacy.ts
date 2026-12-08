import { Component } from '@angular/core';
import { browserBlocksUsage, setUsageEnabled, usageEnabled } from '../shared/usage';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-privacy',
  standalone: true,
  imports: [RouterLink],
  styleUrls: ['./legal.css'],
  template: `
  <div class="legal"><a routerLink="/" class="back">← Home</a>
  <article class="doc">
    <h2>Privacy</h2>
    <p class="updated">Last updated 8 December 2026</p>
    <p>Isotopic Studios runs CRAWLR and is responsible for your data. We collect as little as we can.</p>
    <h3>What we keep</h3>
    <ul>
      <li><strong>Your name</strong> (or nickname) and, if you make an account, your password, stored only as a secure hash. Guests who join by QR code just give a name.</li>
      <li><strong>Your crawl</strong>: teams, scores, rules, award votes and tasks.</li>
      <li><strong>Photos and videos you upload</strong>, including when and where they were taken (from the photo's own data), so they can be shown on the crawl's map. Only people in that crawl can see them.</li>
      <li><strong>Payments</strong>: Stripe handles card details. We never see or store your card, only that a crawl was paid for.</li>
      <li><strong>How the app gets used</strong>: anonymous counts of which screens are opened, taps that didn't work, errors and how fast pages load, so we can see what people find hard and fix it. Never what you type, your location or your IP address. Kept for 90 days. You can switch this off below.</li>
      <li><strong>Feedback you send us</strong> with the faces or "Something not working?": your rating, what you wrote and which screen you were on.</li>
    </ul>
    <h3>Cookies</h3>
    <p>One cookie keeps you logged in. Your phone also keeps a copy of the app and the latest scores so it works without signal. No advertising or tracking cookies, and nothing from third parties.</p>
    <h3>How we improve the app</h3>
    <p>To count how the app is used (above), your browser keeps a random number for as long as the tab is open, so a few taps in a row count as one visit. It isn't a cookie, it isn't linked to other sites, and it is deleted when you close the tab. The counts stay on our own server.</p>
    @if (blocked) {
      <p class="usage-switch"><strong>Usage counts are off</strong>: your browser asks sites not to track you (Do Not Track or Global Privacy Control), so we don't.</p>
    } @else {
      <label class="usage-switch"><input type="checkbox" [checked]="on" (change)="toggle($any($event.target).checked)" data-track="usage-optout">
        Help improve CRAWLR with anonymous usage counts</label>
    }
    <h3>Why we use it</h3>
    <p>Only to run your crawl (our legitimate interest and our agreement with you), to take payments, and to keep the service secure (for example, limiting repeated wrong passwords).</p>
    <h3>Who sees it</h3>
    <p>People in your crawl see names, teams, scores and media. The organiser and refs can manage the crawl. We use Stripe for payments, Cloudflare to deliver the site securely, Apple Maps for the route map and pub search, and your phone's own notification service (Apple, Google or Mozilla) to send crawl alerts if you turn them on. We never sell your data.</p>
    <h3>How long we keep it</h3>
    <p>Photos and videos are deleted 90 days after the crawl's last activity, unless the organiser asks us to keep them. Crawls and accounts stay until you or your organiser delete them. Ask us and we'll delete your data.</p>
    <h3>Your rights</h3>
    <p>You can ask to see, correct, export or delete your data, or object to how we use it. You can also complain to the ICO (ico.org.uk).</p>
    <h3>Contact</h3>
    <p>For anything about your data, email <a href="mailto:tamairapps@gmail.com">tamairapps&#64;gmail.com</a>.</p>
  </article></div>`,
})
export class PrivacyComponent {
  blocked = browserBlocksUsage();
  on = usageEnabled();
  toggle(v: boolean) { setUsageEnabled(v); this.on = v; }
}
