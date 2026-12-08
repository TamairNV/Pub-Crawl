import {Component, inject, OnInit, ChangeDetectorRef, ViewChild} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {Router, RouterLink} from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { MiniEventsSetupComponent } from './mini-events-setup';
import { AuthService } from '../auth';
import { PasswordRevealComponent } from '../shared/password-reveal';
import { UnlockCrawlComponent, PaymentState } from '../shared/unlock-crawl';
import { IdeasComponent } from '../shared/ideas';
import { PubGolfComponent } from '../shared/pub-golf';
import { WelfareComponent } from '../shared/welfare';
import { RouteMakerComponent } from '../shared/route-maker';
import { HuntComponent } from '../shared/hunt';
import { HuntRouteComponent } from '../shared/hunt-route';
import { IconComponent } from '../shared/icon';
import { RateComponent } from '../shared/feedback';

// Colours offered for new teams, in order
const TEAM_COLOURS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899', '#14b8a6', '#f97316'];
const TEAM_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Pink', 'Teal', 'Orange'];

@Component({
  selector: 'app-event-details',
  standalone: true,
  imports: [IconComponent, CommonModule, FormsModule, RouterLink, MiniEventsSetupComponent, PasswordRevealComponent, UnlockCrawlComponent, IdeasComponent, PubGolfComponent, WelfareComponent, RouteMakerComponent, HuntComponent, HuntRouteComponent, RateComponent],
  templateUrl: './event-details.html',
  styleUrl: './event-details.css'
})
export class EventDetailsComponent implements OnInit {
  constructor(private route: ActivatedRoute, private cdr: ChangeDetectorRef) {}
  http = inject(HttpClient);
  router = inject(Router);
  authService = inject(AuthService);

  showResetModal = false;
  resetClearMedia = true;
  resetting = false;
  resetError = '';

  currentEventID: string | null = '';
  eventName = '';

  userDetails: any[] = [];      // players in this crawl
  teams: any[] = [];
  people: any[] = [];           // everyone, for adding players
  baseRules: any[] = [];
  locationsRules: any[] = [];   // pubs in order (rule fields may be empty)

  // Step 1: teams
  newTeamName = '';
  newTeamColor = TEAM_COLOURS[0];
  editingTeamId: string | null = null;
  editTeamName = '';
  editTeamColour = '#ef4444';

  startTeamEdit(team: any) {
    if (this.editingTeamId === team.id) { this.editingTeamId = null; return; }
    this.editingTeamId = team.id;
    this.editTeamName = team.name;
    this.editTeamColour = /^#[0-9a-fA-F]{6}$/.test(team.colour || '') ? team.colour : '#ef4444';
  }

  saveTeamEdit() {
    const id = this.editingTeamId, name = this.editTeamName.trim();
    if (!id || !name) return;
    this.busy = true;
    this.http.post('/api/update-team', { team_id: id, name, colour: this.editTeamColour }).subscribe({
      next: () => { this.busy = false; this.editingTeamId = null; this.getEventDetails(); this.flash(`Saved ${name}`); },
      error: (err) => { this.busy = false; if (err?.status !== 423) this.flash(err?.error?.received || 'Could not save the team'); }
    });
  }

  deleteTeam() {
    const team = this.teams.find(t => t.id === this.editingTeamId);
    if (!team) return;
    const n = this.teamSize(team.id);
    const others = this.teams.length - 1;
    const where = n === 0 ? '' : (others > 0 ? ` Its ${n} player${n === 1 ? '' : 's'} will be shared out over the other teams.` : ` Its ${n} player${n === 1 ? '' : 's'} will have no team.`);
    if (!confirm(`Remove ${team.name}?${where} Any team bonus points it had are removed.`)) return;
    this.busy = true;
    this.http.post<any>('/api/delete-team', { team_id: team.id }).subscribe({
      next: (res) => {
        this.busy = false; this.editingTeamId = null;
        this.getEventDetails(); this.getUsers();
        const moved = res?.received?.moved || 0;
        this.flash(moved ? `${team.name} removed, ${moved} moved` : `${team.name} removed`);
      },
      error: (err) => { this.busy = false; if (err?.status !== 423) this.flash(err?.error?.received || 'Could not remove the team'); }
    });
  }

  // Step 2: players
  playerSearch = '';
  picked: { [id: string]: boolean } = {};
  addToTeam = '__even__';
  inspectPlayerId: string | null = null;

