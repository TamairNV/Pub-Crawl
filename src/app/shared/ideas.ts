import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from './icon';

// Lightbulb "ideas" button: tap it next to a field to pick from ready-made ideas.
// <app-ideas kind="team" (pick)="newTeamName = $event.name"></app-ideas>
// Each idea is { name, detail?, points? }; the caller decides which parts it uses.
export interface Idea { name: string; detail?: string; points?: number }

export const IDEAS: Record<string, { title: string; items: Idea[] }> = {
  crawl: { title: 'Crawl name ideas', items: [
    { name: 'The Great Pint Pilgrimage' }, { name: 'Freshers Fiasco' }, { name: 'Last Orders Legends' }, { name: 'The Twelve Pubs of Christmas' },
    { name: 'Hops & Robbers' }, { name: 'The Wobble Walk' }, { name: 'Ale Trail' }, { name: 'Tour de Pub' }, { name: 'The Big Night Out' },
    { name: 'Stag Do: The Final Round' }, { name: 'Hen Party Pub Dash' }, { name: 'Society Social Crawl' }, { name: 'Pints Before Exams' },
    { name: 'The Quayside Quest' }, { name: 'Round the Town' }, { name: 'One More Round' },
  ]},
  team: { title: 'Team name ideas', items: [
    { name: 'Hop Squad' }, { name: 'Pint Pirates' }, { name: 'Lager Legends' }, { name: 'Stout Hearts' }, { name: 'The Bitter Enders' },
    { name: 'Cider Riders' }, { name: 'Ale Mary' }, { name: 'The Tipsy Tigers' }, { name: 'Brew Crew' }, { name: 'Malt Disney' },
    { name: 'Draught Dodgers' }, { name: 'The Last Round' }, { name: 'Shandy Bandits' }, { name: 'Froth Brothers' },
    { name: 'Barley Legal' }, { name: 'The Pint Sized' }, { name: 'Quiz Team Aguilera' }, { name: 'Sip Happens' },
  ]},
  rule: { title: 'Whole-crawl rule ideas', items: [
    { name: 'Wrong hand', detail: 'Drink with your left hand only. Caught with your right: -1.', points: -1 },
    { name: 'No phones at the bar', detail: 'Caught on your phone while ordering: -1.', points: -1 },
    { name: 'No names', detail: 'Say anyone\'s first name: -1.', points: -1 },
    { name: 'No swearing', detail: 'Every swear word costs your team a point.', points: -1 },
    { name: 'Team photo', detail: 'Team photo at every pub: +2.', points: 2 },
    { name: 'Thumb master', detail: 'One player is thumb master. Last to put a thumb on the table: -1.', points: -1 },
    { name: 'Pointing', detail: 'No pointing with fingers, elbows only. Caught pointing: -1.', points: -1 },
    { name: 'Compliment the staff', detail: 'Get a bar staff member to laugh: +1.', points: 1 },
    { name: 'Theme dress code', detail: 'Everyone in fancy dress all night. Ditch it: -2.', points: -2 },
    { name: 'Buddy system', detail: 'Leave a pub without your buddy: -1.', points: -1 },
  ]},
  challenge: { title: 'Pub challenge ideas', items: [
    { name: 'Song request', detail: 'Get the pub to play your team\'s song: +3.', points: 3 },
    { name: 'Coin toss', detail: 'Land a coin in a pint glass from a metre away: +2.', points: 2 },
    { name: 'Speed round', detail: 'Fastest team to finish a round: +3.', points: 3 },
    { name: 'Accent hour', detail: 'Order in a foreign accent. Break character: -1.', points: -1 },
    { name: 'Stranger selfie', detail: 'Selfie with someone wearing a hat: +2.', points: 2 },
    { name: 'Beer mat flip', detail: 'Flip and catch a stack of 5 beer mats: +2.', points: 2 },
    { name: 'Pub quiz', detail: 'Ref asks 3 questions, a point each.', points: 3 },
    { name: 'Rock paper scissors', detail: 'Beat a stranger at rock paper scissors: +1.', points: 1 },
    { name: 'Silent order', detail: 'Order your drink without speaking: +2.', points: 2 },
    { name: 'Dance off', detail: 'Two players dance off, the room picks the winner: +3.', points: 3 },
    { name: 'Finale', detail: 'Fastest team to finish a round: +3.', points: 3 },
    { name: 'Carol karaoke', detail: 'Sing a whole chorus of a Christmas song together: +3.', points: 3 },
    { name: 'Cracker jokes', detail: 'Worst Christmas cracker joke, ref picks: +2.', points: 2 },
    { name: 'Snowball fight', detail: 'Napkin snowball into a pint glass from 2 metres: +2 a hit.', points: 2 },
  ]},
  wheel: { title: 'Wheel slice ideas', items: [
    { name: 'Jackpot', detail: 'Lucky you!', points: 5 }, { name: 'Double up', detail: 'Win 3 points', points: 3 },
    { name: 'Down a level', detail: 'Lose 2 points', points: -2 }, { name: 'Bankrupt', detail: 'Lose 5 points', points: -5 },
    { name: 'Sing a song', detail: 'Sing a chorus to the pub', points: 2 }, { name: 'Accent round', detail: 'Next round in an accent', points: 1 },
    { name: 'Swap a player', detail: 'Swap one player with another team for a pub', points: 0 },
    { name: 'Truth', detail: 'Answer any question honestly', points: 1 }, { name: 'Free spin', detail: 'Spin again', points: 0 },
    { name: 'Compliment', detail: 'Compliment a stranger', points: 1 }, { name: 'Lucky dip', detail: 'Win 1 point', points: 1 },
  ]},
  award: { title: 'Award ideas', items: [
    { name: 'Legend of the Night', detail: 'Best vibes all crawl' }, { name: 'Messiest', detail: 'You know who you are' },
    { name: 'Best Dressed', detail: 'Outfit of the night' }, { name: 'Best Dancer', detail: 'Moves of the night' },
    { name: 'Lost Soul', detail: 'Most likely to get lost' }, { name: 'Smooth Talker', detail: 'Best chat with strangers' },
    { name: 'Comeback Kid', detail: 'Rallied when it mattered' }, { name: 'Team Player', detail: 'Carried the team' },
    { name: 'Loudest Laugh', detail: 'Heard it from the other pub' }, { name: 'Best Handshake', detail: 'Firm. Memorable.' },
    { name: 'Best Christmas Jumper', detail: 'The jumper of the night' }, { name: 'Grinch of the Night', detail: 'Moaned the most (with love)' },
  ]},
};

