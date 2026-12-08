import { ApplicationConfig, ErrorHandler, provideBrowserGlobalErrorListeners } from '@angular/core';
import { PreloadAllModules, provideRouter, withPreloading } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { authInterceptor } from './auth.interceptor';
import { offlineInterceptor } from './offline/offline.interceptor';
import { planInterceptor } from './shared/plan-prompt';
import { UsageErrorHandler, usageInterceptor } from './shared/usage';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: ErrorHandler, useClass: UsageErrorHandler },
    // first screen loads light; the rest downloads in the background straight after (and lands in the offline cache)
    provideRouter(routes, withPreloading(PreloadAllModules)),
    provideHttpClient(withInterceptors([usageInterceptor, offlineInterceptor, authInterceptor, planInterceptor]))
  ]
};