  togglePlayerInspector(user: any) {
    this.inspectPlayerId = this.inspectPlayerId === user.userID ? null : user.userID;
  }

  // Step 3: pubs
  newLocationName = '';
  newLocationRule = '';
  newLocationRuleDescription = '';
  showPubRule = false;

  // Editing a rule on an existing pub
  editingPubId: string | null = null;
  editPubRuleName = '';
  editPubRuleDescription = '';

  // Step 4: rules (whole crawl or specific pub)
  newBaseRule = '';
  newBaseRuleDescription = '';
  newRulePubId = '';

  // Steps 5 & 6 counts
  wheelCount = 0;
  awardCount = 0;

  message = '';
  busy = false;

  // Refs: organiser + co-refs
  refs: any[] = [];
  canChangeRefs = false;
  newRefName = '';
  refMessage = '';

  // Feature switches (teams, rules, wheel, awards, photos, QR)
  features: Record<string, boolean> = { teams: true, general_rules: true, pub_rules: true, wheel: true, awards: true, photos: true, qr_join: true, pub_golf: false, welfare: true, hunt: false, headcount: true, secret_missions: true };
  featureList = [
    { key: 'teams', label: 'Teams' }, { key: 'general_rules', label: 'Crawl rules' }, { key: 'pub_rules', label: 'Pub rules' },
    { key: 'wheel', label: 'Spin the wheel' }, { key: 'awards', label: 'Awards' }, { key: 'photos', label: 'Photos' },
    { key: 'qr_join', label: 'QR join' }, { key: 'welfare', label: 'Welfare kit' }, { key: 'hunt', label: 'Hunt missions' },
    { key: 'secret_missions', label: 'Secret missions' },
  ];
  noPhoneName = '';
  lockedFeatures: string[] = [];
  gameType: 'rules' | 'golf' | 'hunt' = 'rules';
  gameTypes = [
    { key: 'rules' as const, icon: 'scroll', label: 'Rules crawl',
      blurb: 'Everyone moves pub to pub together. The ref moves the crawl on and gives points for rules and challenges.' },
    { key: 'golf' as const, icon: 'flag', label: 'Pub golf',
      blurb: 'Everyone moves together. Each pub is a hole with a par (sips per drink); lowest score wins.' },
    { key: 'hunt' as const, icon: 'target', label: 'Scavenger hunt',
      blurb: 'Teams go at their own pace on their own route, unlock pubs with clues and race for missions. The last pub is everyone\'s finale.' },
  ];
  get gameLabel() { return this.gameTypes.find(g => g.key === this.gameType)?.label || 'Crawl'; }
  /** 'Wheel, Awards +2' for the folded Type & extras row. */
  extrasSummary(): string {
    const on = (this.shownFeatures || []).filter((f: any) => this.features[f.key]).map((f: any) => f.label);
    if (!on.length) return 'no extras';
    return on.length <= 2 ? on.join(', ') : on.slice(0, 2).join(', ') + ' +' + (on.length - 2);
  }
  get gameBlurb() { return this.gameTypes.find(g => g.key === this.gameType)?.blurb || ''; }

  /** Extras the organiser can switch. The crawl type owns some: a hunt always has teams and missions. */
  get shownFeatures() {
    return this.featureList.filter(f => !(this.gameType === 'hunt' && (f.key === 'hunt' || f.key === 'teams'))
      && !(this.gameType === 'golf' && (f.key === 'wheel' || f.key === 'secret_missions')));  // golf: strokes are the only score
  }

  /** Setup steps for the jump bar: only what this crawl uses. */
  get steps() {
    const f = this.features, out: { id: string; label: string; done: boolean; count: string }[] = [];
    if (f['teams']) out.push({ id: 'teams', label: 'Teams', done: this.teams.length > 0, count: String(this.teams.length) });
    out.push({ id: 'players', label: 'Players', done: this.userDetails.length > 0, count: String(this.userDetails.length) });
    out.push({ id: 'pubs', label: 'Pubs', done: this.pubs.length > 0, count: String(this.pubs.length) });
    if (this.gameType === 'hunt') out.push({ id: 'hunt-route', label: 'Route & clues', done: this.pubs.length > 1, count: '' });
    if (f['hunt']) out.push({ id: 'hunt-missions', label: 'Missions', done: false, count: '' });
    if (f['general_rules'] || f['pub_rules']) {
      const n = (f['general_rules'] ? this.baseRules.length : 0) + (f['pub_rules'] ? this.pubsWithRules().length : 0);
      out.push({ id: 'rules', label: 'Rules', done: n > 0, count: n ? String(n) : 'optional' });
    }
    if (f['wheel']) out.push({ id: 'wheels', label: 'Wheels', done: this.wheelCount > 0, count: this.wheelCount ? String(this.wheelCount) : 'optional' });
    if (f['awards']) out.push({ id: 'awards', label: 'Awards', done: this.awardCount > 0, count: this.awardCount ? String(this.awardCount) : 'optional' });
    return out;
  }

