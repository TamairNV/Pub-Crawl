import { ChangeDetectionStrategy, Component, Input, computed, signal } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { inject } from '@angular/core';

// Our own chunky line icons (replace emojis). 24x24, thick round strokes in currentColor so they match the
// bold, high-contrast "drunk-proof" look and take the button's text colour. Usage: <app-icon name="beer" />
// Medals: name="medal" with [rank]="1|2|3" (gold, silver, bronze fill).
const P: Record<string, string> = {
  beer: '<path d="M5 8h10v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M15 10h2.5a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H15"/><path d="M5 8a3 3 0 0 1 3-4 3 3 0 0 1 4 0 3 3 0 0 1 3 4"/><path d="M8.5 12v5M11.5 12v5"/>',
  cheers: '<path d="M3 6l6-1 1.5 7a3 3 0 0 1-2.4 3.6 3 3 0 0 1-3.5-2.3z"/><path d="M21 6l-6-1-1.5 7a3 3 0 0 0 2.4 3.6 3 3 0 0 0 3.5-2.3z"/><path d="M7 15.6 8 21M17 15.6 16 21M6 21h4M14 21h4"/><path d="M12 2v2M9.5 2.8l.8 1.4M14.5 2.8l-.8 1.4"/>',
  wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 3v7M12 14v7M3 12h7M14 12h7M5.6 5.6l5 5M13.4 13.4l5 5M18.4 5.6l-5 5M10.6 13.4l-5 5"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/><path d="M12 14v3M8 21h8M9 21l1-4h4l1 4"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4a1.5 1.5 0 0 1 3 0v7M14 10.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.8-2.4L3 15.5a1.6 1.6 0 0 1 2.5-2L8 16"/>',
  // Dice and rules are filled orange (3/4-view die; clipboard with ticks). Override with --icon-orange[-light|-dark].
  dice: '<g stroke-width="1.8"><path d="M2.8 8.6 8.2 3.2h12.6l-5.4 5.4z" style="fill:var(--icon-orange-light,#fdba74)"/><path d="M15.4 8.6l5.4-5.4v12.6l-5.4 5.4z" style="fill:var(--icon-orange-dark,#ea580c)"/><rect x="2.8" y="8.6" width="12.6" height="12.6" rx="2.2" style="fill:var(--icon-orange,#fb923c)"/><circle cx="6.2" cy="12" r="1.35" style="fill:#111827;stroke:none"/><circle cx="9.1" cy="14.9" r="1.35" style="fill:#111827;stroke:none"/><circle cx="12" cy="17.8" r="1.35" style="fill:#111827;stroke:none"/><ellipse cx="11.8" cy="5.9" rx="1.6" ry=".8" style="fill:#111827;stroke:none"/><ellipse cx="17.3" cy="9.6" rx=".75" ry="1.2" style="fill:#111827;stroke:none"/><ellipse cx="18.9" cy="14.2" rx=".75" ry="1.2" style="fill:#111827;stroke:none"/></g>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  party: '<path d="M4 20l4-12 8 8z"/><path d="M8 8l8 8"/><path d="M14 4v2M19 9h2M17.5 5.5 16 7M20 13l-1.5.5M11 3l.5 1.5"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>',
  signal: '<path d="M4 20v-3M9 20v-7M14 20V9M19 20V4"/>',
  box: '<path d="M3 8l9-4 9 4v8l-9 4-9-4z"/><path d="M3 8l9 4 9-4M12 12v8"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  megaphone: '<path d="M3 10v4a1 1 0 0 0 1 1h3l8 5V4L7 9H4a1 1 0 0 0-1 1z"/><path d="M7 15l1.5 5h2.5l-1-4.5M19 9a4 4 0 0 1 0 6"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>',
  scroll: '<g stroke-width="1.9"><rect x="4" y="4.2" width="16" height="17.6" rx="2.4" style="fill:var(--icon-orange,#fb923c)"/><rect x="8.3" y="2.2" width="7.4" height="4.2" rx="1.4" style="fill:var(--icon-orange-light,#fdba74)"/><path d="M7.4 11.6l1.3 1.3 2.2-2.4M13.2 11.8h3.6M7.4 16.4l1.3 1.3 2.2-2.4M13.2 16.6h3.6" stroke="#111827" stroke-width="2.1"/></g>',
  star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>',
  sparkle: '<path d="M12 3c.8 4.2 2.8 6.2 7 7-4.2.8-6.2 2.8-7 7-.8-4.2-2.8-6.2-7-7 4.2-.8 6.2-2.8 7-7z"/><path d="M19 15c.3 1.6 1 2.3 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.2 2.2-.9 2.5-2.5z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/><path d="M12 7v3M10.5 8.5h3"/>',
  shush: '<circle cx="12" cy="12" r="9"/><path d="M8 10h.01M16 10h.01"/><path d="M9 15.5h6M12 12v7"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5M12 14.5v3"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8M6.6 6.6A16.6 16.6 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  arrowRight: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  whistle: '<path d="M3 12a5 5 0 1 0 10 0h8v-3H9.5"/><circle cx="8" cy="12" r="1.5" fill="currentColor"/><path d="M11 5l1 2M15 4v2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  shuffle: '<path d="M3 7h3.5c4.5 0 6.5 10 11 10H21M3 17h3.5c1.8 0 3-1.6 4.1-3.6M13.4 9.6C14.5 8 15.7 7 17.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

// Filled orange versions for tone="orange" (front page). Dice and rules are always orange.
const ORANGE: Record<string, string> = {
  users: '<g stroke-width="1.9"><circle cx="9" cy="8" r="3.5" style="fill:var(--icon-orange,#fb923c)"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0z" style="fill:var(--icon-orange,#fb923c)"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14a6.5 6.5 0 0 1 3.5 6" /></g>',
  flag: '<g stroke-width="1.9"><path d="M5 21V3.5"/><path d="M5 4h11.5l-2.3 4.2 2.3 4.3H5z" style="fill:var(--icon-orange,#fb923c)"/><path d="M3 21h5"/></g>',
  target: '<g stroke-width="1.9"><circle cx="12" cy="12" r="9.2" style="fill:var(--icon-orange-light,#fdba74)"/><circle cx="12" cy="12" r="5.6" style="fill:var(--icon-orange,#fb923c)"/><circle cx="12" cy="12" r="2.1" style="fill:#111827;stroke:none"/></g>',
  map: '<g stroke-width="1.9"><path d="M3 6.2 9 4l6 2.2 6-2.2v13.8L15 20l-6-2.2L3 20z" style="fill:var(--icon-orange-light,#fdba74)"/><path d="M9 4v13.8" /><path d="M15 6.2V20"/><path d="M15 6.2 21 4v13.8L15 20z" style="fill:var(--icon-orange,#fb923c)"/><circle cx="12" cy="10.5" r="1.6" style="fill:#111827;stroke:none"/></g>',
  hand: '<g stroke-width="1.9"><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11V4a1.5 1.5 0 0 1 3 0v7v-5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.8-2.4L3 15.5a1.6 1.6 0 0 1 2.5-2L8 16z" style="fill:var(--icon-orange,#fb923c)"/></g>',
  wheel: '<g stroke-width="1.9"><circle cx="12" cy="12" r="9.2" style="fill:var(--icon-orange,#fb923c)"/><path d="M12 12V2.8a9.2 9.2 0 0 1 9.2 9.2z" style="fill:var(--icon-orange-light,#fdba74)"/><path d="M12 12v9.2A9.2 9.2 0 0 1 2.8 12z" style="fill:var(--icon-orange-light,#fdba74)"/><circle cx="12" cy="12" r="9.2"/><path d="M12 2.8v18.4M2.8 12h18.4" stroke="#111827" stroke-width="1.6"/><circle cx="12" cy="12" r="2.3" style="fill:#fff"/></g>',
  signal: '<g stroke-width="1.8"><rect x="2.6" y="15.2" width="3.6" height="6" rx="1.2" style="fill:var(--icon-orange-light,#fdba74)"/><rect x="7.6" y="11.2" width="3.6" height="10" rx="1.2" style="fill:var(--icon-orange,#fb923c)"/><rect x="12.6" y="7.2" width="3.6" height="14" rx="1.2" style="fill:var(--icon-orange,#fb923c)"/><rect x="17.6" y="3" width="3.6" height="18.2" rx="1.2" style="fill:var(--icon-orange-dark,#ea580c)"/></g>',
  camera: '<g stroke-width="1.9"><path d="M4 7.6h3l1.9-2.8h6.2L17 7.6h3a1.4 1.4 0 0 1 1.4 1.4v9.6a1.4 1.4 0 0 1-1.4 1.4H4a1.4 1.4 0 0 1-1.4-1.4V9A1.4 1.4 0 0 1 4 7.6z" style="fill:var(--icon-orange,#fb923c)"/><circle cx="12" cy="13.6" r="4" style="fill:var(--icon-orange-light,#fdba74)"/><circle cx="12" cy="13.6" r="1.6" style="fill:#111827;stroke:none"/><circle cx="18.2" cy="10.4" r=".9" style="fill:#111827;stroke:none"/></g>',
  trophy: '<g stroke-width="1.9"><path d="M7 6H4v1.2a3.2 3.2 0 0 0 3.2 3.2M17 6h3v1.2a3.2 3.2 0 0 1-3.2 3.2"/><path d="M7 3.6h10V9a5 5 0 0 1-10 0z" style="fill:var(--icon-orange,#fb923c)"/><path d="M12 14v3" /><path d="M8.6 21l1-4h4.8l1 4z" style="fill:var(--icon-orange-dark,#ea580c)"/><path d="M7.4 21h9.2"/><path d="M10 6.4v2.4" stroke="#fff" stroke-width="1.6"/></g>',
  cheers: '<g stroke-width="1.9"><path d="M3 6.2l6-1 1.5 7a3 3 0 0 1-2.4 3.6 3 3 0 0 1-3.5-2.3z" style="fill:var(--icon-orange,#fb923c)"/><path d="M21 6.2l-6-1-1.5 7a3 3 0 0 0 2.4 3.6 3 3 0 0 0 3.5-2.3z" style="fill:var(--icon-orange,#fb923c)"/><path d="M3.4 8.2l5.9-1M20.6 8.2l-5.9-1" stroke="#fff" stroke-width="1.6"/><path d="M7 15.7 8 21M17 15.7 16 21M6 21h4M14 21h4"/><path d="M12 1.8v2M9.5 2.6l.8 1.4M14.5 2.6l-.8 1.4"/></g>',
};

@Component({
  selector: 'app-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="ico" [class.medal]="name === 'medal'" [innerHTML]="svg()" aria-hidden="true"></span>`,
  styles: [`
    :host { display: inline-flex; vertical-align: -0.15em; line-height: 0; }
    .ico { display: inline-flex; width: var(--icon-size, 1.15em); height: var(--icon-size, 1.15em); }
    .ico ::ng-deep svg { width: 100%; height: 100%; overflow: visible; }
  `]
})
export class IconComponent {
  private sanitizer = inject(DomSanitizer);
  private _name = signal('star');
  private _rank = signal(1);
  @Input({ required: true }) set name(v: string) { this._name.set(v); }
  get name() { return this._name(); }
  @Input() set rank(v: number | string) { this._rank.set(Number(v) || 1); }
  private _tone = signal('');
  /** 'orange' = filled orange version where we have one (front page). */
  @Input() set tone(v: string) { this._tone.set(v || ''); }

  svg = computed<SafeHtml>(() => {
    const name = this._name();
    let body = (this._tone() === 'orange' && ORANGE[name]) || P[name];
    if (name === 'medal') {
      const fill = ['#fbbf24', '#d1d5db', '#d97706'][Math.min(3, Math.max(1, this._rank())) - 1];
      body = `<path d="M8 2l2.5 6M16 2l-2.5 6" /><circle cx="12" cy="14.5" r="6.5" fill="${fill}"/>` +
        `<text x="12" y="17.6" text-anchor="middle" font-size="8.5" font-weight="900" font-family="Nunito,Arial,sans-serif" fill="#111827" stroke="none">${this._rank()}</text>`;
    }
    const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body || P['star']}</svg>`;
    // Only our own constant markup goes in here, never user input
    return this.sanitizer.bypassSecurityTrustHtml(svg);
  });
}

export const ICON_NAMES = Object.keys(P).concat('medal');

/** Draw one of our icons on a canvas (share images). Strokes paths and circles; circles with fill="currentColor" are filled. */
export function drawIcon(g: CanvasRenderingContext2D, name: string, cx: number, cy: number, size: number, colour: string, width = 2.4) {
  const body = P[name] || P['star'];
  const s = size / 24;
  g.save();
  g.translate(cx - size / 2, cy - size / 2);
  g.scale(s, s);
  g.strokeStyle = colour; g.fillStyle = colour; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const m of body.matchAll(/<path d="([^"]+)"/g)) g.stroke(new Path2D(m[1]));
  for (const m of body.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"( fill="currentColor")?/g)) {
    g.beginPath(); g.arc(+m[1], +m[2], +m[3], 0, Math.PI * 2);
    if (m[4]) g.fill(); else g.stroke();
  }
  for (const m of body.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)"/g)) {
    g.beginPath(); g.roundRect(+m[1], +m[2], +m[3], +m[4], +m[5]); g.stroke();
  }
  g.restore();
}
