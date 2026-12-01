import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

// Super-admin (OWNER): free-access codes for friends, with usage.
@Component({
  selector: 'app-admin-codes',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DatePipe],
  templateUrl: './admin-codes.html',
  styleUrls: ['../admin/dashboard.css', './admin-codes.css'],
})
export class AdminCodesComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  codes: any[] = [];
  label = ''; maxUses = 1; expiresDays: number | null = 90; custom = '';
  message = ''; justMade = '';

  ngOnInit() { this.load(); }

  load() {
    this.http.post<any>('/api/access-codes', {}).subscribe({
      next: (res) => { this.codes = res.received || []; this.cdr.detectChanges(); },
      error: (err) => { this.message = err?.status === 403 ? 'Owner only.' : 'Could not load codes.'; this.cdr.detectChanges(); },
    });
  }

  create() {
    this.message = '';
    this.http.post<any>('/api/create-access-code', {
      label: this.label, max_uses: this.maxUses, expires_days: this.expiresDays, code: this.custom,
    }).subscribe({
      next: (res) => { this.justMade = res.received; this.label = ''; this.custom = ''; this.load(); },
      error: (err) => { this.message = err?.error?.received || 'Could not create the code.'; this.cdr.detectChanges(); },
    });
  }

  toggle(c: any) {
    this.http.post('/api/set-access-code-active', { id: c.id, active: !c.active }).subscribe(() => this.load());
  }

  copy(code: string) { navigator.clipboard?.writeText(code); this.message = `Copied ${code}`; }

  // ---- society outreach: one code per society, each with a ready-to-send invite ----
  bulk = ''; bulkUses = 1; bulkDays: number | null = 60; bulkBusy = false;

  link(code: string) { return `${location.origin}/try/${code}`; }

  /** The short message for a social sec / president (Instagram DM, email or WhatsApp). */
  invite(c: { code: string; label?: string }) {
    const who = (c.label || '').trim();
    return [
      `Hi${who ? ' ' + who : ''}! I built CRAWLR, an app that runs society pub crawls, pub golf and scavenger hunts from everyone's phone: ` +
      `teams, a challenge at every pub, a ref scoring live and a leaderboard. Members just scan a QR code, no app download.`,
      ``,
      `Here's a free Society crawl for your next social (unlimited people, photos, your society's name on the winners poster):`,
      this.link(c.code),
      ``,
      `Code ${c.code} is already applied when you open the link. Takes 2 minutes to set up. Would love to hear how it goes!`,
    ].join('\n');
  }

  copyInvite(c: any) {
    navigator.clipboard?.writeText(this.invite(c));
    this.message = `Invite for ${c.label || c.code} copied`;
  }

  copyLink(c: any) {
    navigator.clipboard?.writeText(this.link(c.code));
    this.message = `Link for ${c.label || c.code} copied`;
  }

  /** One line per society -> one code each, labelled with that line. */
  async makeBulk() {
    const names = this.bulk.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 100);
    if (!names.length || this.bulkBusy) return;
    this.bulkBusy = true; this.message = '';
    let made = 0; const failed: string[] = [];
    for (const label of names) {
      try {
        await new Promise<void>((ok, bad) => this.http.post<any>('/api/create-access-code', {
          label, max_uses: this.bulkUses, expires_days: this.bulkDays,
        }).subscribe({ next: () => ok(), error: bad }));
        made++;
      } catch { failed.push(label); }
    }
    this.bulkBusy = false;
    this.bulk = failed.join('\n');
    this.message = `Made ${made} code${made === 1 ? '' : 's'}` + (failed.length ? `; ${failed.length} failed (left in the box)` : '') + '. Use "Copy invite" on each one below.';
    this.load();
  }
}