  /** Changes when pubs are added, removed or reordered (the hunt clue list reloads on it). */
  get pubsKey() { return this.pubs.map(p => p.id).join(','); }
  setGameType(g: 'rules' | 'golf' | 'hunt') {
    if (g === this.gameType) return;
    this.http.post('/api/set-game-type', { event_id: this.currentEventID, game_type: g }).subscribe({
      next: () => { this.gameType = g; this.loadFeatures(); this.flash(`Now a ${this.gameTypes.find(x => x.key === g)!.label.toLowerCase()}`); },
    });
  }
  @ViewChild(UnlockCrawlComponent) unlockCard?: UnlockCrawlComponent;
  @ViewChild(RouteMakerComponent) routeMaker?: RouteMakerComponent;
  @ViewChild(HuntComponent) huntSetup?: HuntComponent;
  @ViewChild(PubGolfComponent) golfSetup?: PubGolfComponent;

  // Plan (free / group / society) from the unlock card; null until loaded or when payments are off
  plan: PaymentState | null = null;
  private lastPlanKey = '';

  onPlanState(s: PaymentState) {
    const key = `${s.plan}:${s.tier}`;
    const changed = this.lastPlanKey !== key;  // first load too: features may have been read before a payment was confirmed
    this.lastPlanKey = key;
    this.plan = s.available && s.enforced ? s : null;
    if (changed) { this.loadFeatures(); this.loadJoinInfo(); this.loadRefs(); }
    this.cdr.detectChanges();
  }

  /** Limit for teams/players/refs on this crawl's plan, or null for unlimited. */
  planMax(what: 'teams' | 'players' | 'refs'): number | null {
    if (!this.plan?.plans || !this.plan.plan) return null;
    return this.plan.plans[this.plan.plan][what];
  }

  atLimit(what: 'teams' | 'players' | 'refs'): boolean {
    const max = this.planMax(what);
    if (max === null) return false;
    const used = what === 'teams' ? this.teams.length : what === 'players' ? this.userDetails.length : Math.max(1, this.refs.length);
    return used >= max;
  }

  planName() { return this.plan?.plans?.[this.plan.plan || 'free']?.label || 'Free'; }

