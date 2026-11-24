import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IconComponent } from '../shared/icon';
import { BRAND_FOOTER_H, drawBrandFooter, loadBrandQr } from '../shared/brand';

// Big-screen team reveal for announcing teams in person, plus a shareable PNG of the line-up.
@Component({
  selector: 'app-team-reveal',
  standalone: true,
  imports: [IconComponent, CommonModule, RouterLink],
  templateUrl: './reveal.html',
  styleUrls: ['./reveal.css'],
})
export class TeamRevealComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);

  eventId = '';
  crawlName = '';
  teams: { id: string; name: string; colour: string; members: string[] }[] = [];
  societyName = '';
  shown = 0;          // teams revealed so far
  phase: 'idle' | 'count' | 'show' | 'done' = 'idle';
  count = 3;
  loaded = false;
  sharing = false;
  note = '';
  private timer: any = null;

  /** The team on the stage right now (the last one revealed). */
  get current() { return this.shown ? this.teams[this.shown - 1] : null; }
  /** Teams revealed before the one on stage. */
  get earlier() { return this.teams.slice(0, this.phase === 'show' ? this.shown - 1 : this.shown); }

  private qr: HTMLImageElement | null = null;

  ngOnInit() {
    loadBrandQr().then(img => this.qr = img);
    this.eventId = this.route.snapshot.paramMap.get('id') || '';
    this.http.post('/api/get-event-details', { event_id: this.eventId }).subscribe({
      next: (res: any) => {
        const users = res.received?.users || [];
        this.crawlName = res.received?.event?.name || '';
        this.societyName = res.received?.event?.society_name || '';
        this.teams = (res.received?.teams || []).map((t: any) => ({
          id: t.id, name: t.name, colour: t.colour || '#fbbf24',
          members: users.filter((u: any) => u.teamID === t.id).map((u: any) => u.name),
        }));
        this.loaded = true;
        this.cdr.detectChanges();
      },
      error: () => { this.loaded = true; this.cdr.detectChanges(); },
    });
  }

  ngOnDestroy() { clearInterval(this.timer); }

  /** Tap: idle -> 3,2,1 countdown -> show the team; show -> next team's countdown, or the line-up after the last. */
  advance() {
    if (this.phase === 'count' || !this.teams.length) return;
    if (this.phase === 'show' && this.shown >= this.teams.length) { this.phase = 'done'; return; }
    this.phase = 'count'; this.count = 3;
    this.buzz(20);
    this.timer = setInterval(() => {
      this.count--;
      if (this.count <= 0) {
        clearInterval(this.timer);
        this.shown++; this.phase = 'show'; this.buzz([40, 60, 80]);
      } else { this.buzz(20); }
      this.cdr.detectChanges();
    }, 650);
  }

  revealAll() { clearInterval(this.timer); this.shown = this.teams.length; this.phase = 'done'; }
  restart() { this.shown = 0; this.phase = 'idle'; window.scrollTo({ top: 0 }); }

  private buzz(p: number | number[]) { try { navigator.vibrate?.(p); } catch { /* not supported */ } }

  private draw(): HTMLCanvasElement {
    const W = 1080, pad = 60, colW = (W - pad * 3) / 2;
    const rows = Math.ceil(this.teams.length / 2);
    const maxMembers = Math.max(1, ...this.teams.map(t => t.members.length));
    const blockH = 120 + maxMembers * 52;
    const H = Math.max(1350, 330 + rows * (blockH + 40) + 60 + BRAND_FOOTER_H);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1f2937'; g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    g.font = '900 120px Nunito, Arial Black, sans-serif';
    g.lineWidth = 10; g.strokeStyle = '#111827'; g.fillStyle = '#f0f8ff';
    g.strokeText('TEAMS', W / 2, 170); g.fillText('TEAMS', W / 2, 170);
    g.font = '800 48px Nunito, Arial, sans-serif'; g.fillStyle = '#fbbf24';
    g.fillText(this.crawlName.slice(0, 40), W / 2, 250);
    if (this.societyName) { g.font = '900 30px Nunito, Arial, sans-serif'; g.fillStyle = '#bfdbfe';
      g.fillText(this.societyName.toUpperCase().slice(0, 44), W / 2, 60); }
    this.teams.forEach((t, i) => {
      const x = pad + (i % 2) * (colW + pad), y = 310 + Math.floor(i / 2) * (blockH + 40);
      g.fillStyle = '#fbbf24'; this.round(g, x + 12, y + 12, colW, blockH, 28); g.fill();
      g.fillStyle = '#f0f8ff'; this.round(g, x, y, colW, blockH, 28); g.fill();
      g.lineWidth = 6; g.strokeStyle = '#111827'; g.stroke();
      g.fillStyle = t.colour; this.round(g, x, y, colW, 100, 28); g.fill(); g.stroke();
      g.fillStyle = '#ffffff'; g.font = '900 52px Nunito, Arial Black, sans-serif'; g.lineWidth = 8;
      g.strokeText(t.name.slice(0, 18), x + colW / 2, y + 68); g.fillText(t.name.slice(0, 18), x + colW / 2, y + 68);
      g.fillStyle = '#111827'; g.font = '800 40px Nunito, Arial, sans-serif';
      t.members.forEach((m, j) => g.fillText(m.slice(0, 22), x + colW / 2, y + 160 + j * 52));
    });
    drawBrandFooter(g, W, H, this.qr);
    return c;
  }

  private round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  async share() {
    this.sharing = true; this.note = '';
    try {
      const blob: Blob = await new Promise((res, rej) => this.draw().toBlob(b => b ? res(b) : rej(), 'image/png'));
      const file = new File([blob], 'teams.png', { type: 'image/png' });
      const nav: any = navigator;
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: `${this.crawlName}: teams` });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'teams.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        this.note = 'Saved teams.png';
      }
    } catch { /* share sheet closed */ }
    this.sharing = false; this.cdr.detectChanges();
  }
}
