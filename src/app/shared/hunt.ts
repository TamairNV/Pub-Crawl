import { ChangeDetectorRef, Component, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { IconComponent } from './icon';
import { uploadOne } from './upload-one';

// Hunt mode. 'setup': missions + packs. 'player': missions for my team (photo / answer / show the ref) and the
// hunt table. 'ref': judging queue, flash missions, hunt table.
interface Mission { id: string; title: string; description: string | null; kind: 'photo' | 'text' | 'ref'; points: number;
  answers?: string | null; flash_until?: string; flash_open?: boolean; flash_seconds?: number; unlocked?: boolean; pub_id?: string | null; pub?: string | null; scope?: 'flash' | 'bounty' | 'location' | 'side'; claimed_by?: string | null }
interface Sub { id: string; mission_id: string; team: string | null; colour: string | null; by: string; status: string; bonus: number;
  answer: string | null; photo: string | null; thumb: string | null; mine: boolean }
interface HState { game_type?: string; missions: Mission[]; rollout: 'start' | 'pub' | 'manual'; locked_count: number; pubs: { id: string; name: string }[]; my_team: string | null; my_status: Record<string, string>; my_bonus?: Record<string, number>; board: any[]; can_manage: boolean; feed: Sub[]; queue?: Sub[] }

@Component({
  selector: 'app-hunt',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  template: `
  <section class="hunt" *ngIf="s">
    <!-- SETUP -->
    <ng-container *ngIf="mode === 'setup'">
      <h2><span class="badge"><app-icon name="target"></app-icon></span> Hunt missions</h2>
      <p class="hint">Teams complete these during the crawl: a photo, a quiz answer, or something the ref sees. Points go to the team.</p>

    <div class="rollout" *ngIf="s.game_type !== 'hunt'">
      <span class="r-lbl">Missions appear</span>
      <div class="seg">
        <button type="button" [class.on]="s.rollout === 'start'" (click)="setRollout('start')">All at the start</button>
        <button type="button" [class.on]="s.rollout === 'pub'" (click)="setRollout('pub')">A few at each pub</button>
        <button type="button" [class.on]="s.rollout === 'manual'" (click)="setRollout('manual')">When the ref releases them</button>
      </div>
      <small class="r-hint">{{ rolloutHint }}</small>
    </div>
      <div class="packs">
        <button type="button" class="btn-light small" (click)="addPack('pub')"><app-icon name="plus"></app-icon> Pub hunt pack</button>
        <button type="button" class="btn-light small" (click)="addPack('christmas')"><app-icon name="plus"></app-icon> Christmas hunt pack</button>
      </div>
      <div class="m-list">
        <div class="m" *ngFor="let m of s.missions">
          <span class="kind" [class]="m.kind"><app-icon [name]="kindIcon(m.kind)"></app-icon></span>
          <div class="m-txt"><strong>{{ m.title }}</strong><small>{{ kindLabel(m.kind) }} · {{ m.points }} pts<ng-container *ngIf="m.answers"> · answer: {{ m.answers.split('|').join(' / ') }}</ng-container></small></div>
          <span class="tag" *ngIf="s.game_type === 'hunt' && m.scope === 'bounty'">Bounty: first team only</span>
          <select class="pub-sel" *ngIf="(s.rollout === 'pub' || s.game_type === 'hunt') && !m.flash_until && m.scope !== 'bounty'" [ngModel]="m.pub_id || ''" (ngModelChange)="setPub(m, $event)" [name]="'pub-' + m.id" aria-label="Unlocks at">
            <option value="">{{ s.game_type === 'hunt' ? 'Side quest: anywhere, all night' : 'From the start' }}</option>
            <option *ngFor="let p of s.pubs; let i = index" [value]="p.id">{{ s.game_type === 'hunt' ? 'Location task at ' + p.name : 'At pub ' + (i + 1) + ': ' + p.name }}</option>
          </select>
          <span class="tag" *ngIf="s.rollout === 'manual' && !m.unlocked">Hidden until released</span>
          <button type="button" class="x" (click)="del(m)" aria-label="Remove mission"><app-icon name="cross"></app-icon></button>
        </div>
        <p class="hint" *ngIf="!s.missions.length">No missions yet. Add a pack or write your own.</p>
      </div>
      <form class="add" (ngSubmit)="addMission()">
        <div class="kinds">
          <button type="button" *ngFor="let k of kinds" [class.on]="draft.kind === k" (click)="draft.kind = k"><app-icon [name]="kindIcon(k)"></app-icon> {{ kindLabel(k) }}</button>
        </div>
        <input name="t" [(ngModel)]="draft.title" placeholder="Mission (e.g. Team photo with a stranger in a hat)" maxlength="120">
        <input name="a" *ngIf="draft.kind === 'text'" [(ngModel)]="draft.answers" placeholder="Accepted answers, separated by commas" maxlength="400">
        <select name="scope" *ngIf="s.game_type === 'hunt'" [(ngModel)]="draft.scope" aria-label="Where">
          <option value="side">Side quest: anywhere, all night</option>
          <option value="bounty">Bounty: only the first team to do it scores</option>
          <option *ngFor="let p of s.pubs" [value]="p.id">Location task at {{ p.name }}</option>
        </select>
        <div class="add-row">
          <label>Points <input name="p" type="number" min="0" max="50" [(ngModel)]="draft.points"></label>
          <button type="submit" class="btn-go" [disabled]="!draft.title.trim()">Add mission</button>
        </div>
      </form>
      <p class="err" *ngIf="error">{{ error }}</p>
    </ng-container>

    <!-- FLASH banner (players and refs) -->
    <div class="flash" *ngFor="let f of openFlash">
      <app-icon name="bolt"></app-icon>
      <div><small>Flash mission · {{ clock(f) }} left · {{ f.points }} pts</small><strong>{{ f.title }}</strong></div>
      <ng-container *ngIf="mode === 'player' && !done(f)">
        <ng-container *ngTemplateOutlet="act; context: { $implicit: f }"></ng-container>
      </ng-container>
      <span class="st" *ngIf="mode === 'player' && done(f)" [class.wait]="s.my_status[f.id] === 'pending'">{{ statusText(f) }}</span>
      <span class="rej" *ngIf="mode === 'player' && s.my_status[f.id] === 'rejected'">Rejected: try again</span>
    </div>

    <!-- PLAYER -->
    <ng-container *ngIf="mode === 'player'">
      <h2><span class="badge"><app-icon name="target"></app-icon></span> Hunt <small class="score" *ngIf="myScore !== null">your team: {{ myScore }} pts</small></h2>
      <p class="hint" *ngIf="!s.my_team">Join a team to take part.</p>
      <p class="locked-hint" *ngIf="$any(s).waiting && s.locked_count"><app-icon name="lock"></app-icon> {{ s.locked_count }} mission{{ s.locked_count === 1 ? '' : 's' }} waiting for the start.</p>
      <p class="locked-hint" *ngIf="!$any(s).waiting && s.locked_count"><app-icon name="lock"></app-icon> {{ s.locked_count }} more mission{{ s.locked_count === 1 ? '' : 's' }} {{ s.game_type === 'hunt' ? (s.locked_count === 1 ? 'unlocks' : 'unlock') + ' as your team checks in at each pub' : (s.rollout === 'pub' ? 'unlock at later pubs' : 'to come tonight') }}.</p>
      <div class="pop" *ngIf="popMsg" (click)="popMsg = ''"><app-icon name="bolt"></app-icon> {{ popMsg }}</div>
      <div class="m-list">
        <div class="m" *ngFor="let m of regular" [class.done]="done(m)" [class.rejected]="s.my_status[m.id] === 'rejected'">
          <span class="kind" [class]="m.kind"><app-icon [name]="kindIcon(m.kind)"></app-icon></span>
          <div class="m-txt"><strong>{{ m.title }}</strong><small>{{ m.description }}</small>
            <small class="pts">{{ m.points }} pts<ng-container *ngIf="s.game_type === 'hunt'"> · {{ scopeLabel(m) }}</ng-container></small></div>
          <span class="st" *ngIf="done(m)" [class.wait]="s.my_status[m.id] === 'pending'">{{ statusText(m) }}</span>
          <span class="bonus-tag" *ngIf="bonusOf(m)"><app-icon name="star"></app-icon> +{{ bonusOf(m) }} bonus</span>
          <span class="rej" *ngIf="s.my_status[m.id] === 'rejected' && !m.claimed_by"><app-icon name="cross"></app-icon> Rejected by the ref: try again</span>
          <span class="claimed" *ngIf="!done(m) && m.claimed_by">Claimed by {{ m.claimed_by }}</span>
          <ng-container *ngIf="!done(m) && !m.claimed_by && s.my_team"><ng-container *ngTemplateOutlet="act; context: { $implicit: m }"></ng-container></ng-container>
        </div>
      </div>
      <p class="note" *ngIf="note">{{ note }}</p>
    </ng-container>

    <!-- REF -->
    <ng-container *ngIf="mode === 'ref'">
      <h2><span class="badge"><app-icon name="target"></app-icon></span> Hunt</h2>
    <div class="rollout" *ngIf="s.game_type !== 'hunt'">
      <span class="r-lbl">Missions appear</span>
      <div class="seg">
        <button type="button" [class.on]="s.rollout === 'start'" (click)="setRollout('start')">All at the start</button>
        <button type="button" [class.on]="s.rollout === 'pub'" (click)="setRollout('pub')">A few at each pub</button>
        <button type="button" [class.on]="s.rollout === 'manual'" (click)="setRollout('manual')">When the ref releases them</button>
      </div>
      <small class="r-hint">{{ rolloutHint }}</small>
    </div>

      <div class="release" *ngIf="lockedForRef.length">
        <div class="rel-head">
          <strong>{{ lockedForRef.length }} still hidden</strong>
          <button type="button" class="btn-go small" *ngIf="s.rollout === 'manual'" (click)="releaseNext()"><app-icon name="megaphone"></app-icon> Release next</button>
        </div>
        <div class="rel-list">
          <div class="rel" *ngFor="let m of lockedForRef">
            <span>{{ m.title }}<small *ngIf="s.rollout === 'pub' && m.pub"> · unlocks at {{ m.pub }}</small></span>
            <button type="button" class="btn-light small" (click)="releaseOne(m)">Release now</button>
          </div>
        </div>
      </div>
      <form class="flash-form" (ngSubmit)="flash()">
        <input name="ft" [(ngModel)]="flashDraft.title" placeholder="Flash mission (e.g. Photo with a dog)" maxlength="120">
        <select name="fm" [(ngModel)]="flashDraft.minutes"><option [ngValue]="5">5 min</option><option [ngValue]="10">10 min</option><option [ngValue]="20">20 min</option></select>
        <input name="fp" type="number" min="1" max="20" [(ngModel)]="flashDraft.points" aria-label="Points">
        <button type="submit" class="btn-go" [disabled]="!flashDraft.title.trim()"><app-icon name="bolt"></app-icon> Go</button>
      </form>
      <h3 *ngIf="s.queue?.length">To check<span class="q-count" *ngIf="pendingCount"> {{ pendingCount }} waiting</span></h3>
      <div class="queue">
        <div class="q" *ngFor="let q of s.queue" [class.pending]="q.status === 'pending'">
          <img *ngIf="q.thumb" [src]="q.thumb" alt="" (click)="viewing = q.photo">
          <div class="q-txt">
            <strong>{{ missionTitle(q.mission_id) }}</strong>
            <small><span class="dot" [style.background]="q.colour || '#d1d5db'"></span>{{ q.team || 'No team' }} · {{ q.by }}</small>
            <small class="q-pts" *ngIf="q.status === 'pending'">Approve to give {{ missionPoints(q.mission_id) }} pts</small>
            <small class="q-pts ok" *ngIf="q.status === 'approved'"><app-icon name="check"></app-icon> {{ missionPoints(q.mission_id) }} pts given<ng-container *ngIf="q.bonus"> + {{ q.bonus }} bonus</ng-container></small>
          </div>
          <div class="q-btns">
            <button type="button" class="ok-b" *ngIf="q.status === 'pending'" (click)="judgeSub(q, 'approve')" aria-label="Approve"><app-icon name="check"></app-icon></button>
            <button type="button" class="bonus-b" *ngIf="q.status === 'approved'" [class.given]="q.bonus" (click)="judgeSub(q, 'bonus', q.bonus ? 0 : 2)"
              [attr.aria-label]="q.bonus ? 'Take the bonus back' : 'Give a +2 bonus'"><app-icon name="star"></app-icon> {{ q.bonus ? 'Bonus given' : '+2 bonus' }}</button>
            <button type="button" class="no-b" (click)="judgeSub(q, 'reject')" aria-label="Reject"><app-icon name="cross"></app-icon></button>
          </div>
        </div>
        <p class="hint" *ngIf="!s.queue?.length">Nothing to check. Photos and "show the ref" missions land here: approve to give the points, or reject and the team is told to try again.</p>
        <p class="hint" *ngIf="s.queue?.length">Approve gives the mission's points. "+2 bonus" is extra on top, for the best ones.</p>
      </div>
    </ng-container>

    <!-- table (both) -->
    <div class="board" *ngIf="mode !== 'setup' && s.board.length">
      <span *ngFor="let b of s.board; let i = index" class="b-chip" [style.--c]="b.colour">#{{ i + 1 }} {{ b.team }} <b>{{ b.points }}</b></span>
    </div>
  </section>

  <ng-template #act let-m>
    <label class="btn-go small file" *ngIf="m.kind === 'photo'" [class.busy]="busyId === m.id">
      <input type="file" accept="image/*" capture="environment" (change)="sendPhoto(m, $event)" [disabled]="busyId === m.id">
      <app-icon name="camera"></app-icon> {{ busyId === m.id ? progress + '%' : 'Photo' }}
    </label>
    <form class="ans" *ngIf="m.kind === 'text'" (ngSubmit)="sendAnswer(m)">
      <input [name]="'ans-' + m.id" [(ngModel)]="answers[m.id]" placeholder="Answer" maxlength="100">
      <button type="submit" class="btn-go small" [disabled]="!answers[m.id]">Go</button>
    </form>
    <button type="button" class="btn-go small" *ngIf="m.kind === 'ref'" (click)="sendRef(m)">We did it</button>
  </ng-template>

  <div class="viewer" *ngIf="viewing" (click)="viewing = null"><img [src]="viewing" alt=""></div>
  `,
  styles: [`
    :host { display: block; font-family: "Nunito", sans-serif; }
    .hunt { background: #faf5ff; color: #111827; border: 3px solid #111827; border-radius: 16px; box-shadow: 4px 4px 0 #a855f7; padding: 1rem; margin: 0 0 1.5rem; }
    h2 { margin: 0 0 .5rem; font-size: 1.4rem; font-weight: 900; display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
    h3 { margin: .9rem 0 .4rem; font-size: 1rem; font-weight: 900; text-transform: uppercase; }
    .score { font-size: .95rem; color: #7e22ce; }
    .badge { display: inline-grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #e9d5ff; border: 3px solid #111827; --icon-size: 1.3rem; flex: none; }
    .hint { margin: .2rem 0 .6rem; color: #4b5563; font-weight: 700; font-size: .95rem; }
    .packs { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: .7rem; }
    .btn-go, .btn-light { display: inline-flex; align-items: center; justify-content: center; gap: .35rem; min-height: 48px; padding: .35rem .9rem; border: 3px solid #111827;
      border-radius: 12px; font-weight: 900; font-size: 1rem; color: #111827; cursor: pointer; box-shadow: 3px 3px 0 #111827; font-family: inherit; text-decoration: none; }
    .btn-go { background: #fbbf24; } .btn-light { background: #fff; }
    .small { min-height: 42px; font-size: .92rem; padding: .2rem .7rem; }
    .m-list { display: flex; flex-direction: column; gap: .45rem; }
    .m { display: flex; align-items: center; gap: .6rem; background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .5rem .6rem; flex-wrap: wrap; }
    .m.done { background: #f0fdf4; }
    .kind { width: 38px; height: 38px; border-radius: 10px; border: 2px solid #111827; display: grid; place-items: center; --icon-size: 1.2rem; flex: none; }
    .kind.photo { background: #fdba74; } .kind.text { background: #bfdbfe; } .kind.ref { background: #bbf7d0; }
    .m-txt { flex: 1 1 10rem; min-width: 0; } .m-txt strong { display: block; } .m-txt small { display: block; color: #4b5563; font-weight: 700; font-size: .85rem; }
    .m-txt .pts { color: #7e22ce; font-weight: 900; }
    .x { width: 38px; height: 38px; border: 2px solid #111827; border-radius: 10px; background: #fecaca; cursor: pointer; --icon-size: 1rem; }
    .ok { font-weight: 900; color: #15803d; }
    .add { margin-top: .8rem; display: flex; flex-direction: column; gap: .5rem; }
    .kinds { display: flex; gap: .4rem; flex-wrap: wrap; }
    .kinds button { display: inline-flex; align-items: center; gap: .3rem; min-height: 40px; padding: .2rem .7rem; border: 2px solid #111827; border-radius: 999px; background: #fff;
      font-weight: 800; cursor: pointer; font-family: inherit; color: #111827; }
    .kinds button.on { background: #e9d5ff; box-shadow: 2px 2px 0 #111827; }
    input, select { min-height: 46px; padding: .45rem .7rem; border: 2px solid #111827; border-radius: 10px; font-weight: 800; font-size: max(16px, 1rem); font-family: inherit; box-sizing: border-box; }
    .add > input { width: 100%; }
    .add-row { display: flex; align-items: center; gap: .6rem; } .add-row label { display: flex; align-items: center; gap: .4rem; font-weight: 900; }
    .add-row input { width: 5rem; } .add-row .btn-go { margin-left: auto; }
    .file { position: relative; overflow: hidden; } .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
    .ans { display: flex; gap: .4rem; flex: 1 1 100%; } .ans input { flex: 1; min-width: 0; }
    .flash { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; background: #fde047; border: 3px solid #111827; border-radius: 14px; padding: .6rem .7rem;
      margin-bottom: .8rem; --icon-size: 1.6rem; animation: pulse 1.8s ease-in-out infinite; }
    .flash > div { flex: 1 1 10rem; } .flash small { display: block; font-weight: 900; text-transform: uppercase; font-size: .75rem; letter-spacing: .04em; } .flash strong { font-size: 1.15rem; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 6px rgba(253, 224, 71, .35); } }
    .flash-form { display: flex; gap: .4rem; flex-wrap: wrap; }
    .flash-form input:first-child { flex: 1 1 12rem; } .flash-form input[type=number] { width: 4.5rem; }
    .queue { display: flex; flex-direction: column; gap: .45rem; }
    .q { display: flex; align-items: center; gap: .6rem; background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .4rem; }
    .q.pending { background: #fef9c3; }
    .q img { width: 64px; height: 64px; object-fit: cover; border-radius: 8px; border: 2px solid #111827; cursor: zoom-in; }
    .q-txt { flex: 1; min-width: 0; } .q-txt small { display: flex; align-items: center; gap: .3rem; color: #4b5563; font-weight: 700; }
    .dot { width: 10px; height: 10px; border-radius: 50%; border: 2px solid #111827; display: inline-block; }
    .q-btns { display: flex; gap: .3rem; }
    .q-btns button { width: 44px; height: 44px; border: 2px solid #111827; border-radius: 10px; font-weight: 900; cursor: pointer; --icon-size: 1.1rem; color: #111827; }
    .ok-b { background: #bbf7d0; } .no-b { background: #fecaca; }
    .q-btns .bonus-b { width: auto; padding: 0 .6rem; display: inline-flex; align-items: center; gap: .25rem; background: #fde047; white-space: nowrap; --icon-size: 1rem; }
    .q-btns .bonus-b.given { background: #facc15; box-shadow: inset 0 0 0 2px #a16207; }
    .q-pts { display: flex; align-items: center; gap: .25rem; font-weight: 900 !important; color: #7e22ce !important; --icon-size: .9rem; }
    .q-pts.ok { color: #15803d !important; }
    .q-count { margin-left: .4rem; background: #fde047; border: 2px solid #111827; border-radius: 999px; padding: 0 .5rem; font-size: .8rem; }
    .st { font-weight: 900; color: #15803d; } .st.wait { color: #a16207; }
    .bonus-tag { display: inline-flex; align-items: center; gap: .25rem; background: #fde047; border: 2px solid #111827; border-radius: 999px; padding: .1rem .55rem; font-weight: 900; font-size: .9rem; --icon-size: .9rem; }
    .rej { display: inline-flex; align-items: center; gap: .3rem; flex: 1 1 100%; font-weight: 900; color: #b91c1c; --icon-size: .9rem; }
    .m.rejected { background: #fef2f2; border-color: #b91c1c; }
    .board { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .8rem; }
    .b-chip { border: 2px solid #111827; border-left: 8px solid var(--c); border-radius: 999px; padding: .15rem .6rem; background: #fff; font-weight: 800; }
    .note { margin: .5rem 0 0; font-weight: 800; color: #7e22ce; }
    .rollout { margin: .2rem 0 .9rem; } .r-lbl { display: block; font-weight: 900; font-size: .85rem; text-transform: uppercase; color: #6b21a8; margin-bottom: .3rem; }
    .seg { display: flex; flex-wrap: wrap; gap: .35rem; }
    .seg button { flex: 1 1 8rem; min-height: 44px; border: 2px solid #111827; border-radius: 10px; background: #fff; font-weight: 800; font-family: inherit; color: #111827; cursor: pointer; }
    .seg button.on { background: #e9d5ff; box-shadow: 2px 2px 0 #111827; }
    .r-hint { display: block; margin-top: .3rem; color: #4b5563; font-weight: 700; }
    .pub-sel { min-height: 40px; font-size: .9rem; max-width: 100%; flex: 1 1 100%; }
    .claimed { font-weight: 900; color: #6b7280; font-size: .9rem; }
    .tag { font-size: .8rem; font-weight: 900; color: #6b21a8; background: #f3e8ff; border: 2px dashed #6b21a8; border-radius: 999px; padding: .1rem .55rem; }
    .release { background: #fff; border: 2px solid #111827; border-radius: 12px; padding: .6rem; margin-bottom: .8rem; }
    .rel-head { display: flex; align-items: center; justify-content: space-between; gap: .5rem; margin-bottom: .4rem; }
    .rel-list { display: flex; flex-direction: column; gap: .35rem; max-height: 220px; overflow-y: auto; }
    .rel { display: flex; align-items: center; justify-content: space-between; gap: .5rem; font-weight: 800; }
    .rel small { color: #6b7280; font-weight: 700; }
    .locked-hint { display: flex; align-items: center; gap: .35rem; font-weight: 800; color: #6b21a8; margin: .2rem 0 .6rem; --icon-size: 1rem; }
    .pop { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 90; background: #fde047; color: #111827; border: 3px solid #111827;
      border-radius: 14px; padding: .7rem 1rem; font-weight: 900; box-shadow: 4px 4px 0 #111827; display: flex; gap: .5rem; align-items: center;
      max-width: calc(100% - 32px); animation: drop .3s ease-out; --icon-size: 1.3rem; }
    @keyframes drop { from { transform: translate(-50%, -30px); opacity: 0; } } .err { color: #b91c1c; font-weight: 800; }
    .viewer { position: fixed; inset: 0; z-index: 80; background: rgba(0,0,0,.9); display: grid; place-items: center; padding: 1rem; }
    .viewer img { max-width: 100%; max-height: 100%; border-radius: 8px; }
    /* Press-in like every other chunky button */
    button:not(:disabled), a.btn-go, a.btn-light { transition: transform .08s ease, box-shadow .08s ease; }
    button:not(:disabled):active, a.btn-go:active, a.btn-light:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827 !important; }
  `]
})
export class HuntComponent implements OnInit, OnDestroy {
  @Input({ required: true }) eventId!: string;
  @Input() mode: 'setup' | 'player' | 'ref' = 'player';

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  s: HState | null = null;
  kinds: Mission['kind'][] = ['photo', 'text', 'ref'];
  draft = { kind: 'photo' as Mission['kind'], title: '', answers: '', points: 2, scope: 'side' };
  flashDraft = { title: '', minutes: 10, points: 5 };
  answers: Record<string, string> = {};
  busyId: string | null = null;
  progress = 0;
  note = '';
  error = '';
  viewing: string | null = null;
  popMsg = '';
  private seen: Set<string> | null = null;
  private lastStatus: Record<string, string> | null = null;
  private lastBonus: Record<string, number> = {};

  get lockedForRef() { return (this.s?.missions || []).filter(m => m.unlocked === false); }
  get rolloutHint() {
    switch (this.s?.rollout) {
      case 'pub': return 'Each mission unlocks when the ref moves to its pub. Everyone gets a notification.';
      case 'manual': return 'Missions stay hidden until you release them from Ref Mode, one at a time or in a burst.';
      default: return 'Teams see every mission from the start and do them in any order.';
    }
  }
  private timer: any;
  private tick: any;
  private loadedAt = Date.now();

  get regular() { return (this.s?.missions || []).filter(m => !m.flash_until); }
  get openFlash() { return (this.s?.missions || []).filter(m => m.flash_until && m.flash_open && this.left(m) > 0); }
  get pendingCount() { return (this.s?.queue || []).filter(q => q.status === 'pending').length; }
  bonusOf(m: Mission) { return this.s?.my_bonus?.[m.id] || 0; }
  missionPoints(id: string) { return this.s?.missions.find(m => m.id === id)?.points ?? 0; }
  get myScore() { const b = this.s?.board.find(x => x.team_id === this.s?.my_team); return this.s?.my_team ? (b?.points ?? 0) : null; }

  // The route card fires 'crawlr:hunt-changed' after a check-in / solve, so location tasks show at once
  // instead of on the next poll. Coming back to the app reloads too.
  private poke = () => { if (!this.busyId) this.load(); };
  private onVisible = () => { if (document.visibilityState === 'visible') this.poke(); };

  ngOnInit() {
    this.load();
    if (this.mode !== 'setup') {
      this.timer = setInterval(() => { if (!this.busyId) this.load(); }, 8000);
      this.tick = setInterval(() => { if (this.openFlash.length) this.cdr.detectChanges(); }, 1000);
      window.addEventListener('crawlr:hunt-changed', this.poke);
      document.addEventListener('visibilitychange', this.onVisible);
    }
  }
  ngOnDestroy() {
    clearInterval(this.timer); clearInterval(this.tick);
    window.removeEventListener('crawlr:hunt-changed', this.poke);
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  load() {
    this.http.post<any>('/api/hunt/state', { event_id: this.eventId }).subscribe({
      next: (r) => {
        this.s = r.received; this.loadedAt = Date.now();
        this.announceNew();
        this.cdr.detectChanges();
      }, error: () => {},
    });
  }

  /** Player screen: pop up (and buzz) when missions appear while the app is open. */
  private announceNew() {
    if (this.mode !== 'player' || !this.s) return;
    const ids = new Set(this.s.missions.map(m => m.id));
    if (this.seen) {
      const fresh = this.s.missions.filter(m => !this.seen!.has(m.id));
      if (fresh.length) {
        const f = fresh.find(m => m.flash_until);
        this.popMsg = f ? `Flash mission: ${f.title}` : (fresh.length === 1 ? `New mission: ${fresh[0].title}` : `${fresh.length} new missions`);
        try { navigator.vibrate?.([80, 40, 80]); } catch { /* not supported */ }
        setTimeout(() => { this.popMsg = ''; this.cdr.detectChanges(); }, 6000);
      }
    }
    this.seen = ids;
    // The ref judged one of ours since the last load: say so.
    const st = this.s.my_status || {}, bn = this.s.my_bonus || {};
    if (this.lastStatus) {
      const title = (id: string) => this.s!.missions.find(m => m.id === id)?.title || 'that mission';
      for (const id of Object.keys(st)) {
        const was = this.lastStatus[id];
        if (was === 'pending' && st[id] === 'rejected') this.pop(`Rejected: ${title(id)}. Try again!`);
        else if (was === 'pending' && st[id] === 'approved') this.pop(`Approved: ${title(id)}! +${this.missionPoints(id)} pts`);
        if ((bn[id] || 0) > (this.lastBonus[id] || 0)) this.pop(`Bonus! +${bn[id]} pts for ${title(id)}`);
      }
    }
    this.lastStatus = { ...st }; this.lastBonus = { ...bn };
  }

  private pop(msg: string) {
    this.popMsg = msg;
    try { navigator.vibrate?.([80, 40, 80]); } catch { /* not supported */ }
    setTimeout(() => { if (this.popMsg === msg) { this.popMsg = ''; this.cdr.detectChanges(); } }, 6000);
  }

  setRollout(r: string) {
    this.http.post('/api/hunt/settings', { event_id: this.eventId, rollout: r }).subscribe({ next: () => this.load() });
  }
  setPub(m: Mission, pubId: string) {
    this.http.post('/api/hunt/set-pub', { event_id: this.eventId, mission_id: m.id, pub_id: pubId || null }).subscribe({ next: () => this.load() });
  }
  releaseNext() {
    this.http.post('/api/hunt/release', { event_id: this.eventId, next: true }).subscribe({ next: () => this.load() });
  }
  releaseOne(m: Mission) {
    this.http.post('/api/hunt/release', { event_id: this.eventId, mission_id: m.id }).subscribe({ next: () => this.load() });
  }

  scopeLabel(m: Mission) {
    return m.scope === 'bounty' ? 'Bounty: first team only' : m.scope === 'location' ? `At ${m.pub}` : m.scope === 'flash' ? 'Flash' : 'Anywhere';
  }

  kindIcon(k: string) { return k === 'photo' ? 'camera' : k === 'text' ? 'note' : 'whistle'; }
  kindLabel(k: string) { return k === 'photo' ? 'Photo' : k === 'text' ? 'Answer' : 'Show the ref'; }
  missionTitle(id: string) { return this.s?.missions.find(m => m.id === id)?.title || 'Mission'; }
  done(m: Mission) { const st = this.s?.my_status[m.id]; return st === 'approved' || st === 'pending'; }
  statusText(m: Mission) { return this.s?.my_status[m.id] === 'pending' ? 'Waiting for the ref' : `Done +${m.points}`; }
  left(m: Mission) { return Math.max(0, (m.flash_seconds || 0) - Math.floor((Date.now() - this.loadedAt) / 1000)); }
  clock(m: Mission) { const s = this.left(m); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

  // setup
  addPack(pack: string) {
    this.http.post<any>('/api/hunt/add-pack', { event_id: this.eventId, pack }).subscribe({ next: () => this.load() });
  }
  addMission() {
    this.error = '';
    const { scope, ...d } = this.draft;
    const extra = this.s?.game_type === 'hunt' ? { first_only: scope === 'bounty', pub_id: scope !== 'side' && scope !== 'bounty' ? scope : null } : {};
    this.http.post<any>('/api/hunt/mission', { event_id: this.eventId, ...d, ...extra }).subscribe({
      next: () => { this.draft = { ...this.draft, title: '', answers: '' }; this.load(); },
      error: (e) => { this.error = e?.error?.received || "Couldn't add that mission."; this.cdr.detectChanges(); },
    });
  }
  del(m: Mission) {
    if (!confirm(`Remove "${m.title}"? Points teams got for it are taken back.`)) return;
    this.http.post('/api/hunt/mission', { event_id: this.eventId, id: m.id, delete: true }).subscribe({ next: () => this.load() });
  }

  // ref
  flash() {
    this.http.post('/api/hunt/mission', { event_id: this.eventId, title: this.flashDraft.title, kind: 'photo',
      points: this.flashDraft.points, flash_minutes: this.flashDraft.minutes }).subscribe({
      next: () => { this.flashDraft.title = ''; this.load(); },
    });
  }
  judgeSub(q: Sub, action: 'approve' | 'reject' | 'bonus', bonus = 2) {
    this.http.post('/api/hunt/judge', { submission_id: q.id, action, bonus }).subscribe({
      next: () => this.load(),
      error: (e) => { alert(e?.error?.received || "Couldn't do that."); this.load(); },
    });
  }

  // player
  async sendPhoto(m: Mission, ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    this.busyId = m.id; this.progress = 0; this.note = '';
    try {
      await uploadOne(this.http, this.eventId, file, { hunt_mission_id: m.id }, p => { this.progress = p; this.cdr.detectChanges(); });
      this.note = `Sent! The ref checks it, then your team gets +${m.points}.`;
    } catch (e: any) {
      this.note = e?.error?.received || e?.message || "Couldn't send that photo.";
    }
    this.busyId = null; this.load();
  }
  sendAnswer(m: Mission) {
    this.http.post<any>('/api/hunt/submit', { event_id: this.eventId, mission_id: m.id, answer: this.answers[m.id] }).subscribe({
      next: (r) => { this.note = r.received.correct ? `Right! +${m.points}.` : 'Not quite. Try again.'; this.answers[m.id] = ''; this.load(); },
      error: (e) => { this.note = e?.error?.received || "Couldn't send that."; this.cdr.detectChanges(); },
    });
  }
  sendRef(m: Mission) {
    this.http.post<any>('/api/hunt/submit', { event_id: this.eventId, mission_id: m.id }).subscribe({
      next: () => { this.note = 'Sent to the ref to check.'; this.load(); },
      error: (e) => { this.note = e?.error?.received || "Couldn't send that."; this.cdr.detectChanges(); },
    });
  }
}