  showPlans() { document.getElementById('unlock')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  teamNames() { return this.teams.map(t => t.name); }

  isRef(userId: string) { return this.refs.some(r => r.id === userId); }
  guestCount() { return this.userDetails.filter(u => u.is_guest).length; }

  makeRef(user: any) {
    this.newRefName = user.name;
    this.addRef();
  }
  ruleNames() { return this.baseRules.map(r => r.name).concat(this.pubsWithRules().map(p => p.ruleName)); }

  isLocked(key: string) { return this.lockedFeatures.includes(key); }

  // QR / link invites
  joinUrl = '';
  qrSrc = '';
  maxPlayers = 60;
  joinPlayers = 0;
  joinHardMax = 300;
  joinMessage = '';
  copied = false;

  ngOnInit() {
    this.http.get('/api/me').subscribe({
      next: (res: any) => {
        const cur = this.authService.getSession()();
        if (res.status === 'success') {
          this.authService.setSession({
            ...(cur || {}),
            id: res.received.id,
            name: res.received.name,
            role: res.received.role
          });
          this.cdr.detectChanges();
        }
      },
      error: () => {}
    });
    this.route.paramMap.subscribe(params => {
      this.currentEventID = params.get('id');
      this.refreshAll();
      this.loadRefs();
      this.loadJoinInfo();
      this.loadFeatures();
      // started? (Reset scores) and, in a hunt, which pubs still need a riddle (re-checked while the page is open)
      this.loadStarted();
      clearInterval(this.clueTimer); this.clueTimer = setInterval(() => { if (this.gameType === 'hunt') this.loadStarted(); }, 8000);
      // People join (and guests make accounts) while this page is open: show them without a reload, so the
      // 'get your people in' banner goes away and 'Make ref' appears. Never while someone is typing or editing.
      clearInterval(this.playersTimer); this.playersTimer = setInterval(() => this.quietRefresh(), 15000);
    });
  }

  loadFeatures() {
    this.http.post('/api/event-features', { event_id: this.currentEventID }).subscribe({
      next: (res: any) => {
        if (res.status === 'success') {
          const { _locked, _game_type, ...f } = res.received || {};
          this.features = f; this.lockedFeatures = _locked || []; this.gameType = _game_type || 'rules';
          this.cdr.detectChanges();
        }
      },
      error: () => {}
    });
  }

  toggleFeature(key: string) {
    const next = { ...this.features, [key]: !this.features[key] };
    this.features = next;
    this.http.post('/api/set-event-features', { event_id: this.currentEventID, features: { [key]: next[key] } }).subscribe({
      next: (res: any) => {
        if (res.status === 'success') { const { _locked, _game_type, ...f } = res.received || {}; this.features = f; this.lockedFeatures = _locked || []; }
        this.cdr.detectChanges();
      },
      error: () => { this.loadFeatures(); }
    });
  }

  randomiseTeams(onlyNew: boolean) {
    if (!onlyNew && !confirm('Shuffle everyone into random, even teams?')) return;
    this.busy = true;
    this.http.post('/api/randomise-teams', { event_id: this.currentEventID, only_unassigned: onlyNew }).subscribe({
      next: (res: any) => { this.busy = false; this.message = `Placed ${res.received.moved} players.`; this.refreshAll(); },
      error: (err) => { this.busy = false; this.message = err?.error?.received || 'Could not shuffle teams.'; this.cdr.detectChanges(); }
    });
  }

  addNoPhonePlayer() {
    const name = this.noPhoneName.trim();
    if (!name) return;
    this.busy = true;
    this.http.post('/api/add-guest-player', { event_id: this.currentEventID, name }).subscribe({
      next: () => { this.busy = false; this.noPhoneName = ''; this.message = `${name} added.`; this.refreshAll(); },
      error: (err) => { this.busy = false; this.message = err?.error?.received || 'Could not add them.'; this.cdr.detectChanges(); }
    });
  }

  loadJoinInfo() {
    if (!this.currentEventID) return;
    this.http.post('/api/join-info', { event_id: this.currentEventID }).subscribe({
      next: (res: any) => {
        if (res.status !== 'success') return;
        this.joinUrl = res.received.url;
        this.maxPlayers = res.received.max_players;
        this.joinPlayers = res.received.players;
        this.joinHardMax = res.received.hard_max;
        this.qrSrc = `/api/join-qr.svg?event_id=${encodeURIComponent(this.currentEventID || '')}&t=${res.received.token.slice(0, 6)}`;
        this.cdr.detectChanges();
      },
      error: () => {}
    });
  }

  copyJoinUrl() {
    navigator.clipboard?.writeText(this.joinUrl).then(() => {
      this.copied = true; this.cdr.detectChanges();
      setTimeout(() => { this.copied = false; this.cdr.detectChanges(); }, 2000);
    });
  }

  /** Phones: the share sheet (WhatsApp, Instagram...). Anywhere else, or if they back out of it: copy the link. */
  shareJoinUrl() {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      nav.share({ title: this.eventName || 'Pub crawl', text: `Join ${this.eventName || 'the crawl'} on CRAWLR:`, url: this.joinUrl })
        .catch((e: any) => { if (e?.name !== 'AbortError') this.copyJoinUrl(); });
    } else {
      this.copyJoinUrl();
    }
  }

  regenerateJoinLink() {
    if (!confirm('Make a new invite link? The old QR code and link stop working.')) return;
    this.http.post('/api/regenerate-join-link', { event_id: this.currentEventID }).subscribe({
      next: () => { this.joinMessage = 'New link made. Share the new QR code.'; this.loadJoinInfo(); },
      error: (err) => { this.joinMessage = err?.error?.received || 'Could not make a new link.'; this.cdr.detectChanges(); }
    });
  }

  savePlayerCap() {
    this.http.post('/api/set-player-cap', { event_id: this.currentEventID, max_players: this.maxPlayers }).subscribe({
      next: () => { this.joinMessage = `Player limit set to ${this.maxPlayers}.`; this.cdr.detectChanges(); },
      error: (err) => { this.joinMessage = err?.error?.received || 'Could not save.'; this.cdr.detectChanges(); }
    });
  }

