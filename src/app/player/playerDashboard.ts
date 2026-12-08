import {Component, inject, OnInit, signal,ChangeDetectorRef} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {Router, RouterLink} from '@angular/router';
import {AuthService} from '../auth';

import { ActivatedRoute } from '@angular/router';
import { ClaimAccountComponent } from '../shared/claim-account';


@Component({
  selector: 'app-ref',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ClaimAccountComponent],
  templateUrl: './playerDashboard.html',
  styleUrl: './playerDashboard.css'
})



export class PlayerDashboard implements OnInit {

  http = inject(HttpClient);
  router = inject(Router);
  authService = inject(AuthService);


  currentUser: any;
  constructor(private route: ActivatedRoute,private cdr: ChangeDetectorRef) {}
  ngOnInit() {
    this.currentUser = this.authService.getSession()();
    this.getUserEvents();
    this.http.get('/api/me').subscribe({
      next: (response: any) => {
        if (response.status == 'success' && this.currentUser) {
          this.authService.setSession({...this.currentUser, role: response.received.role});
          this.currentUser = this.authService.getSession()();
          this.cdr.detectChanges();
        }
      }
    })

  }
  events : any = []

  /** A guest has no password: logging out loses their crawl on this phone, so check first (#42). */
  logout() {
    if (this.authService.currentUser()?.role === 'guest' &&
        !confirm("You're playing as a guest, with no password. If you log out you can't get back into your crawl on this phone.\n\nLog out anyway? (Tap Cancel, then 'Playing as a guest' to make an account.)")) return;
    this.router.navigate(['/login']);
  }

  getUserEvents(){
    this.http.post('/api/get-user-events', {}).subscribe({
      next: (response: any) => {
        if (response.received == "failed") {
          console.log("got events error");
        }else{
          console.log("events given ",response.received)
          this.events = response.received
          this.cdr.detectChanges();
        }
      }
    })
  }



}
