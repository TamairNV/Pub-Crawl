import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { IconComponent } from './icon';
import { appleMapsLink, googleMapsLink, isApple, loadMapKit } from './mapkit';

// Route maker (mode 'setup') and the "next pub" card (mode 'next', for players and refs).
// Apple Maps (MapKit JS) does the map, pub search and real walking times when the key is set; without it the
// page still works: typed-in pubs, estimated walks from saved locations, and directions links.
interface Leg { minutes: number; metres: number; estimate: boolean }
interface RPub { id: string; name: string; n: number; lat: number | null; lng: number | null; address: string | null; walk: Leg | null; stay: number; stay_set: boolean; arrive: string | null }
interface RState { pubs: RPub[]; current_pub_id: string | null; total_walk_metres: number; total_walk_minutes: number; has_times: boolean; maps: boolean }
interface Place { name: string; lat: number; lng: number; address: string }

@Component({
  selector: 'app-route-maker',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  template: `
  <!-- ===== SETUP ===== -->
  <section class="rm flat" *ngIf="mode === 'setup'">
    <h3 class="rm-title"><span class="badge"><app-icon name="map"></app-icon></span> Route map</h3>

    <ng-container *ngIf="mk; else noMaps">
      <form class="search" (ngSubmit)="search()">
        <input name="q" [(ngModel)]="query" [placeholder]="fixing ? 'Find ' + fixing.name + ' on the map' : 'Search pubs: an area or a pub name'" autocomplete="off">
        <button type="submit" class="btn-go" [disabled]="busy">Search</button>
        <button type="button" class="btn-light" (click)="nearMe()" [disabled]="busy" title="Pubs near where you are now"><app-icon name="pin"></app-icon></button>
      </form>
      <p class="fixing" *ngIf="fixing">Pick the right place for <strong>{{ fixing.name }}</strong>. <button type="button" class="link" (click)="fixing = null">Cancel</button></p>
      <div class="results" *ngIf="results.length">
        <div class="res" *ngFor="let r of results">
          <div><strong>{{ r.name }}</strong><small>{{ r.address }}</small></div>
          <button type="button" class="btn-go small" (click)="pick(r)" [disabled]="busy || (!fixing && inRoute(r))">
            {{ fixing ? 'Use this' : (inRoute(r) ? 'Added' : 'Add') }}
          </button>
        </div>
      </div>
      <p class="note" *ngIf="searchNote">{{ searchNote }}</p>
    </ng-container>
    <ng-template #noMaps>
      <p class="hint">The map and pub search switch on once the Apple Maps key is added. Pubs you type in below still work.</p>
    </ng-template>

    <div class="map" #mapEl [hidden]="!mk"></div>

    <ol class="legs" *ngIf="s?.pubs?.length && placedCount >= 2">
      <ng-container *ngFor="let p of s!.pubs">
        <li class="walk" *ngIf="p.walk">
          <app-icon name="arrowRight"></app-icon>
          {{ p.walk.minutes }} min walk<ng-container *ngIf="p.walk.metres"> · {{ km(p.walk.metres) }}</ng-container><span class="est" *ngIf="p.walk.estimate"> (about)</span>
        </li>
        <li class="stop">
          <span class="num">{{ p.n }}</span>
          <span class="nm">{{ p.name }}<small *ngIf="p.address">{{ p.address }}</small></span>
          <button type="button" class="link" *ngIf="p.lat === null && mk" (click)="startFix(p)">Find on map</button>
          <span class="noloc" *ngIf="p.lat === null && !mk">no location</span>
        </li>
      </ng-container>
    </ol>
    <p class="total" *ngIf="s && s.total_walk_minutes">Total walking: {{ s.total_walk_minutes }} min · {{ km(s.total_walk_metres) }}</p>

    <div class="row">
      <button type="button" class="btn-light" *ngIf="placedCount >= 3" (click)="shortest()" [disabled]="busy"><app-icon name="shuffle"></app-icon> Shortest walk order</button>
    </div>

    <!-- Optional, tucked away: plans rarely survive the night -->
    <details class="times" *ngIf="s?.pubs?.length">
      <summary>Planned times (optional)</summary>
      <p class="hint" *ngIf="!s!.has_times">Set a start time under Plan &amp; welfare to see when you'd reach each pub.</p>
      <div class="t-row" *ngFor="let p of s!.pubs">
        <span class="t-at">{{ p.arrive || '--:--' }}</span>
        <span class="t-nm">{{ p.name }}</span>
        <span class="t-stay">
          <button type="button" (click)="setStay(p, p.stay - 15)" aria-label="Shorter stay">−</button>
          {{ p.stay }} min
          <button type="button" (click)="setStay(p, p.stay + 15)" aria-label="Longer stay">+</button>
        </span>
      </div>
      <p class="hint small">Only a guide. Players see the planned time quietly next to the next pub.</p>
    </details>
  </section>

  <!-- ===== NEXT PUB (players and refs) ===== -->
  <section class="next" *ngIf="mode === 'next' && nextPub as n">
    <div class="nx-head">
      <span class="badge"><app-icon name="map"></app-icon></span>
      <div class="nx-txt">
        <small>{{ started ? 'Next pub' : 'First pub' }}</small>
        <strong>{{ n.name }}</strong>
        <span class="nx-meta">{{ metaLine(n) }}</span>
      </div>
    </div>
    <div class="nx-btns" *ngIf="n.lat !== null">
      <a class="btn-go" [href]="isApple ? apple(n) : google(n)" target="_blank" rel="noopener"><app-icon name="arrowRight"></app-icon> Directions</a>
      <a class="btn-light small" [href]="isApple ? google(n) : apple(n)" target="_blank" rel="noopener">{{ isApple ? 'Google Maps' : 'Apple Maps' }}</a>
      <button type="button" class="btn-light small" *ngIf="mk" (click)="showMap = !showMap">{{ showMap ? 'Hide map' : 'Route map' }}</button>
    </div>
    <div class="map small-map" #mapEl [hidden]="!showMap || !mk"></div>
  </section>
  `,
  styles: [`
    :host { display: block; font-family: "Nunito", sans-serif; }
    .rm.flat { background: none; border: 0; box-shadow: none; padding: 0; margin: 0 0 1.2rem; }
    .rm, .next { background: #fff7ed; color: #111827; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #fb923c; padding: 1rem; margin: 0 0 1.5rem; }
    .rm-title { margin: 0 0 .6rem; font-size: 1.15rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; }
    h2 { margin: 0 0 .6rem; font-size: 1.4rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; }
    .badge { display: inline-grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #fdba74; border: 3px solid #111827; --icon-size: 1.3rem; flex: none; }
    .hint { margin: .2rem 0 .7rem; color: #4b5563; font-weight: 700; font-size: .95rem; } .hint.small { font-size: .85rem; margin-top: .5rem; }
    .search { display: flex; gap: .45rem; }
    .search input { flex: 1; min-width: 0; min-height: 48px; padding: .5rem .8rem; border: 3px solid #111827; border-radius: 12px; font-weight: 800;
      font-size: max(16px, 1rem); font-family: inherit; }
    .btn-go, .btn-light { display: inline-flex; align-items: center; justify-content: center; gap: .35rem; min-height: 48px; padding: .35rem .9rem;
      border: 3px solid #111827; border-radius: 12px; font-weight: 900; font-size: 1rem; color: #111827; text-decoration: none; cursor: pointer;
      box-shadow: 3px 3px 0 #111827; font-family: inherit; touch-action: manipulation; }
    .btn-go { background: #fbbf24; } .btn-light { background: #fff; }
    .small { min-height: 40px; font-size: .9rem; padding: .2rem .7rem; }
    .link { background: none; border: 0; padding: 0; color: #c2410c; font-weight: 900; text-decoration: underline; cursor: pointer; font-family: inherit; }
    .fixing { margin: .5rem 0 0; font-weight: 800; }
    .results { margin-top: .6rem; display: flex; flex-direction: column; gap: .4rem; max-height: 300px; overflow-y: auto; }
    .res { display: flex; align-items: center; gap: .6rem; background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .45rem .6rem; }
    .res > div { flex: 1; min-width: 0; } .res strong { display: block; } .res small { display: block; color: #6b7280; font-weight: 700; font-size: .85rem; }
    .note { margin: .5rem 0 0; font-weight: 800; color: #92400e; }
    .map { height: 300px; margin-top: .8rem; border: 3px solid #111827; border-radius: 14px; overflow: hidden; }
    .small-map { height: 240px; }
    .legs { list-style: none; margin: .9rem 0 0; padding: 0; }
    .stop { display: flex; align-items: center; gap: .6rem; background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .45rem .6rem; }
    .num { width: 30px; height: 30px; border-radius: 50%; background: #fb923c; border: 2px solid #111827; display: grid; place-items: center; font-weight: 900; flex: none; }
    .nm { flex: 1; min-width: 0; font-weight: 900; } .nm small { display: block; font-weight: 700; color: #6b7280; font-size: .8rem; }
    .noloc { color: #9ca3af; font-weight: 700; font-size: .85rem; }
    .walk { display: flex; align-items: center; gap: .35rem; padding: .3rem 0 .3rem 1.1rem; color: #9a3412; font-weight: 800; font-size: .95rem; --icon-size: 1rem; }
    .est { color: #9ca3af; }
    .total { margin: .6rem 0 0; font-weight: 900; }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: .7rem; }
    .times { margin-top: .9rem; border-top: 2px dashed #111827; padding-top: .6rem; }
    .times summary { cursor: pointer; font-weight: 900; color: #4b5563; }
    .t-row { display: flex; align-items: center; gap: .6rem; padding: .3rem 0; font-weight: 800; }
    .t-at { width: 3.2rem; font-variant-numeric: tabular-nums; color: #9a3412; } .t-nm { flex: 1; min-width: 0; }
    .t-stay { display: flex; align-items: center; gap: .3rem; white-space: nowrap; }
    .t-stay button { width: 32px; height: 32px; border: 2px solid #111827; border-radius: 8px; background: #fff; font-weight: 900; cursor: pointer; }
    .nx-head { display: flex; gap: .7rem; align-items: center; }
    .nx-txt { flex: 1; min-width: 0; }
    .nx-txt small { display: block; font-weight: 800; color: #c2410c; text-transform: uppercase; letter-spacing: .05em; font-size: .78rem; }
    .nx-txt strong { display: block; font-size: 1.3rem; font-weight: 900; }
    .nx-meta { color: #4b5563; font-weight: 800; font-size: .95rem; }
    .nx-btns { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .7rem; }
    .nx-btns .btn-go { flex: 1 1 10rem; font-size: 1.1rem; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class RouteMakerComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input({ required: true }) eventId!: string;
  @Input() mode: 'setup' | 'next' = 'next';
  /** Refs pass the pub they're on; players follow the crawl's current pub. */
  @Input() pubId: string | null = null;
  /** Setup: tell the page the pub list changed. */
  @Output() changed = new EventEmitter<void>();
  @ViewChild('mapEl') mapEl?: ElementRef<HTMLDivElement>;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  s: RState | null = null;
  mk: any = null;
  private map: any = null;
  query = '';
  results: Place[] = [];
  searchNote = '';
  busy = false;
  fixing: RPub | null = null;
  showMap = false;
  isApple = isApple;
  private timer: any;
  private legsWorking = false;

  get started() {
    const cur = this.pubId || this.s?.current_pub_id;
    return !!cur && (this.s?.pubs || []).some(p => p.id === cur);
  }
  metaLine(n: RPub) {
    const bits: string[] = [];
    if (n.walk && this.started) bits.push(`${n.walk.minutes} min walk${n.walk.estimate ? ' (about)' : ''}`);
    if (n.arrive) bits.push(`planned ${n.arrive}`);
    return bits.join(' · ');
  }

  get placedCount() { return (this.s?.pubs || []).filter(p => p.lat !== null).length; }
  get nextPub(): RPub | null {
    const pubs = this.s?.pubs || [];
    const cur = this.pubId || this.s?.current_pub_id;
    const i = pubs.findIndex(p => p.id === cur);
    return pubs[i + 1] || (i < 0 && pubs.length ? pubs[0] : null) || null;
  }

  ngOnInit() {
    this.load();
    if (this.mode === 'next') this.timer = setInterval(() => this.load(), 30000);
  }

  async ngAfterViewInit() {
    this.mk = await loadMapKit();
    this.cdr.detectChanges();
    if (this.mk && this.mapEl) {
      this.map = new this.mk.Map(this.mapEl.nativeElement, { showsMapTypeControl: false, showsCompass: this.mk.FeatureVisibility.Hidden,
        colorScheme: this.mk.Map.ColorSchemes.Light, isRotationEnabled: false });
      this.draw();
    }
  }

  ngOnDestroy() { clearInterval(this.timer); try { this.map?.destroy(); } catch { /* gone */ } }

  load() {
    this.http.post<any>('/api/route', { event_id: this.eventId }).subscribe({
      next: (r) => { this.s = r.received; this.cdr.detectChanges(); this.draw(); if (this.mode === 'setup') this.fillWalks(); },
      error: () => {},
    });
  }

  /** Called by the setup page after pubs are typed in, moved or removed. */
  refresh() { this.load(); }

  km(m: number) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`; }
  apple(p: RPub) { return appleMapsLink(p.lat!, p.lng!, p.name); }
  google(p: RPub) { return googleMapsLink(p.lat!, p.lng!); }
  inRoute(r: Place) { return (this.s?.pubs || []).some(p => p.lat !== null && Math.abs(p.lat - r.lat) < 1e-4 && Math.abs(p.lng! - r.lng) < 1e-4); }

  private draw() {
    if (!this.mk || !this.map || !this.s) return;
    const mk = this.mk;
    this.map.removeAnnotations(this.map.annotations);
    this.map.removeOverlays(this.map.overlays);
    const placed = this.s.pubs.filter(p => p.lat !== null);
    const cur = this.pubId || this.s.current_pub_id;
    const pins = placed.map(p => new mk.MarkerAnnotation(new mk.Coordinate(p.lat, p.lng), {
      title: p.name, glyphText: String(p.n), color: p.id === cur ? '#22c55e' : '#fb923c' }));
    const extra = this.results.map(r => new mk.MarkerAnnotation(new mk.Coordinate(r.lat, r.lng), { title: r.name, color: '#9ca3af' }));
    if (placed.length > 1) {
      this.map.addOverlay(new mk.PolylineOverlay(placed.map(p => new mk.Coordinate(p.lat, p.lng)),
        { style: new mk.Style({ lineWidth: 5, strokeColor: '#111827', strokeOpacity: .7, lineDash: [2, 8] }) }));
    }
    const all = [...pins, ...extra];
    this.map.addAnnotations(all);
    if (all.length) this.map.showItems(all, { animate: true, padding: new mk.Padding(50, 40, 40, 40) });
  }

  // ---- search ----
  async search() {
    const q = this.query.trim();
    if (!q || !this.mk) return;
    const mk = this.mk;
    this.busy = true; this.searchNote = '';
    const asked = /\b(pub|bar|inn|arms|tavern)s?\b/i.test(q) || this.fixing ? q : `pubs ${q}`;
    const search = new mk.Search({ region: this.map?.region, language: 'en-GB' });
    search.search(asked, (err: any, data: any) => {
      this.busy = false;
      if (err) { this.searchNote = "Couldn't search right now."; this.cdr.detectChanges(); return; }
      this.results = (data?.places || []).slice(0, 12).map((p: any) => ({
        name: p.name, lat: p.coordinate.latitude, lng: p.coordinate.longitude,
        address: (p.formattedAddress || '').split(',').slice(0, 2).join(','),
      }));
      this.searchNote = this.results.length ? '' : 'Nothing found. Try a street, area or pub name.';
      this.cdr.detectChanges(); this.draw();
    });
  }

  nearMe() {
    if (!navigator.geolocation || !this.mk) return;
    this.busy = true;
    navigator.geolocation.getCurrentPosition(pos => {
      const mk = this.mk;
      const c = new mk.Coordinate(pos.coords.latitude, pos.coords.longitude);
      this.map.region = new mk.CoordinateRegion(c, new mk.CoordinateSpan(0.015, 0.015));
      this.busy = false; this.query = 'pubs'; this.search();
    }, () => { this.busy = false; this.searchNote = "Couldn't get your location. Search for an area instead."; this.cdr.detectChanges(); },
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
  }

  async pick(r: Place) {
    this.busy = true;
    try {
      if (this.fixing) {
        await firstValueFrom(this.http.post('/api/route/set-location', { event_id: this.eventId, pub_id: this.fixing.id, lat: r.lat, lng: r.lng, address: r.address }));
        this.fixing = null;
      } else {
        await firstValueFrom(this.http.post('/api/route/add-pub', { event_id: this.eventId, name: r.name, lat: r.lat, lng: r.lng, address: r.address }));
      }
      this.results = this.results.filter(x => x !== r);
      this.changed.emit();
      this.load();
    } catch (e: any) {
      this.searchNote = e?.error?.received || "Couldn't add that pub.";
    }
    this.busy = false; this.cdr.detectChanges();
  }

  startFix(p: RPub) { this.fixing = p; this.query = p.name; this.search(); }

  async shortest() {
    if (!confirm('Re-order the pubs for the shortest walk? The first pub stays first.')) return;
    this.busy = true;
    try { await firstValueFrom(this.http.post('/api/route/shortest', { event_id: this.eventId })); this.changed.emit(); this.load(); }
    catch (e: any) { this.searchNote = e?.error?.received || "Couldn't re-order."; }
    this.busy = false; this.cdr.detectChanges();
  }

  /** Swap estimated walks for Apple's real walking times (one directions call per leg), then save them. */
  private async fillWalks() {
    if (!this.mk || !this.s || this.legsWorking) return;
    const pubs = this.s.pubs;
    const todo = pubs.map((p, i) => ({ p, prev: pubs[i - 1] })).filter(x => x.prev && x.p.walk?.estimate && x.p.lat !== null && x.prev.lat !== null);
    if (!todo.length) return;
    this.legsWorking = true;
    const mk = this.mk; const dir = new mk.Directions();
    const legs: any[] = [];
    for (const { p, prev } of todo) {
      const res: any = await new Promise(resolve => dir.route({
        origin: new mk.Coordinate(prev!.lat, prev!.lng), destination: new mk.Coordinate(p.lat, p.lng),
        transportType: mk.Directions.Transport.Walking,
      }, (err: any, data: any) => resolve(err ? null : data)));
      const route = res?.routes?.[0];
      if (route) legs.push({ pub_id: p.id, minutes: Math.max(1, Math.round(route.expectedTravelTime / 60)), metres: Math.round(route.distance) });
    }
    if (legs.length) {
      try { await firstValueFrom(this.http.post('/api/route/set-legs', { event_id: this.eventId, legs })); } catch { /* keep estimates */ }
      this.legsWorking = false;
      this.load();
    } else { this.legsWorking = false; }
  }

  setStay(p: RPub, mins: number) {
    mins = Math.max(15, Math.min(180, mins));
    p.stay = mins;
    this.http.post('/api/route/set-stay', { event_id: this.eventId, pub_id: p.id, minutes: mins }).subscribe({ next: () => this.load() });
  }
}