  loadRefs() {
    if (!this.currentEventID) return;
    this.http.post('/api/event-refs', { event_id: this.currentEventID }).subscribe({
      next: (res: any) => {
        if (res.status === 'success') {
          this.refs = res.received.refs || [];
          this.canChangeRefs = !!res.received.can_change;
          this.cdr.detectChanges();
        }
      },
      error: () => {}
    });
  }

  addRef() {
    const name = this.newRefName.trim();
    if (!name) return;
    this.refMessage = '';
    this.http.post('/api/add-event-ref', { event_id: this.currentEventID, name }).subscribe({
      next: (res: any) => {
        if (res.status === 'success') { this.refs = res.received; this.newRefName = ''; this.unlockCard?.load(); }
        else { this.refMessage = res.received; }
        this.cdr.detectChanges();
      },
      error: (err) => { this.refMessage = err?.error?.received || 'Could not add that ref.'; this.cdr.detectChanges(); }
    });
  }

  removeRef(r: any) {
    this.http.post('/api/remove-event-ref', { event_id: this.currentEventID, user_id: r.id }).subscribe({
      next: (res: any) => { if (res.status === 'success') { this.refs = res.received; this.cdr.detectChanges(); } },
      error: (err) => { this.refMessage = err?.error?.received || 'Could not remove that ref.'; this.cdr.detectChanges(); }
    });
  }

  openResetModal() {
    this.resetClearMedia = true;
    this.resetError = '';
    this.showResetModal = true;
  }

  closeResetModal() {
    if (this.resetting) return;
    this.showResetModal = false;
  }

  confirmResetCrawl() {
    if (!this.currentEventID || this.resetting) return;
    this.resetting = true;
    this.resetError = '';
    this.http.post('/api/reset-event', {
      event_id: this.currentEventID,
      clear_media: this.resetClearMedia
    }).subscribe({
      next: (res: any) => {
        this.resetting = false;
        if (res.status === 'success') {
          const c = res.received || {};
          this.showResetModal = false;
          this.refreshAll();
          this.flash(
            `Reset complete (${c.points || 0} pts, ${c.team_points || 0} team pts, ${c.tasks || 0} tasks, ${c.votes || 0} votes${this.resetClearMedia ? `, ${c.photos || 0} media` : ''} cleared).`
          );
        } else {
          this.resetError = res.received || 'Could not reset crawl scores.';
        }
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.resetting = false;
        this.resetError = err?.error?.received || 'Could not reset crawl scores.';
        this.cdr.detectChanges();
      }
    });
  }

  onMiniCountsChanged(counts: { wheels: number; awards: number }) {
    this.wheelCount = counts.wheels;
    this.awardCount = counts.awards;
    this.cdr.detectChanges();
  }

  refreshAll() {
    this.getEventDetails();
    this.getLocationRules();
    this.getBaseRules();
    this.getUsers();
  }

