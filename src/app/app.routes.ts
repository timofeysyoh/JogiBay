import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    redirectTo: 'analysis',
    pathMatch: 'full',
  },
  {
    path: 'analysis',
    loadComponent: () =>
      import('./features/analysis/analysis-page.component').then((module) => module.AnalysisPageComponent),
  },
  {
    path: 'portfolio',
    loadComponent: () =>
      import('./features/portfolio/portfolio-page.component').then((module) => module.PortfolioPageComponent),
  },
  {
    path: '**',
    redirectTo: 'analysis',
  },
];
