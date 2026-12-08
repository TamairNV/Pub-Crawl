import { Component, inject, OnInit, OnDestroy, ChangeDetectorRef, ViewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { AuthService } from '../auth';
import { PlayerMiniEventsComponent } from './player-mini-events';
import { EventAward, MiniWheel, PlayerTask } from '../shared/mini-events.types';
import { IconComponent } from '../shared/icon';
import { ClaimAccountComponent } from '../shared/claim-account';
import { PubGolfComponent } from '../shared/pub-golf';
import { WelfareComponent } from '../shared/welfare';
import { RouteMakerComponent } from '../shared/route-maker';
import { HuntComponent } from '../shared/hunt';
import { NotifyComponent } from '../shared/notify';
import { HuntRouteComponent } from '../shared/hunt-route';
import { LobbyComponent } from '../shared/lobby';


@Component({
  selector: 'app-ref',
  standalone: true,
  imports: [IconComponent, CommonModule, FormsModule, RouterLink, PlayerMiniEventsComponent, ClaimAccountComponent, PubGolfComponent, WelfareComponent, RouteMakerComponent, HuntComponent, NotifyComponent, HuntRouteComponent, LobbyComponent],
  templateUrl: './eventPlay.html',
  styleUrl: './eventPlay.css'
})



export class EventPlay implements OnInit, OnDestroy {

  http = inject(HttpClient);
  router = inject(Router);
  authService = inject(AuthService);


  currentUser: any;
  protected currentEventID: string | null | undefined;
  constructor(private route: ActivatedRoute,private cdr: ChangeDetectorRef) {}
  eventLoaded = false;
  pointsLoaded = false;

  teamAdjustments: any[] = [];
  wheels: MiniWheel[] = [];
  myTasks: PlayerTask[] = [];
  awards: EventAward[] = [];
  awardsSettings = { voting_open: true, results_visible: false };
  awardsVotes: any = { my_votes: {}, tally: {} };

  ngOnInit() {
    this.currentUser = this.authService.getSession()();

    this.route.paramMap.subscribe(params => {
      this.currentEventID = params.get('id');
      console.log('Loaded event with ID:', this.currentEventID);

      // Now that we HAVE the ID, fetch the data!
      this.getEventDetails();
      this.loadFeatures();
      this.loadMyRole(); clearInterval(this.roleTimer); this.roleTimer = setInterval(() => this.loadMyRole(), 20000);
      this.getPoints();
      this.getBaseRules();
      this.getLocationRules();
      this.startLocationPolling();
    });
  }
  checkAndBuildLeaderboard() {
    if (this.eventLoaded && this.pointsLoaded) {
      this.generateLeaderboard();
      this.cdr.detectChanges(); // Update the screen once everything is ready
    }
  }

  userDetails : any = []
  teams : any = []
  societyName = '';
  photosOn = true;
  golfOn = false;
  welfareOn = false;
  huntOn = false;
  isHuntGame = false;
  /** False while the crawl waits in the lobby (the lobby card shows instead of the route and current pub). */
  crawlStarted = true;
  /** True once the ref ends the night: the lobby's 'That's a wrap' card replaces the live pub sections. */
  crawlEnded = false;
  /** On the last pub of a started crawl (hunts show the link all game: teams finish at different times). */
  atLastPub(): boolean {
    if (!this.crawlStarted || this.isHuntGame || !this.currentStop || !this.locationsRules.length) return false;
    return this.currentStop.order_index >= Math.max(...this.locationsRules.map((l: any) => l.order_index || 0));
  }
  @ViewChild(HuntRouteComponent) huntRouteCmp?: HuntRouteComponent;
  @ViewChild(HuntComponent) huntCmp?: HuntComponent;
  /** The leader pressed Start and the countdown ended: show the first riddles and missions now, not on the next poll. */
  onStarted() {
    this.crawlStarted = true;
    this.cdr.detectChanges();
    // teamless players were just put in teams, so reload the teams and leaderboard too
    setTimeout(() => { this.huntRouteCmp?.load(); this.huntCmp?.load(); this.loadLiveState(); this.getEventDetails(); this.getPoints(); });
  }
  /** Every switch from Crawl Setup (missing = on, for crawls made before switches existed). */
  feat: Record<string, boolean> = {};
  on(k: string) { return this.feat[k] !== false; }

  loadFeatures() {
    this.http.post('/api/event-features', { event_id: this.currentEventID }).subscribe({
      next: (res: any) => { if (res.status === 'success') { this.photosOn = !!res.received?.photos; this.golfOn = !!res.received?.pub_golf; this.welfareOn = !!res.received?.welfare; this.huntOn = !!res.received?.hunt; this.isHuntGame = res.received?._game_type === 'hunt'; this.feat = res.received || {}; this.cdr.detectChanges(); } },
      error: () => {}
    });
  }

  getEventDetails(){
    console.log(this.currentEventID)
    const event = {event_id : this.currentEventID}
    this.http.post('/api/get-event-details',event).subscribe({
      next: (response: any) => {
        if (response.received == "failed") {
          console.log("event error");
        }else{
          this.userDetails = response.received.users
          this.teams = response.received.teams
          this.societyName = response.received.event?.society_name || '';
          this.eventLoaded = true;
          this.syncPointsToUsers();
          console.log("Event got",response.received)}
          this.checkAndBuildLeaderboard();

          this.cdr.detectChanges();

      }
    })
  }

  points  : any = []
  getPoints(){
    const data = {event_id : this.currentEventID}
    this.http.post('/api/get-user-points',data).subscribe({
      next: (response: any) => {
        if (response.received == "failed") {
          console.log("got points error");
        }else{
          console.log("points got ",response.received)
          this.points = response.received || [];
          this.syncPointsToUsers();

          console.log(this.userDetails)
          this.pointsLoaded = true;
          this.checkAndBuildLeaderboard();
          this.cdr.detectChanges();
        }
      }
    })
  }

  private syncPointsToUsers() {
    if (!Array.isArray(this.userDetails) || !Array.isArray(this.points)) return;
    for (let i = 0; i < this.userDetails.length; i++) {
      let total = 0;
      for (let j = 0; j < this.points.length; j++) {
        if (this.points[j].userID == this.userDetails[i].userID) {
          total = this.points[j].total_points;
          break;
        }
      }
      this.userDetails[i].points = total;
    }
  }
  leaderboardData: any[] = [];

  myTeamId(): string | null {
    const me = (this.userDetails || []).find((u: any) => u.userID === this.currentUser?.id);
    return me ? me.teamID : null;
  }

  /** Teams on the same points share a place (at the start everyone is joint 1st, not '#4'). */
  teamRank(team: any) { return this.leaderboardData.filter(t => (t.totalPoints || 0) > (team.totalPoints || 0)).length + 1; }

  myTeam() {
    const id = this.myTeamId();
    const i = this.leaderboardData.findIndex(t => t.teamID === id);
    if (i < 0) return null;
    const team = this.leaderboardData[i];
    const me = team.members.find((m: any) => m.userID === this.currentUser?.id);
    return { rank: this.teamRank(team), team, mePoints: me ? me.points : 0 };
  }

  scrollToStop() {
    document.getElementById('current-stop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  generateLeaderboard() {
    this.leaderboardData = this.teams.map((team: any) => {

      const teamMembers = this.userDetails.filter((user: any) => user.teamID === team.id);
      const mappedMembers = teamMembers.map((m: any) => {
        const scoreRecord = this.points.find((p: any) => p.userID === m.userID);

        const pts = scoreRecord ? (parseInt(scoreRecord.total_points) || 0) : 0;

        return {
          name: m.name,
          userID: m.userID,
          points: pts
        };
      });

      const adjRecord = (this.teamAdjustments || []).find((a: any) => a.team_id === team.id);
      const adjustment = adjRecord ? (parseInt(adjRecord.adjustment) || 0) : 0;
      const totalPoints = mappedMembers.reduce((sum: number, member: any) => sum + member.points, 0) + adjustment;

      return {
        teamID: team.id,
        teamName: team.name,
        colour: team.colour,
        adjustment: adjustment,
        totalPoints: totalPoints,
        members: mappedMembers
      };
    });

    // Most points first (matches the ref's Team Standings)
    this.leaderboardData.sort((a, b) => b.totalPoints - a.totalPoints);
    this.leaderboardData.forEach(t => t.members.sort((x: any, y: any) => y.points - x.points));

    console.log("Final Leaderboard:", this.leaderboardData);
  }


  // ---- Rules & current location ----
  // General rules apply all night; location rules belong to one pub.
  // The ref moves the crawl on, so the current pub, tasks, scores, and awards sync every 4s.
  baseRules: any[] = [];
  locationsRules: any[] = [];
  currentPubId: string | null = null;
  currentStop: { id: string; pubName: string; order_index: number; rules: any[] } | null = null;
  private pollTimer: any = null;

  getBaseRules() {
    this.http.post('/api/get-base-rules', {event_id: this.currentEventID}).subscribe({
      next: (response: any) => {
        this.baseRules = Array.isArray(response.received) ? response.received : [];
        this.cdr.detectChanges();
      }
    });
  }

  getLocationRules() {
    this.http.post('/api/get-locations-rules', {event_id: this.currentEventID}).subscribe({
      next: (response: any) => {
        this.locationsRules = Array.isArray(response.received) ? response.received : [];
        this.updateCurrentStop();
      }
    });
  }

  loadLiveState() {
    if (!this.currentEventID) return;
    this.http.post('/api/player-live-state', {event_id: this.currentEventID}).subscribe({
      next: (response: any) => {
        if (response.status !== 'success' || !response.received) return;
        const r = response.received;
        const pubId = r.current_pub_id ?? null;
        if (pubId !== this.currentPubId) {
          this.currentPubId = pubId;
          this.updateCurrentStop();
        }
        this.myTasks = r.my_tasks || [];
        this.wheels = r.wheels || [];
        this.awards = r.awards || [];
        this.awardsSettings = r.awards_settings || { voting_open: true, results_visible: false };
        this.awardsVotes = r.awards_votes || { my_votes: {}, tally: {} };
        this.teamAdjustments = r.team_adjustments || [];
        if (Array.isArray(r.points)) {
          this.points = r.points;
          this.pointsLoaded = true;
          this.syncPointsToUsers();
          this.checkAndBuildLeaderboard();
        }
        this.cdr.detectChanges();
      },
      error: () => {}
    });
  }

  startLocationPolling() {
    this.stopLocationPolling();
    this.loadLiveState();
    this.pollTimer = setInterval(() => this.loadLiveState(), 4000);
  }

  stopLocationPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  ngOnDestroy() {
    this.stopLocationPolling();
    clearInterval(this.roleTimer);
  }

  /** Organiser or co-ref of this crawl? Then the player screen links straight to Ref Mode (a co-ref added mid-crawl
   *  used to have to find it via Events). Checked again every 20 s so a new co-ref sees it without a reload. */
  myRole: 'organiser' | 'ref' | 'player' = 'player';
  private roleTimer: any;
  loadMyRole() {
    this.http.post('/api/get-user-events', {}).subscribe({
      next: (r: any) => {
        const ev = Array.isArray(r?.received) ? r.received.find((e: any) => e.id === this.currentEventID) : null;
        const role = ev?.my_role || 'player';
        if (role !== this.myRole) { this.myRole = role; this.cdr.detectChanges(); }
      },
      error: () => {},
    });
  }

  // locationsRules has one row per rule, so a pub with two rules shows up twice: group them
  updateCurrentStop() {
    if (this.locationsRules.length === 0) {
      this.currentStop = null;
    } else {
      // No stop set yet (or that pub was deleted): show the first pub, same as the ref page starts on
      const known = this.locationsRules.some((l: any) => l.id === this.currentPubId);
      const pubId = known ? this.currentPubId : this.locationsRules[0].id;
      const rows = this.locationsRules.filter((l: any) => l.id === pubId);
      this.currentStop = { id: pubId, pubName: rows[0].pubName, order_index: rows[0].order_index, rules: rows };
    }
    this.cdr.detectChanges();
  }

}