  scrollTo(sectionId: string) {
    const el = document.getElementById(sectionId);
    const fold = el?.closest('details') as HTMLDetailsElement | null;
    if (fold && !fold.open) { fold.open = true; this.cdr.detectChanges(); }  // the step bar opens a folded card
    setTimeout(() => (el || document.getElementById(sectionId))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), fold ? 50 : 0);
  }

  /** Has the crawl started? Before that there are no scores, so 'Reset scores' would only confuse a new organiser. */
  crawlStarted = false;
  /** Hunt pubs with no riddle yet (riddles are how a hunt works): drives the 'write the riddles' banner up top. */
  noClue: string[] = [];
  private clueTimer: any;
  private playersTimer: any;
  ngOnDestroy() { clearInterval(this.clueTimer); clearInterval(this.playersTimer); }
  private quietRefresh() {
    const a = document.activeElement as HTMLElement | null;
    const typing = !!a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName);
    if (document.visibilityState !== 'visible' || typing || this.editingTeamId || this.busy) return;
    this.getEventDetails(); this.loadRefs();
  }
  loadStarted() {
    this.http.post<any>('/api/lobby', { event_id: this.currentEventID }).subscribe({
      next: (r) => {
        const st = r?.received || {};
        this.crawlStarted = !!st.started_at;
        this.noClue = st.manage?.riddles ? (st.manage.no_clue || []) : [];
        this.cdr.detectChanges();
      },
      error: () => {},
    });
  }

  /** Straight to the first pub still missing a riddle (not just the top of the hunt card), with its box focused. */
  scrollToRiddles() {
    const empty = document.querySelector('app-hunt-route .clue-row input.empty') as HTMLInputElement | null;
    const target = (empty?.closest('.clue-row') || document.querySelector('app-hunt-route .clue-row') || document.getElementById('hunt-route')) as HTMLElement | null;
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => empty?.focus({ preventScroll: true }), 400);
  }

  /** Optional cards start folded to one line so the page is mostly what needs doing (rules come from the pack). */
  folds: Record<string, boolean> = { type: false, rules: false, welfare: false, mini: false };
  ruleCount() {
    const f = this.features;
    return (f['general_rules'] ? this.baseRules.length : 0) + (f['pub_rules'] ? this.pubsWithRules().length : 0);
  }
  miniSummary() {
    const bits: string[] = [];
    if (this.features['wheel']) bits.push(this.wheelCount ? `${this.wheelCount} ${this.wheelCount === 1 ? 'wheel' : 'wheels'} ready` : 'no wheels yet');
    if (this.features['awards']) bits.push(this.awardCount ? `${this.awardCount} ${this.awardCount === 1 ? 'award' : 'awards'}` : 'no awards yet');
    return bits.join(' · ') + (bits.length ? ': optional' : '');
  }

  flash(text: string) {
    this.message = text;
    this.cdr.detectChanges();
    setTimeout(() => { if (this.message === text) { this.message = ''; this.cdr.detectChanges(); } }, 3000);
  }

  // ---------- progress ----------
  get pubs() {
    return this.locationsRules;
  }

  pubsWithRules() {
    return this.pubs.filter(p => p.ruleName);
  }

  totalRulesCount() {
    return this.baseRules.length + this.pubsWithRules().length;
  }

  isReady() {
    return this.teams.length > 0 && this.userDetails.length > 0 && this.pubs.length > 0;
  }

  teamColour(teamId: string) {
    return this.teams.find(t => t.id === teamId)?.colour || '#d1d5db';
  }

  teamSize(teamId: string) {
    return this.userDetails.filter(u => u.teamID === teamId).length;
  }

  // ---------- loading ----------
  getEventDetails() {
    this.unlockCard?.load();  // keep the plan meters current after every change
    this.http.post('/api/get-event-details', { event_id: this.currentEventID }).subscribe({
      next: (response: any) => {
        if (response.status == 'success') {
          this.userDetails = response.received.users || [];
          this.teams = response.received.teams || [];
          this.eventName = response.received.event?.name || '';
          this.newTeamColor = this.nextColour();
          this.cdr.detectChanges();
        }
      }
    });
  }

  getBaseRules() {
    this.http.post('/api/get-base-rules', { event_id: this.currentEventID }).subscribe({
      next: (response: any) => {
        this.baseRules = response.status == 'success' ? response.received : [];
        this.cdr.detectChanges();
      }
    });
  }

  getLocationRules() {
    this.http.post('/api/get-locations-rules', { event_id: this.currentEventID }).subscribe({
      next: (response: any) => {
        this.locationsRules = response.status == 'success' ? response.received : [];
        this.routeMaker?.refresh();
        this.huntSetup?.load();   // location tasks list the pubs
        this.golfSetup?.load();   // a par per pub
        this.cdr.detectChanges();
      }
    });
  }

  getUsers() {
    this.http.get('/api/get-users').subscribe({
      next: (response: any) => {
        if (Array.isArray(response)) {
          this.people = response;
          this.cdr.detectChanges();
        }
      }
    });
  }

  // ---------- step 1: teams ----------
  nextColour() {
    const used = new Set(this.teams.map(t => String(t.colour).toLowerCase()));
    return TEAM_COLOURS.find(c => !used.has(c)) || TEAM_COLOURS[this.teams.length % TEAM_COLOURS.length];
  }

  addTeam(name: string = this.newTeamName, colour: string = this.newTeamColor, after?: () => void) {
    name = name.trim();
    if (!name) {
      return;
    }
    this.http.post('/api/save-new-team', { name, colour, event_id: this.currentEventID }).subscribe({
      next: (response: any) => {
        if (response.status == 'success') {
          this.newTeamName = '';
          if (after) { after(); } else { this.getEventDetails(); this.flash(`Team ${name} added`); }
        }
      },
      error: (err) => { if (err?.status !== 402) this.flash(err?.error?.received || 'Could not add that team'); }
    });
  }

  quickTeams(count: number) {
    let done = 0;
    for (let i = 0; i < count; i++) {
      this.addTeam(`${TEAM_NAMES[i]} Team`, TEAM_COLOURS[i], () => {
        done++;
        if (done === count) { this.getEventDetails(); this.flash(`${count} teams added`); }
      });
    }
  }

  // ---------- step 2: players ----------
  availablePeople() {
    const inCrawl = new Set(this.userDetails.map(u => u.userID));
    const q = this.playerSearch.trim().toLowerCase();
    return this.people
      .filter(p => !inCrawl.has(p.id))
      .filter(p => !q || String(p.name).toLowerCase().includes(q))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  pickedCount() {
    return this.availablePeople().filter(p => this.picked[p.id]).length;
  }

  pickAllShown(value: boolean) {
    for (const p of this.availablePeople()) {
      this.picked[p.id] = value;
    }
  }

  addPickedPlayers() {
    const chosen = this.availablePeople().filter(p => this.picked[p.id]);
    if (!chosen.length || !this.teams.length || this.busy) {
      return;
    }
    // "Spread evenly" puts each new player in the team with the fewest players so far
    const sizes: { [id: string]: number } = {};
    for (const t of this.teams) { sizes[t.id] = this.teamSize(t.id); }
    const payload = chosen.map(p => {
      let teamId = this.addToTeam;
      if (teamId === '__even__') {
        teamId = this.teams.reduce((a, b) => (sizes[b.id] < sizes[a.id] ? b : a)).id;
      }
      sizes[teamId]++;
      return { userId: p.id, eventId: this.currentEventID, teamId };
    });

    this.busy = true;
    this.http.post('/api/save-people-to-event', payload).subscribe({
      next: (response: any) => {
        this.busy = false;
        if (response.status == 'success') {
          this.picked = {};
          this.playerSearch = '';
          this.getEventDetails();
          this.flash(`${payload.length} player${payload.length === 1 ? '' : 's'} added`);
        } else {
          this.flash('Could not add those players');
        }
      },
      error: (err) => { this.busy = false; if (err?.status !== 402) this.flash(err?.error?.received || 'Could not add those players'); }
    });
  }

  changeTeam(user: any, newTeamId: string) {
    this.http.post('/api/update-user-team', {
      user_id: user.userID, event_id: this.currentEventID, new_team_id: newTeamId
    }).subscribe({
      next: () => { this.getEventDetails(); this.flash(`${user.name} moved`); }
    });
  }

  removeUser(user: any) {
    this.http.post('/api/remove-user', { user_id: user.userID, event_id: this.currentEventID }).subscribe({
      next: () => { this.getEventDetails(); this.flash(`${user.name} removed`); }
    });
  }

  // ---------- step 3: pubs ----------
  saveLocation() {
    const name = this.newLocationName.trim();
    if (!name || this.busy) {
      return;
    }
    this.busy = true;
    this.http.post('/api/add-new-location', { event_id: this.currentEventID, name }).subscribe({
      next: (response: any) => {
        this.busy = false;
        if (response.status != 'success') {
          this.flash('Could not add that pub');
          return;
        }
        const ruleName = this.newLocationRule.trim();
        if (ruleName) {
          this.http.post('/api/add-new-rule', {
            pub_id: response.received, name: ruleName,
            description: this.newLocationRuleDescription.trim(), event_id: this.currentEventID
          }).subscribe({ next: () => this.getLocationRules() });
        } else {
          this.getLocationRules();
        }
        this.newLocationName = '';
        this.newLocationRule = '';
        this.newLocationRuleDescription = '';
        this.showPubRule = false;
        this.flash(`${name} added to the route`);
      },
      error: () => { this.busy = false; this.flash('Could not add that pub'); }
    });
  }

  openPubRuleEditor(pub: any) {
    if (this.editingPubId === pub.id) {
      this.cancelPubRuleEditor();
      return;
    }
    this.editingPubId = pub.id;
    this.editPubRuleName = pub.ruleName || '';
    this.editPubRuleDescription = pub.ruleDescription || '';
    this.cdr.detectChanges();
  }

  cancelPubRuleEditor() {
    this.editingPubId = null;
    this.editPubRuleName = '';
    this.editPubRuleDescription = '';
    this.cdr.detectChanges();
  }

  savePubRule(pub: any) {
    const name = this.editPubRuleName.trim();
    if (!name || this.busy) {
      return;
    }
    this.busy = true;
    this.http.post('/api/set-pub-rule', {
      pub_id: pub.id,
      event_id: this.currentEventID,
      name,
      description: this.editPubRuleDescription.trim()
    }).subscribe({
      next: (response: any) => {
        this.busy = false;
        if (response.status == 'success') {
          this.cancelPubRuleEditor();
          this.getLocationRules();
          this.flash(`Rule saved for ${pub.pubName}`);
        } else {
          this.flash('Could not save rule');
        }
      },
      error: () => {
        this.busy = false;
        this.flash('Could not save rule');
      }
    });
  }

  clearPubRule(pub: any) {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.http.post('/api/set-pub-rule', {
      pub_id: pub.id,
      event_id: this.currentEventID,
      name: '',
      description: ''
    }).subscribe({
      next: () => {
        this.busy = false;
        if (this.editingPubId === pub.id) {
          this.cancelPubRuleEditor();
        }
        this.getLocationRules();
        this.flash(`Rule removed from ${pub.pubName}`);
      },
      error: () => {
        this.busy = false;
        this.flash('Could not remove rule');
      }
    });
  }

  editPubRuleFromRulesSection(pub: any) {
    this.editingPubId = pub.id;
    this.editPubRuleName = pub.ruleName || '';
    this.editPubRuleDescription = pub.ruleDescription || '';
    this.cdr.detectChanges();
    this.scrollTo('pubs');
  }

  movePub(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= this.pubs.length) {
      return;
    }
    const order = this.pubs.map(p => p.id);
    [order[index], order[target]] = [order[target], order[index]];
    // Show the new order straight away, then save it
    const moved = [...this.locationsRules];
    [moved[index], moved[target]] = [moved[target], moved[index]];
    this.locationsRules = moved.map((p, i) => ({ ...p, order_index: i + 1 }));
    this.http.post('/api/reorder-locations', { event_id: this.currentEventID, pub_ids: order }).subscribe({
      next: () => this.getLocationRules(),
      error: () => this.getLocationRules()
    });
  }

  removeLocation(pub: any) {
    this.http.post('/api/remove-location', { pub_id: pub.id }).subscribe({
      next: () => {
        // Close the gap in the numbering
        const order = this.pubs.filter(p => p.id !== pub.id).map(p => p.id);
        this.http.post('/api/reorder-locations', { event_id: this.currentEventID, pub_ids: order }).subscribe({
          next: () => this.getLocationRules(),
          error: () => this.getLocationRules()
        });
        this.flash(`${pub.pubName} removed`);
      }
    });
  }

  // ---------- step 4: rules ----------
  saveBaseRule() {
    const name = this.newBaseRule.trim();
    if (!name || this.busy) {
      return;
    }
    const description = this.newBaseRuleDescription.trim();
    if (this.newRulePubId) {
      const targetPub = this.pubs.find(p => p.id === this.newRulePubId);
      this.busy = true;
      this.http.post('/api/set-pub-rule', {
        pub_id: this.newRulePubId,
        event_id: this.currentEventID,
        name,
        description
      }).subscribe({
        next: (response: any) => {
          this.busy = false;
          if (response.status == 'success') {
            this.newBaseRule = '';
            this.newBaseRuleDescription = '';
            this.newRulePubId = '';
            this.getLocationRules();
            this.flash(targetPub ? `Rule saved for ${targetPub.pubName}` : 'Pub rule saved');
          } else {
            this.flash('Could not save pub rule');
          }
        },
        error: () => {
          this.busy = false;
          this.flash('Could not save pub rule');
        }
      });
      return;
    }

    this.busy = true;
    this.http.post('/api/add-new-rule', {
      pub_id: null, name, description, event_id: this.currentEventID
    }).subscribe({
      next: () => {
        this.busy = false;
        this.newBaseRule = '';
        this.newBaseRuleDescription = '';
        this.getBaseRules();
        this.flash('Rule added');
      },
      error: () => {
        this.busy = false;
        this.flash('Could not add rule');
      }
    });
  }

  removeBaseRule(rule: any) {
    this.http.post('/api/remove-base-rule', { rule_id: rule.id }).subscribe({
      next: () => this.getBaseRules()
    });
  }
}
