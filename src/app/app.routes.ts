import { PlanDocComponent } from './plan/plan-doc';
import { GalleryComponent } from './photos/gallery';
import { Routes } from '@angular/router';
import {CreateAccountComponent} from './account/create_account'
import {LoginComponent} from './account/login';
import {AdminDashboardComponent} from './admin/dashboard';
import {RestoreCrawlsComponent} from './admin/restore';
import {EventDetailsComponent} from './admin/event-details';
import {RefComponent} from './admin/ref';
import {PlayerDashboard} from './player/playerDashboard';
import {EventPlay} from './player/eventPlay';
import {JoinComponent} from './join/join';
import {NewCrawlWizardComponent} from './wizard/wizard';
import {TeamRevealComponent} from './reveal/reveal';
import {AdminCodesComponent} from './admin-codes/admin-codes';
import {RecapComponent} from './recap/recap';
import {LandingComponent} from './landing/landing';
import {TermsComponent} from './legal/terms';
import {PrivacyComponent} from './legal/privacy';

export const routes: Routes = [
  { path: 'create-account', component: CreateAccountComponent }, // Home/Login page
  { path: 'admin-dashboard', component: AdminDashboardComponent }, // Where they go after create_account
  { path: 'admin-restore', component: RestoreCrawlsComponent },
  { path: 'login', component: LoginComponent },
  { path: 'join/:token', component: JoinComponent },
  { path: 'new-crawl', component: NewCrawlWizardComponent },
  { path: 'reveal/:id', component: TeamRevealComponent },
  { path: 'admin-codes', component: AdminCodesComponent },
  { path: 'recap/:id', component: RecapComponent },
  { path: '', component: LandingComponent, pathMatch: 'full' },
  { path: 'terms', component: TermsComponent },
  { path: 'privacy', component: PrivacyComponent },
  { path: 'event-details/:id', component: EventDetailsComponent },
  { path: 'ref/:id', component: RefComponent },
  { path: 'player-dashboard', component: PlayerDashboard },
  { path: 'event-play/:id', component: EventPlay },
  { path: 'map-view/:id', component: GalleryComponent },
  { path: 'plan/:id', component: PlanDocComponent },
  { path: 'upload/:id', component: GalleryComponent },
  { path: '**', redirectTo: '/login' }
];
