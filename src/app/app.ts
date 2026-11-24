import { Component } from '@angular/core';
import { RouterOutlet, RouterModule } from '@angular/router';
import { OfflineBadgeComponent } from './offline/offline-badge';
import { PlanPromptComponent } from './shared/plan-prompt';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterModule, OfflineBadgeComponent, PlanPromptComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class AppComponent {

}
