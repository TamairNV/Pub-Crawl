import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IconComponent, drawIcon } from '../shared/icon';
import { RateComponent } from '../shared/feedback';
import { UsageService } from '../shared/usage';
import { BRAND_FOOTER_H, drawBrandFooter, loadBrandQr } from '../shared/brand';

// End-of-crawl recap + a shareable winners poster (PNG drawn in the browser).
@Component({
  selector: 'app-recap',
  standalone: true,
  imports: [IconComponent, CommonModule, RouterLink, DatePipe, RateComponent],
  templateUrl: './recap.html',
  styleUrls: ['./recap.css'],
})
export class RecapComponent implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);
  eventId = '';
  r: any = null;
  error = '';
  sharing = false;
  note = '';

  /** Came from Ref Mode's finish flag: the back button returns there straight away. */
  fromRef = false;
  /** Pub golf has one score: champions and standings come from strokes vs par, not points (which stay 0). */
  get isGolf() { return !!this.r?.golf; }
  get standings(): { name: string; colour: string | null; score: string }[] {
    const r = this.r; if (!r) return [];
    if (this.isGolf) return (r.golf.teams || []).map((t: any) => ({ name: t.team, colour: t.colour, score: this.golfFmt(t.avg_vs_par) }));
    return (r.teams || []).map((t: any) => ({ name: t.name, colour: t.colour, score: String(t.points) }));
  }
  get champ(): { name: string; colour: string | null; line: string } | null {
    const r = this.r; if (!r) return null;
    if (this.isGolf) {
      const t = this.standings[0], p = r.golf.players[0];
      if (t) return { name: t.name, colour: t.colour, line: `${t.score} per player` };
      return p ? { name: p.name, colour: null, line: `${this.golfFmt(p.vs_par)} vs par` } : null;
    }
    const w = r.teams[0]; return w ? { name: w.name, colour: w.colour, line: `${w.points} points` } : null;
  }
  get mvp(): { name: string; score: string } | null {
    const r = this.r; if (!r) return null;
    const p = this.isGolf ? r.golf.players[0] : r.top_players[0];
    return p ? { name: p.name, score: this.isGolf ? this.golfFmt(p.vs_par) : String(p.points) } : null;
  }

  golfFmt(v: number) { return v === 0 ? 'E' : (v > 0 ? `+${v}` : `${v}`).replace('-', '−'); }

  private qr: HTMLImageElement | null = null;

  ngOnInit() {
    loadBrandQr().then(img => this.qr = img);
    this.fromRef = this.route.snapshot.queryParamMap.get('from') === 'ref';
    this.eventId = this.route.snapshot.paramMap.get('id') || '';
    this.http.post<any>('/api/recap', { event_id: this.eventId }).subscribe({
      next: (res) => { this.r = res.received; this.cdr.detectChanges(); },
      error: (err) => { this.error = err?.error?.received || "Couldn't load the recap."; this.cdr.detectChanges(); },
    });
  }


  private poster(): HTMLCanvasElement {
    const r = this.r, W = 1080, H = 1350;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const text = (t: string, x: number, y: number, font: string, fill: string, stroke = 0) => {
      g.font = font; g.fillStyle = fill;
      if (stroke) { g.lineWidth = stroke; g.strokeStyle = '#111827'; g.strokeText(t, x, y); }
      g.fillText(t, x, y);
    };
    g.fillStyle = '#1f2937'; g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    text('CHAMPIONS', W / 2, 150, '900 110px Nunito, Arial Black, sans-serif', '#fbbf24', 12);
    text((r.event.name || '').slice(0, 38), W / 2, 225, '800 46px Nunito, Arial, sans-serif', '#f0f8ff');
    if (r.event.society_name) text(String(r.event.society_name).toUpperCase().slice(0, 44), W / 2, 60, '900 30px Nunito, Arial, sans-serif', '#bfdbfe');
    const win = this.champ;
    if (win) {
      g.fillStyle = '#fbbf24'; this.round(g, 112, 292, 856, 300, 36); g.fill();
      g.fillStyle = win.colour || '#ef4444'; this.round(g, 100, 280, 856, 300, 36); g.fill();
      g.lineWidth = 8; g.strokeStyle = '#111827'; g.stroke();
      drawIcon(g, 'trophy', W / 2, 360, 84, '#ffffff', 2.6);
      text(win.name.slice(0, 20).toUpperCase(), W / 2, 485, '900 84px Nunito, Arial Black, sans-serif', '#ffffff', 10);
      text(win.line, W / 2, 550, '900 44px Nunito, Arial, sans-serif', '#111827');
    }
    let y = 680;
    this.standings.slice(1, 4).forEach((t: any, i: number) => {
      text(`${i + 2}. ${t.name.slice(0, 22)}  ·  ${t.score}`, W / 2, y, '800 48px Nunito, Arial, sans-serif', '#f0f8ff'); y += 70;
    });
    y += 20;
    const mvp = this.mvp;
    if (mvp) { drawIcon(g, 'star', W / 2 - 80, y - 15, 40, '#fbbf24', 2.6); text('MVP', W / 2 + 20, y, '900 44px Nunito, Arial, sans-serif', '#fbbf24'); y += 60;
      text(`${mvp.name.slice(0, 24)} (${mvp.score})`, W / 2, y, '800 50px Nunito, Arial, sans-serif', '#ffffff'); y += 80; }
    (r.awards || []).filter((a: any) => a.winner).slice(0, 3).forEach((a: any) => {
      text(`${a.name}: ${a.winner.name}`.slice(0, 40), W / 2, y, '800 40px Nunito, Arial, sans-serif', '#bfdbfe'); y += 58;
    });
    text(`${r.stats.players} players · ${r.stats.pubs} ${this.isGolf ? 'holes' : 'pubs'}${this.isGolf ? '' : ' · ' + r.stats.points + ' points'}`, W / 2, H - BRAND_FOOTER_H - 40, '800 36px Nunito, Arial, sans-serif', '#9ca3af');
    drawBrandFooter(g, W, H, this.qr);
    return c;
  }

  private round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rr: number) {
    g.beginPath(); g.moveTo(x + rr, y); g.arcTo(x + w, y, x + w, y + h, rr); g.arcTo(x + w, y + h, x, y + h, rr);
    g.arcTo(x, y + h, x, y, rr); g.arcTo(x, y, x + w, y, rr); g.closePath();
  }

  async share() {
    if (!this.r) return;
    this.sharing = true; this.note = '';
    try {
      const blob: Blob = await new Promise((res, rej) => this.poster().toBlob(b => b ? res(b) : rej(), 'image/png'));
      const file = new File([blob], 'winners.png', { type: 'image/png' });
      const nav: any = navigator;
      if (nav.canShare?.({ files: [file] })) await nav.share({ files: [file], title: `${this.r.event.name}: winners` });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'winners.png'; a.click();
             setTimeout(() => URL.revokeObjectURL(a.href), 5000); this.note = 'Saved winners.png'; }
    } catch { /* share sheet closed */ }
    this.sharing = false; this.cdr.detectChanges();
  }
}
