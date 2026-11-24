import {Component, inject, signal} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {Router, RouterLink} from '@angular/router';
import { IconComponent } from '../shared/icon';

@Component({
  selector: 'app-create-account',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, IconComponent],
  templateUrl: './create_account.html',
  styleUrl: './login.css'
})
export class CreateAccountComponent {
  http = inject(HttpClient);
  router = inject(Router);

  userName = '';
  userPasskey = '';
  showPw = false;
  userNameTaken = signal('');
  isLoading = false;

  hasNumber() { return /\d/.test(this.userPasskey); }

  createUser() {
    if (this.isLoading) {
      return;
    }
    if (!this.userName.trim() || !this.userPasskey) {
      this.userNameTaken.set('Please enter both a username and a password.');
      return;
    }
    if (this.userPasskey.length < 8 || !this.hasNumber()) {
      this.userNameTaken.set('Your password needs at least 8 characters and a number.');
      return;
    }
    this.isLoading = true;
    this.userNameTaken.set('');

    const newUser = { name: this.userName, passkey: this.userPasskey };

    this.http.post('/api/create-user', newUser)
      .subscribe({
        next: (response: any) => {
          this.isLoading = false;
          console.log(response,response.received)
          if (response.received == "Taken") {
            this.userNameTaken.set('Username is taken. Please try another one.');
          } else {
            this.router.navigate(['/login']).then(r => {});
            console.log('User created successfully!', response);
          }
        },
        error: (err) => {
          this.isLoading = false;
          this.userNameTaken.set(err?.status === 429 ? 'Too many tries. Wait a few minutes.' : (err?.error?.received || 'Could not create the account. Try again.'));
          console.error('Flask request failed:', err);
        }
      });
  }
}
