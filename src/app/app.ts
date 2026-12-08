import { Component, inject } from '@angular/core';
import { RouterOutlet, RouterModule } from '@angular/router';
import { OfflineBadgeComponent } from './offline/offline-badge';
import { PlanPromptComponent } from './shared/plan-prompt';
import { UsageService } from './shared/usage';
import { ReportLinkComponent } from './shared/feedback';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterModule, OfflineBadgeComponent, PlanPromptComponent, ReportLinkComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class AppComponent {
  constructor() { inject(UsageService).start(); }
}