@Component({
  selector: 'app-ideas',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
    <button type="button" class="bulb" (click)="toggle($event)" [class.on]="open" [attr.aria-expanded]="open"
            [attr.aria-label]="'Ideas: ' + (set?.title || '')" title="Need an idea?">
      <app-icon name="bulb"></app-icon><span *ngIf="label">{{ label }}</span>
    </button>
    <div class="sheet-backdrop" *ngIf="open" (click)="open = false">
      <div class="sheet" (click)="$event.stopPropagation()" role="dialog" [attr.aria-label]="set?.title">
        <div class="sheet-head">
          <h3><app-icon name="bulb"></app-icon> {{ set?.title }}</h3>
          <button type="button" class="x" (click)="open = false" aria-label="Close"><app-icon name="cross"></app-icon></button>
        </div>
        <p class="hint">Tap one to use it. You can edit it after.</p>
        <div class="list">
          <button type="button" *ngFor="let i of shown" class="idea" (click)="choose(i)">
            <strong>{{ i.name }}</strong>
            <small *ngIf="i.detail">{{ i.detail }}</small>
            <span class="pts" *ngIf="i.points !== undefined && showPoints" [class.neg]="i.points < 0">{{ i.points > 0 ? '+' : '' }}{{ i.points }}</span>
          </button>
        </div>
        <button type="button" class="more" (click)="shuffle()"><app-icon name="shuffle"></app-icon> Show me others</button>
      </div>
    </div>
  `,
  styles: [`
    :host { display: inline-flex; }
    .bulb { display: inline-flex; align-items: center; justify-content: center; gap: .35rem; min-width: 46px; min-height: 46px; padding: 0 .55rem;
      border: 3px solid #111827; border-radius: 12px; background: #fef08a; color: #111827; font-weight: 900; font-family: inherit;
      font-size: 1rem; box-shadow: 3px 3px 0 #111827; cursor: pointer; --icon-size: 1.45rem; touch-action: manipulation; flex: none; }
    .bulb:active, .bulb.on { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827; background: #fde047; }
    .sheet-backdrop { position: fixed; inset: 0; background: rgba(17, 24, 39, .6); z-index: 1000; display: flex; align-items: flex-end;
      justify-content: center; }
    .sheet { width: 100%; max-width: 560px; max-height: 82vh; display: flex; flex-direction: column; background: #f0f8ff; color: #111827;
      border: 4px solid #111827; border-bottom: 0; border-radius: 22px 22px 0 0; padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom));
      box-sizing: border-box; animation: up .22s ease-out; font-family: "Nunito", sans-serif; text-align: left; }
    @media (min-width: 700px) { .sheet-backdrop { align-items: center; } .sheet { border-radius: 22px; border-bottom: 4px solid #111827; box-shadow: 8px 8px 0 #fbbf24; } }
    .sheet-head { display: flex; align-items: center; justify-content: space-between; gap: .6rem; }
    h3 { margin: 0; font-size: 1.35rem; font-weight: 900; text-transform: uppercase; display: flex; align-items: center; gap: .4rem; }
    .x { width: 44px; height: 44px; border: 3px solid #111827; border-radius: 12px; background: #fff; cursor: pointer; --icon-size: 1.3rem; color: #111827; }
    .hint { margin: .3rem 0 .8rem; font-weight: 700; color: #4b5563; }
    .list { overflow-y: auto; display: flex; flex-direction: column; gap: .55rem; padding: 2px 6px 8px 2px; }
    .idea { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: .1rem; width: 100%; text-align: left;
      min-height: 56px; padding: .6rem 3.6rem .6rem .9rem; background: #fff; border: 3px solid #111827; border-radius: 14px;
      font-family: inherit; color: #111827; cursor: pointer; box-shadow: 3px 3px 0 #111827; }
    .idea:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #111827; background: #fef3c7; }
    .idea strong { font-size: 1.1rem; font-weight: 900; }
    .idea small { font-size: .95rem; font-weight: 700; color: #4b5563; }
    .pts { position: absolute; right: .7rem; top: 50%; transform: translateY(-50%); font-weight: 900; font-size: 1.05rem; background: #bbf7d0;
      border: 2px solid #111827; border-radius: 999px; padding: .1rem .55rem; }
    .pts.neg { background: #fecaca; }
    .more { margin-top: .6rem; min-height: 52px; border: 3px solid #111827; border-radius: 14px; background: #bfdbfe; font-weight: 900;
      font-size: 1.1rem; font-family: inherit; color: #111827; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      gap: .45rem; box-shadow: 3px 3px 0 #111827; }
    @keyframes up { from { transform: translateY(40%); opacity: 0; } }
  `]
})
export class IdeasComponent {
  @Input({ required: true }) kind!: string;
  @Input() label = '';
  @Input() showPoints = true;
  /** Names already used, so they aren't offered again. */
  @Input() exclude: string[] = [];
  @Output() pick = new EventEmitter<Idea>();

  open = false;
  shown: Idea[] = [];
  private offset = 0;
  private readonly page = 6;

  get set() { return IDEAS[this.kind]; }

  toggle(ev: Event) {
    ev.preventDefault();
    this.open = !this.open;
    if (this.open) { this.offset = Math.floor(Math.random() * 100); this.fill(); }
  }

  shuffle() { this.offset += this.page; this.fill(); }

  private fill() {
    const used = new Set((this.exclude || []).map(x => x.trim().toLowerCase()));
    const all = (this.set?.items || []).filter(i => !used.has(i.name.toLowerCase()));
    if (!all.length) { this.shown = []; return; }
    const out: Idea[] = [];
    for (let k = 0; k < Math.min(this.page, all.length); k++) out.push(all[(this.offset + k) % all.length]);
    this.shown = out;
  }

  choose(i: Idea) { this.pick.emit(i); this.open = false; }
}
