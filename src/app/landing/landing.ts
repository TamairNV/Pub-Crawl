import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthService } from '../auth';
import { IconComponent } from '../shared/icon';

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [IconComponent, CommonModule, RouterLink],
  templateUrl: './landing.html',
  styleUrls: ['./landing.css'],
})
export class LandingComponent {
  auth = inject(AuthService);
  get loggedIn() { return !!this.auth.currentUser(); }
}
