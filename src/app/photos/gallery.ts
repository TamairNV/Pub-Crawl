import { ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import exifr from 'exifr';
import { IconComponent } from '../shared/icon';
import { OfflineService } from '../offline/offline.service';

// The crawl's photos and videos: everyone in the crawl can add them, and saving them is as few taps as possible.
// Upload: chunked (Cloudflare caps a request at 100 MB), big photos shrunk on the phone first so they go up fast
// on pub signal; no signal -> kept on the phone and sent later (videos wait for wifi).
// Save: on phones, selected photos are fetched in the background as you pick them, so "Save" opens the share
// sheet ("Save N images" to Photos) straight away; on computers, or for big batches, one streamed zip.

export interface MediaItem { id: string; kind: 'photo' | 'video'; url: string; thumb: string; time: string | null; by: string; mine: boolean }
interface UploadJob { id: string; name: string; progress: number; state: 'queued' | 'uploading' | 'processing' | 'done' | 'error'; error?: string }
interface Group { label: string; items: MediaItem[] }

const CHUNK = 8 * 1024 * 1024;
const SHRINK_OVER = 2.5 * 1024 * 1024;   // photos bigger than this are shrunk on the phone before upload
const SHRINK_TO = 2560;
const SHARE_BATCH = 30;                    // iPhone share sheet: photos per "Save N Images" batch

// Older crawls whose photos were also put on the share site (share.tamairnv.co.uk) before this page existed
const SHARE_GALLERIES: Record<string, string> = {
  '157f218e-f772-4804-a959-aea0e9b40498': 'https://share.tamairnv.co.uk/e/ZkWryeYd8qk67rbs', // Beach
  '2d06af5b-c09c-4257-ac40-4b94468d1128': 'https://share.tamairnv.co.uk/e/zGdAtaQD4nEqJ9Kj', // Crawl of John
  'b9ab12ec-f878-4f09-abea-3978fac9c1ce': 'https://share.tamairnv.co.uk/e/48iJbPQNVDZ262d4', // Alan Car 1
  'f3486c80-d6cb-4027-bac7-d50e5c3272fd': 'https://share.tamairnv.co.uk/e/P1DrKSob2zoOPrTh', // Donegal
  '7c257d7b-451e-47b1-977d-12c3f2a59585': 'https://share.tamairnv.co.uk/e/JXbmXwC9WjPpW80b', // Phoebe 21st
};

@Component({
  selector: 'app-gallery',
  standalone: true,
  imports: [CommonModule, RouterLink, IconComponent],
  templateUrl: './gallery.html',
  styleUrl: './gallery.css',
})
export class GalleryComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private cdr = inject(ChangeDetectorRef);
  private offline = inject(OfflineService);

  eventId = '';
  get shareUrl() { return SHARE_GALLERIES[this.eventId] || null; }
  eventName = '';
  canManage = false;
  items: MediaItem[] = [];
  groups: Group[] = [];
  loaded = false;
  photosOn = true;
  photosLocked = false;

  // selecting
  selecting = false;
  selected = new Set<string>();
  private blobs = new Map<string, Blob>();      // prefetched files for the share sheet
  private fetching = new Set<string>();
  dragMode: boolean | null = null;               // true = selecting while dragging, false = unselecting
  private pressTimer: any = null;
  private pressStart: { x: number; y: number } | null = null;
  private longPressed = false;

  // lightbox
  viewIndex: number | null = null;
  private touchX: number | null = null;

  // saving
  saving = false;
  saveNote = '';
  readyToShare: File[] | null = null;

  // uploading
  jobs: UploadJob[] = [];
  waitingOnPhone = 0;
  uploadNote = '';
  private onlineHandler = () => this.sendWaiting();

  /** How "Save" gets photos into the phone's photo library:
   *  ios     - share sheet -> "Save N Images" (the only way into Photos; downloads go to Files)
   *  android - plain downloads, one per photo -> Downloads, which Gallery / Google Photos show
   *  desktop - one zip (or a single file) */
  readonly platform: 'ios' | 'android' | 'desktop' = (() => {
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (ios) {
      try { if ((navigator as any).canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })) return 'ios'; } catch { /* old iOS */ }
      return 'android';  // very old iOS without file sharing: fall back to single downloads
    }
    if (/Android/i.test(ua)) return 'android';
    return 'desktop';
  })();
  readonly canShareFiles = this.platform === 'ios';
  private pendingBatches: MediaItem[][] = [];
  shareLabel = '';

  get saveWord() { return this.platform === 'ios' ? 'Save to Photos' : this.platform === 'android' ? 'Save to phone' : 'Download'; }

  /** Free crawl: hunt mission photos exist but the gallery is locked. */
  lockedCount = 0;

  ngOnInit() {
    this.route.paramMap.subscribe(p => {
      this.eventId = p.get('id') || '';
      this.load();
      this.loadFeatures();
      this.sendWaiting();
    });
    window.addEventListener('online', this.onlineHandler);
  }

  ngOnDestroy() { window.removeEventListener('online', this.onlineHandler); }

  back() { if (history.length > 1) this.location.back(); }

  load() {
    this.http.post<any>('/api/media/list', { event_id: this.eventId }).subscribe({
      next: (res) => {
        const r = res?.received || {};
        this.items = r.items || [];
        this.eventName = r.event_name || '';
        this.canManage = !!r.can_manage;
        this.lockedCount = r.locked ? (r.locked_count || 0) : 0;
        this.groups = this.group(this.items);
        this.loaded = true;
        this.cdr.detectChanges();
      },
      error: () => { this.loaded = true; this.cdr.detectChanges(); },
    });
  }

  loadFeatures() {
    this.http.post<any>('/api/event-features', { event_id: this.eventId }).subscribe({
      next: (res) => {
        const f = res?.received || {};
        this.photosOn = !!f.photos;
        this.photosLocked = (f._locked || []).includes('photos');
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  private group(items: MediaItem[]): Group[] {
    const out: Group[] = [];
    const days = new Set(items.map(i => (i.time || '').slice(0, 10)));
    for (const it of items) {
      let label = 'Earlier';
      if (it.time) {
        const d = new Date(it.time);
        const hour = d.toLocaleTimeString('en-GB', { hour: 'numeric', hour12: true }).replace(' ', '').toLowerCase();
        label = days.size > 1 ? `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${hour}` : hour;
      }
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(it);
    }
    return out;
  }

  trackId = (_: number, it: MediaItem) => it.id;

  // ---------------- selecting ----------------

  startSelecting() { this.selecting = true; this.saveNote = ''; }
  stopSelecting() { this.selecting = false; this.selected.clear(); this.readyToShare = null; this.saveNote = ''; }

  isSelected(it: MediaItem) { return this.selected.has(it.id); }

  toggle(it: MediaItem, value?: boolean) {
    const on = value ?? !this.selected.has(it.id);
    if (on) { this.selected.add(it.id); this.prefetch(it); } else { this.selected.delete(it.id); }
    this.readyToShare = null;
  }

  selectGroup(g: Group) {
    const all = g.items.every(i => this.selected.has(i.id));
    g.items.forEach(i => this.toggle(i, !all));
  }

  groupAllSelected(g: Group) { return g.items.every(i => this.selected.has(i.id)); }

  selectAll() {
    const all = this.selected.size === this.items.length;
    this.items.forEach(i => this.toggle(i, !all));
  }

  get canDeleteSelection() {
    if (!this.selected.size) return false;
    return this.canManage || this.items.filter(i => this.selected.has(i.id)).every(i => i.mine);
  }

  // Tap: view (or toggle when selecting). Long-press: start selecting. Drag while selecting: paint a selection.
  onPointerDown(ev: PointerEvent, it: MediaItem) {
    this.longPressed = false;
    this.pressStart = { x: ev.clientX, y: ev.clientY };
    if (this.selecting) {
      this.dragMode = !this.selected.has(it.id);
      this.toggle(it, this.dragMode);
      (ev.target as HTMLElement).releasePointerCapture?.(ev.pointerId);
      return;
    }
    clearTimeout(this.pressTimer);
    this.pressTimer = setTimeout(() => {
      this.longPressed = true;
      this.selecting = true;
      this.dragMode = true;
      this.toggle(it, true);
      try { navigator.vibrate?.(25); } catch { /* not supported */ }
      this.cdr.detectChanges();
    }, 420);
  }

  onPointerMove(ev: PointerEvent) {
    if (this.pressStart && !this.selecting) {
      if (Math.abs(ev.clientX - this.pressStart.x) > 10 || Math.abs(ev.clientY - this.pressStart.y) > 10) clearTimeout(this.pressTimer);
      return;
    }
    if (this.dragMode === null) return;
    const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-id]') as HTMLElement | null;
    const id = el?.dataset['id'];
    if (!id) return;
    const it = this.items.find(i => i.id === id);
    if (it && this.selected.has(id) !== this.dragMode) { this.toggle(it, this.dragMode); this.cdr.detectChanges(); }
  }

  @HostListener('document:pointerup')
  @HostListener('document:pointercancel')
  onPointerUp() { clearTimeout(this.pressTimer); this.dragMode = null; this.pressStart = null; }

  onTileClick(it: MediaItem) {
    if (this.longPressed) { this.longPressed = false; return; }
    if (this.selecting) return;  // handled on pointerdown
    this.viewIndex = this.items.indexOf(it);
    this.prefetch(it);
  }

  // ---------------- lightbox ----------------

  get viewing(): MediaItem | null { return this.viewIndex === null ? null : this.items[this.viewIndex] ?? null; }

  step(d: number) {
    if (this.viewIndex === null) return;
    const n = this.viewIndex + d;
    if (n >= 0 && n < this.items.length) { this.viewIndex = n; this.prefetch(this.items[n]); this.saveNote = ''; }
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (this.viewIndex === null) return;
    if (e.key === 'ArrowRight') this.step(1);
    else if (e.key === 'ArrowLeft') this.step(-1);
    else if (e.key === 'Escape') this.viewIndex = null;
  }

  touchStart(e: TouchEvent) { this.touchX = e.touches[0]?.clientX ?? null; }
  touchEnd(e: TouchEvent) {
    if (this.touchX === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? this.touchX) - this.touchX;
    if (Math.abs(dx) > 50) this.step(dx < 0 ? 1 : -1);
    this.touchX = null;
  }

  // ---------------- saving ----------------

  private fileName(it: MediaItem) {
    const n = this.items.indexOf(it) + 1;
    const base = (this.eventName || 'crawl').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'crawl';
    return `${base}-${String(n).padStart(3, '0')}.${it.kind === 'video' ? 'mp4' : 'jpg'}`;
  }

  private prefetch(it: MediaItem) {
    if (!this.canShareFiles || this.blobs.has(it.id) || this.fetching.has(it.id)) return;
    if (this.fetching.size >= 6) { setTimeout(() => this.prefetch(it), 300); return; }   // a few at a time
    this.fetching.add(it.id);
    fetch(it.url, { credentials: 'same-origin' }).then(r => r.ok ? r.blob() : null).then(b => {
      if (b) this.blobs.set(it.id, b);
    }).catch(() => {}).finally(() => { this.fetching.delete(it.id); this.cdr.detectChanges(); });
  }

  private filesFor(list: MediaItem[]): File[] | null {
    const files: File[] = [];
    for (const it of list) {
      const b = this.blobs.get(it.id);
      if (!b) return null;
      files.push(new File([b], this.fileName(it), { type: b.type || (it.kind === 'video' ? 'video/mp4' : 'image/jpeg') }));
    }
    return files;
  }

  async saveSelection() { await this.save(this.items.filter(i => this.selected.has(i.id))); }
  async saveOne() { if (this.viewing) await this.save([this.viewing]); }

  /** Save into the phone's photo library (see `platform`), in as few taps as possible. */
  async save(list: MediaItem[]) {
    this.saveNote = '';
    if (!list.length) return;
    if (this.platform === 'android') { await this.downloadEach(list); return; }
    if (this.platform === 'desktop') { if (list.length === 1) this.download(list[0]); else this.zip(list); return; }
    // iPhone: batches for the share sheet
    const batches: MediaItem[][] = [];
    for (let k = 0; k < list.length; k += SHARE_BATCH) batches.push(list.slice(k, k + SHARE_BATCH));
    this.pendingBatches = batches.slice(1);
    const first = batches[0];
    const files = this.filesFor(first);
    if (files) { await this.share(files); return; }
    await this.prepareBatch(first);
  }

  /** Fetch a batch, then show the one-tap button (the share sheet needs a fresh tap after waiting). */
  private async prepareBatch(batch: MediaItem[]) {
    this.saving = true; this.cdr.detectChanges();
    batch.forEach(it => this.prefetch(it));
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline && batch.some(it => !this.blobs.has(it.id))) {
      if (!batch.some(it => this.fetching.has(it.id))) batch.forEach(it => this.prefetch(it));
      this.saveNote = `Getting ${batch.filter(it => this.blobs.has(it.id)).length} of ${batch.length}…`;
      this.cdr.detectChanges();
      await new Promise(r => setTimeout(r, 250));
    }
    this.saving = false;
    const ready = this.filesFor(batch);
    if (ready) {
      this.readyToShare = ready;
      const left = this.pendingBatches.length;
      this.shareLabel = left || this.batchCount > 1 ? ` (${this.batchCount - left} of ${this.batchCount})` : '';
      this.saveNote = '';
    } else {
      this.saveNote = 'Signal too slow to get them all. Try again in a moment, or pick fewer.';
    }
    this.cdr.detectChanges();
  }

  private batchCount = 1;

  async shareReady() {
    if (!this.readyToShare) return;
    const files = this.readyToShare; this.readyToShare = null;
    await this.share(files);
  }

  private async share(files: File[]) {
    if (!this.pendingBatches.length && !this.shareLabel) this.batchCount = 1;
    try {
      await (navigator as any).share({ files });
      if (this.pendingBatches.length) {
        if (this.batchCount === 1) this.batchCount = this.pendingBatches.length + 1;
        const next = this.pendingBatches.shift()!;
        await this.prepareBatch(next);                 // next batch: one more tap
        return;
      }
      this.saveNote = files.length === 1 ? 'Saved to your phone.' : `Done: ${files.length} saved.`;
      this.shareLabel = ''; this.batchCount = 1;
    } catch (e: any) {
      if (e?.name === 'AbortError') { this.pendingBatches = []; this.shareLabel = ''; this.batchCount = 1; return; }  // closed it
      this.readyToShare = files;                       // lost the tap: offer the button
    }
    this.cdr.detectChanges();
  }

  /** Android: each photo as its own download (lands in Downloads, shown by Gallery / Google Photos). */
  private async downloadEach(list: MediaItem[]) {
    this.saving = true;
    for (let k = 0; k < list.length; k++) {
      this.saveNote = `Saving ${k + 1} of ${list.length}…`;
      this.cdr.detectChanges();
      this.download(list[k]);
      await new Promise(r => setTimeout(r, 450));
    }
    this.saving = false;
    this.saveNote = list.length === 1 ? 'Saved to your phone (Downloads).' :
      `Saved ${list.length} to your phone. They're in Downloads and your Gallery / Photos app. If Chrome asks, allow multiple downloads.`;
    this.cdr.detectChanges();
  }

  saveAll() { this.platform === 'desktop' ? this.zip(null) : this.save(this.items); }

  private download(it: MediaItem) {
    const a = document.createElement('a');
    a.href = it.url + (it.url.includes('?') ? '&' : '?') + 'dl=1'; a.download = this.fileName(it); document.body.appendChild(a); a.click(); a.remove();
  }

  zip(list: MediaItem[] | null) {
    const form = document.createElement('form');
    form.method = 'POST'; form.action = '/api/media/zip'; form.style.display = 'none';
    const add = (n: string, v: string) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = n; i.value = v; form.appendChild(i); };
    add('event_id', this.eventId);
    add('ids', JSON.stringify(list ? list.map(i => i.id) : []));
    document.body.appendChild(form); form.submit(); form.remove();
    this.saveNote = `Downloading ${list ? list.length : this.items.length} as a zip…`;
  }

  // ---------------- delete ----------------

  deleteItems(list: MediaItem[]) {
    if (!list.length || !confirm(list.length === 1 ? 'Delete this for everyone?' : `Delete ${list.length} for everyone?`)) return;
    this.http.post<any>('/api/media/delete', { event_id: this.eventId, ids: list.map(i => i.id) }).subscribe({
      next: () => { this.viewIndex = null; this.stopSelecting(); this.load(); },
      error: (err) => { this.saveNote = err?.error?.received || "Couldn't delete."; this.cdr.detectChanges(); },
    });
  }

  deleteSelected() { this.deleteItems(this.items.filter(i => this.selected.has(i.id))); }

  // ---------------- uploading ----------------

  async onPick(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    this.uploadNote = '';
    const now: File[] = [];
    let kept = 0;
    for (const f of files) {
      if (this.offline.canUploadNow(f.type.startsWith('video/'))) now.push(f);
      else { await this.offline.queueMedia(this.eventId, f); kept++; }
    }
    if (kept) this.uploadNote = `${kept} kept on this phone. They'll go up when you're back on signal${files.some(f => f.type.startsWith('video/')) ? ' (videos on wifi)' : ''}.`;
    await this.refreshWaiting();
    await this.uploadAll(now);
  }

  private async refreshWaiting() {
    try { this.waitingOnPhone = (await this.offline.mediaFor(this.eventId)).length; } catch { this.waitingOnPhone = 0; }
    this.cdr.detectChanges();
  }

  async sendWaiting() {
    if (!this.eventId || this.jobs.some(j => j.state === 'uploading')) return;
    let waiting: any[] = [];
    try { waiting = await this.offline.mediaFor(this.eventId); } catch { return; }
    const ready = waiting.filter(m => this.offline.canUploadNow(m.isVideo));
    if (!ready.length) { await this.refreshWaiting(); return; }
    const files = ready.map(m => new File([m.file], m.name, { type: m.type }));
    const ok = await this.uploadAll(files);
    ready.forEach((m, i) => { if (ok[i]) this.offline.removeMedia(m.id); });
    await this.refreshWaiting();
  }

  get uploading() { return this.jobs.some(j => j.state === 'queued' || j.state === 'uploading' || j.state === 'processing'); }
  get overall() {
    if (!this.jobs.length) return 0;
    return Math.round(this.jobs.reduce((s, j) => s + (j.state === 'done' || j.state === 'error' ? 100 : j.progress), 0) / this.jobs.length);
  }

  private async uploadAll(files: File[]): Promise<boolean[]> {
    if (!files.length) return [];
    const jobs = files.map(f => ({ id: crypto.randomUUID(), name: f.name, progress: 0, state: 'queued' as const }));
    this.jobs = [...this.jobs.filter(j => j.state !== 'done'), ...jobs];
    this.cdr.detectChanges();
    const results: boolean[] = new Array(files.length).fill(false);
    let next = 0;
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        results[i] = await this.uploadOne(files[i], jobs[i]);
        this.cdr.detectChanges();
      }
    };
    await Promise.all([worker(), worker()]);
    this.load();
    const failed = results.filter(r => !r).length;
    this.uploadNote = failed ? `${failed} didn't upload. Try them again.` : `Added ${results.length}. Thanks!`;
    setTimeout(() => { this.jobs = this.jobs.filter(j => j.state === 'error'); this.cdr.detectChanges(); }, 4000);
    this.cdr.detectChanges();
    return results;
  }

  /** Shrink a big photo on the phone (keeps upright orientation), returning the upload blob + EXIF time/place. */
  private async prepare(file: File): Promise<{ blob: Blob; name: string; meta: Record<string, string> }> {
    const meta: Record<string, string> = {};
    if (!file.type.startsWith('image/')) return { blob: file, name: file.name, meta };
    try {
      const ex: any = await exifr.parse(file, { pick: ['DateTimeOriginal', 'CreateDate', 'latitude', 'longitude'], gps: true });
      const t: Date | undefined = ex?.DateTimeOriginal || ex?.CreateDate;
      if (t instanceof Date && !isNaN(+t)) {
        const p = (n: number) => String(n).padStart(2, '0');
        meta['time_taken'] = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
      }
      if (typeof ex?.latitude === 'number') { meta['latitude'] = String(ex.latitude); meta['longitude'] = String(ex.longitude); }
    } catch { /* no EXIF */ }
    if (file.size <= SHRINK_OVER) return { blob: file, name: file.name, meta };
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
      const scale = Math.min(1, SHRINK_TO / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      const blob: Blob | null = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
      if (blob && blob.size < file.size) return { blob, name: file.name.replace(/\.[^.]+$/, '') + '.jpg', meta };
    } catch { /* browser can't decode it (e.g. HEIC on Chrome): send the original, the server converts it */ }
    return { blob: file, name: file.name, meta };
  }

  private async uploadOne(file: File, job: UploadJob): Promise<boolean> {
    job.state = 'uploading';
    try {
      const { blob, name, meta } = await this.prepare(file);
      const total = Math.max(1, Math.ceil(blob.size / CHUNK));
      for (let i = 0; i < total; i++) {
        const fd = new FormData();
        fd.append('event_id', this.eventId);
        fd.append('file_uuid', job.id);
        fd.append('chunk_index', String(i));
        fd.append('total_chunks', String(total));
        fd.append('size', String(blob.size));
        fd.append('name', name);
        Object.entries(meta).forEach(([k, v]) => fd.append(k, v));
        fd.append('chunk', blob.slice(i * CHUNK, Math.min(blob.size, (i + 1) * CHUNK)), name);
        let tries = 0;
        while (true) {
          try { await firstValueFrom(this.http.post('/api/media/upload-chunk', fd)); break; }
          catch (err: any) {
            if (err?.status && err.status < 500 && err.status !== 429) throw err;   // our refusal: don't retry
            if (++tries >= 5) throw err;
            await new Promise(r => setTimeout(r, Math.min(15000, 600 * 2 ** tries)));
          }
        }
        job.progress = Math.round(((i + 1) / total) * 90);
        this.cdr.detectChanges();
      }
      job.state = 'processing';
      this.cdr.detectChanges();
      const deadline = Date.now() + 20 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 1200));
        try {
          const st: any = await firstValueFrom(this.http.get(`/api/media/status?file_uuid=${job.id}`));
          const s = st?.received?.status;
          if (s === 'done') { job.state = 'done'; job.progress = 100; return true; }
          if (s === 'error') { job.state = 'error'; job.error = st.received.error || 'Failed'; return false; }
        } catch { /* blip: keep polling */ }
      }
      job.state = 'error'; job.error = 'Took too long';
      return false;
    } catch (err: any) {
      job.state = 'error';
      job.error = err?.error?.received || 'Upload failed';
      return false;
    }
  }
}
