import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { IconComponent } from '../shared/icon';
import { IdeasComponent } from '../shared/ideas';
import { getPendingCode, clearPendingCode } from '../shared/pending-code';
import { AuthService } from '../auth';
import { UsageService } from '../shared/usage';

// New crawl in a few taps: name → what you want → teams + pubs → rule pack → go.
@Component({
  selector: 'app-new-crawl',
  standalone: true,
  imports: [IconComponent, IdeasComponent, CommonModule, FormsModule, RouterLink],
  templateUrl: './wizard.html',
  styleUrls: ['./wizard.css'],
})
export class NewCrawlWizardComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);
  private auth = inject(AuthService);
  private usage = inject(UsageService);

  step = 1;
  name = '';
  features: Record<string, boolean> = { teams: true, general_rules: true, pub_rules: true, wheel: true, awards: false, photos: true, qr_join: true, pub_golf: false, hunt: false };
  featureList = [
    { key: 'teams', label: 'Teams', hint: 'Players split into teams' },
    { key: 'general_rules', label: 'Crawl rules', hint: 'e.g. "drink with your left hand"' },
    { key: 'pub_rules', label: 'A rule per pub', hint: 'e.g. "accents only in here"' },
    { key: 'wheel', label: 'Spin the wheel', hint: 'Dares and point swings' },
    { key: 'awards', label: 'Awards', hint: 'Vote for "Legend of the night"' },
    { key: 'photos', label: 'Photos', hint: 'Everyone shares pics on a map' },
    { key: 'qr_join', label: 'QR join', hint: 'Scan, type a name, play' },
  ];
  gameType: 'rules' | 'golf' | 'hunt' = 'rules';
  gameTypes = [
    { key: 'rules' as const, icon: 'scroll', label: 'Rules crawl', hint: 'The classic: crawl rules, a challenge at every pub, the ref scores it live. Add the wheel, missions and awards.' },
    { key: 'golf' as const, icon: 'flag', label: 'Pub golf', hint: 'Every pub is a hole with a par. Sips plus penalties, lowest score wins.' },
    { key: 'hunt' as const, icon: 'target', label: 'Scavenger hunt', hint: 'Teams race their own routes with staggered starts: location tasks, side quests, bounties and clue unlocks, then a finale.' },
  ];

  pickGame(g: 'rules' | 'golf' | 'hunt') {
    this.gameType = g;
    if (g === 'hunt') { this.features['teams'] = true; this.features['pub_rules'] = false; }
    if (g === 'rules') { this.features['pub_rules'] = true; }
  }

  teamCount = 4;
  pubsText = '';
  packs: any[] = [];
  packId = 'classic';
  busy = false;
  error = '';

  // Free-plan limits (only when payments are switched on); a new crawl always starts free
  freeTeams: number | null = null;
  freePlayers: number | null = null;
  photosLocked = false;
  get maxTeams() { return this.freeTeams ?? 8; }

  /** Free code from a /try/:code invite link: the new crawl is unlocked with it straight after it's made. */
  code = getPendingCode();
  /** 'Run it again': the crawl this one is copied from (?again=<id>) and its team names */
  againFrom = '';
  templateTeams: string[] = [];

  /** Height of the on-screen keyboard. iPad/iPhone Safari draws it over position:fixed bars, so the Next bar sits this far up. */
  kb = 0;
  private onViewport = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    if (kb !== this.kb) { this.kb = kb; this.cdr.detectChanges(); }
  };
  ngOnDestroy() {
    window.visualViewport?.removeEventListener('resize', this.onViewport);
    window.visualViewport?.removeEventListener('scroll', this.onViewport);
  }
  /** Extras that apply to this kind of crawl (a hunt always has teams). */
  get shownFeatures() { return this.featureList.filter(f => !(this.gameType === 'hunt' && f.key === 'teams') && !(this.gameType === 'golf' && (f.key === 'wheel' || f.key === 'secret_missions'))); }

  ngOnInit() {
    // Not signed in (e.g. 'Start a crawl' on a recap): make an account first, then come straight back here
    if (!this.auth.currentUser()) {
      this.router.navigate(['/create-account'], { queryParams: { next: location.pathname + location.search }, replaceUrl: true });
      return;
    }
    window.visualViewport?.addEventListener('resize', this.onViewport);
    window.visualViewport?.addEventListener('scroll', this.onViewport);
    this.name = this.route.snapshot.queryParamMap.get('name') || '';
    const again = this.route.snapshot.queryParamMap.get('again');
    if (again) this.loadTemplate(again);
    this.http.get('/api/plans').subscribe({
      next: (res: any) => {
        const r = res?.received;
        if (r?.enforced && r.plans?.free && !this.code) {
          this.freeTeams = r.plans.free.teams;
          this.freePlayers = r.plans.free.players;
          this.photosLocked = !r.plans.free.media;
          if (this.photosLocked) this.features['photos'] = false;
          this.teamCount = Math.min(this.teamCount, this.maxTeams);
        }
        this.cdr.detectChanges();
      },
      error: () => {},
    });
    this.http.post('/api/rule-packs', {}).subscribe({
      next: (res: any) => {
        // Seasonal packs (12 Pubs of Christmas) go to the top while they're in season
        this.packs = (res.received || []).sort((a: any, b: any) => Number(this.inSeason(b)) - Number(this.inSeason(a)));
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  /** Prefill every step from an earlier crawl. Rule pack stays the organiser's pick. */
  private loadTemplate(eventId: string) {
    this.http.post<any>('/api/crawl-template', { event_id: eventId }).subscribe({
      next: (res) => {
        const t = res?.received;
        if (!t) return;
        this.againFrom = t.name;
        this.name = this.nextName(t.name);
        if (t.game_type === 'rules' || t.game_type === 'golf' || t.game_type === 'hunt') this.pickGame(t.game_type);
        for (const k of Object.keys(this.features)) if (k in (t.features || {})) this.features[k] = !!t.features[k];
        if (this.photosLocked) this.features['photos'] = false;
        this.templateTeams = t.teams || [];
        if (this.templateTeams.length) this.teamCount = Math.max(2, Math.min(this.templateTeams.length, this.maxTeams));
        this.pubsText = (t.pubs || []).join('\n');
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  /** "Spring Social" -> "Spring Social #2", "Spring Social #2" -> "Spring Social #3" */
  private nextName(name: string) {
    const m = /^(.*?)\s*#(\d+)$/.exec(name || '');
    return (m ? `${m[1]} #${+m[2] + 1}` : `${name} #2`).slice(0, 80);
  }

  inSeason(p: any) {
    if (p?.season !== 'christmas') return false;
    const d = new Date(); const m = d.getMonth();
    return (m === 10 && d.getDate() >= 15) || m === 11;
  }

  get wantsRules() { return this.features['general_rules'] || this.features['pub_rules']; }
  get pubs() { return this.pubsText.split('\n').map(p => p.trim()).filter(Boolean); }
  get lastStep() { return this.wantsRules ? 5 : 4; }

  next() {
    this.error = '';
    if (this.step === 1 && !this.name.trim()) { this.error = 'Give it a name first.'; this.usage.formError('wizard-name'); return; }
    if (this.step < this.lastStep) { this.step++; this.usage.track('wizard_step', { step: this.step }); window.scrollTo({ top: 0 }); } else { this.create(); }
  }
  back() { if (this.step > 1) this.step--; }

  moreTeams() {
    if (this.teamCount < this.maxTeams) { this.teamCount++; this.error = ''; return; }
    this.error = `Free crawls have up to ${this.maxTeams} teams. Unlock the crawl after you create it for more.`;
  }

  toggle(key: string) {
    if (key === 'photos' && this.photosLocked) {
      this.error = 'Photos come with a Group or Society crawl. You can unlock this crawl after you create it.';
      return;
    }
    this.error = '';
    this.features[key] = !this.features[key];
  }

  async create() {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      const made: any = await firstValueFrom(this.http.post('/api/create-crawl', { name: this.name.trim() }));
      if (made.status !== 'success') throw { error: made };
      const eventId = made.received;
      // Use the invite code BEFORE adding teams, so the free team cap doesn't trim them
      let unlocked = false;
      if (this.code) {
        try {
          const r: any = await firstValueFrom(this.http.post('/api/redeem-access-code', { event_id: eventId, code: this.code }));
          unlocked = r?.status === 'success';
        } catch { /* wrong/used code: the crawl stays free and the code box on Crawl Setup still has it */ }
        if (unlocked) clearPendingCode();
      }
      const sameTeams = this.templateTeams.length === this.teamCount;
      await firstValueFrom(this.http.post('/api/quick-setup', {
        event_id: eventId,
        // fewer teams than last time (e.g. Free caps it): keep the first names rather than losing them all
        teams: this.features['teams'] ? (sameTeams ? this.templateTeams : (this.templateTeams.length > this.teamCount ? this.templateTeams.slice(0, this.teamCount) : this.teamCount)) : 0,
        pubs: this.pubs,
        pack_id: this.wantsRules ? this.packId : null,
        wheel: this.features['wheel'],
        awards: this.features['awards'],
        features: this.features,
        game_type: this.gameType,
      }));
      this.router.navigate(['/event-details', eventId], unlocked ? { queryParams: { unlocked: 'code' } } : {});
    } catch (err: any) {
      this.busy = false;
      this.error = err?.error?.received || "Couldn't create the crawl. Try again.";
      this.cdr.detectChanges();
    }
  }
}
