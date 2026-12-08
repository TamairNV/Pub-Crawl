import { Routes } from '@angular/router';
import {CreateAccountComponent} from './account/create_account'
import {LoginComponent} from './account/login';
import {JoinComponent} from './join/join';
import {LandingComponent} from './landing/landing';

// The join link is the first thing most phones open, often on bad signal: only the small entry pages (join, login,
// sign-up, landing) are in the first download; Ref Mode, the player screen and photos load when they're opened.
export const routes: Routes = [
  { path: 'create-account', component: CreateAccountComponent }, // Home/Login page
  { path: 'admin-dashboard', loadComponent: () => import('./admin/dashboard').then(m => m.AdminDashboardComponent) }, // Where they go after create_account
  { path: 'admin-restore', loadComponent: () => import('./admin/restore').then(m => m.RestoreCrawlsComponent) },
  { path: 'login', component: LoginComponent },
  { path: 'join/:token', component: JoinComponent },
  { path: 'try/:code', loadComponent: () => import('./try/try').then(m => m.TryComponent) }, // society invite link with a free code
  { path: 'new-crawl', loadComponent: () => import('./wizard/wizard').then(m => m.NewCrawlWizardComponent) },
  { path: 'reveal/:id', loadComponent: () => import('./reveal/reveal').then(m => m.TeamRevealComponent) },
  { path: 'admin-insights', loadComponent: () => import('./admin/insights').then(m => m.InsightsComponent) },
  { path: 'admin-codes', loadComponent: () => import('./admin-codes/admin-codes').then(m => m.AdminCodesComponent) },
  { path: 'recap/:id', loadComponent: () => import('./recap/recap').then(m => m.RecapComponent) },
  { path: '', component: LandingComponent, pathMatch: 'full' },
  { path: 'terms', loadComponent: () => import('./legal/terms').then(m => m.TermsComponent) },
  { path: 'privacy', loadComponent: () => import('./legal/privacy').then(m => m.PrivacyComponent) },
  { path: 'event-details/:id', loadComponent: () => import('./admin/event-details').then(m => m.EventDetailsComponent) },
  { path: 'ref/:id', loadComponent: () => import('./admin/ref').then(m => m.RefComponent) },
  { path: 'player-dashboard', loadComponent: () => import('./player/playerDashboard').then(m => m.PlayerDashboard) },
  { path: 'event-play/:id', loadComponent: () => import('./player/eventPlay').then(m => m.EventPlay) },
  { path: 'map-view/:id', loadComponent: () => import('./photos/gallery').then(m => m.GalleryComponent) },
  { path: 'plan/:id', loadComponent: () => import('./plan/plan-doc').then(m => m.PlanDocComponent) },
  { path: 'upload/:id', loadComponent: () => import('./photos/gallery').then(m => m.GalleryComponent) },
  { path: '**', redirectTo: '/login' }
];
