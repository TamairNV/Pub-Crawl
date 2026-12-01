import {Component, inject, signal} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import { safeNext } from '../shared/pending-code';
import { IconComponent } from '../shared/icon';
import {AuthService, UserProfile} from '../auth';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, IconComponent],
  templateUrl: './login.html',
  styleUrl: './login.css'
})
export class LoginComponent {
  http = inject(HttpClient);
  authService = inject(AuthService);
  router = inject(Router);
  route = inject(ActivatedRoute);
  /** Where to go after logging in (e.g. /new-crawl from an invite link); same-site paths only */
  next = safeNext(this.route.snapshot.queryParamMap.get('next'));

  userName = '';
  userPasskey = '';
  showPw = false;
  incorrect_login = signal('');
  isLoading = false;


  createUser() {
    if (this.isLoading) {
      return;
    }
    this.isLoading = true;
    this.incorrect_login.set('');

    const login_data = { name: this.userName, passkey: this.userPasskey };

    this.http.post('/api/login-user', login_data)
      .subscribe({
        next: (response: any) => {
          this.isLoading = false;
          console.log(response,response.received)
          if (response.received == "Wrong") {
            this.incorrect_login.set('Incorrect Login Information');
          } else {

            const profile: UserProfile = {
              id: response.received.id,
              name: this.userName,
              role: response.received.role
            };
            console.log(profile)
            this.authService.setSession(profile);
            if (this.next) {
              this.router.navigateByUrl(this.next).then(r => {});
            } else if(response.received.role == 'player'){
              this.router.navigate(['/player-dashboard']).then(r => {});
            }else{
              this.router.navigate(['/admin-dashboard']).then(r => {
              });
            }


            console.log('User Login successfully!', response);
          }
        },
        error: (err) => {
          this.isLoading = false;
          this.incorrect_login.set('Incorrect Login Information');
          console.error('Flask request failed:', err);
        }
      });
  }
}
