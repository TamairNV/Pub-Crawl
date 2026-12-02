import { Component, computed, inject } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { OfflineService } from './offline.service';

@Component({
  selector: 'app-offline-badge',
  standalone: true,
  imports: [CommonModule, DatePipe],
  // A status strip along the bottom edge (was a pill floating over the middle of the content), plus a spacer
  // the same height so the end of every page scrolls clear of it.
  template: `
    <ng-container *ngIf="show()">
      <div class="spacer" aria-hidden="true"></div>
      <button type="button" class="offline-bar" [class.ok]="off.online()" (click)="off.flush()" role="status">
        <ng-container *ngIf="!off.online(); else syncing">
          <strong>No signal</strong>
          <span>{{ detail() }}<ng-container *ngIf="off.lastLive()"> · {{ off.lastLive() | date:'HH:mm' }}</ng-container></span>
        </ng-container>
        <ng-template #syncing><strong>Sending {{ off.pending() }}…</strong></ng-template>
      </button>
    </ng-container>
  `,
  styles: [`
    .spacer { height: calc(56px + env(safe-area-inset-bottom)); }
    .offline-bar {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 1000; min-height: 52px;
      padding: .5rem 1rem calc(.5rem + env(safe-area-inset-bottom));
      display: flex; align-items: center; justify-content: center; gap: .6rem; flex-wrap: wrap;
      background: #ef4444; color: #fff; border: none; border-top: 3px solid #111827;
      font: 800 1rem "Nunito", system-ui, sans-serif; cursor: pointer; text-align: center;
    }
    .offline-bar strong { font-weight: 900; letter-spacing: .04em; text-transform: uppercase; }
    .offline-bar.ok { background: #fbbf24; color: #111827; }
  `],
})
export class OfflineBadgeComponent {
  off = inject(OfflineService);
  show = computed(() => !this.off.online() || this.off.pending() > 0);
  detail = computed(() => this.off.pending() ? `${this.off.pending()} saved, sent when you're back` : 'showing what we had');
}
