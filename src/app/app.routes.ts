import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    redirectTo: 'home',
    pathMatch: 'full',
  },
  {
    path: 'home',
    loadComponent: () =>
      import('./features/home/home-page.component').then((module) => module.HomePageComponent),
  },
  {
    path: 'analysis',
    loadComponent: () =>
      import('./features/analysis/analysis-page.component').then((module) => module.AnalysisPageComponent),
  },
  {
    path: 'markets',
    loadComponent: () =>
      import('./features/markets/markets-page.component').then((module) => module.MarketsPageComponent),
  },
  {
    path: 'portfolio',
    loadComponent: () =>
      import('./features/portfolio/portfolio-page.component').then((module) => module.PortfolioPageComponent),
  },
  {
    path: 'settings',
    loadComponent: () =>
      import('./features/settings/settings-page.component').then((module) => module.SettingsPageComponent),
  },
  {
    path: '**',
    redirectTo: 'home',
  },
];
