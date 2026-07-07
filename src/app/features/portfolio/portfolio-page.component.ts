import { CurrencyPipe, DecimalPipe, PercentPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';

import { PortfolioSnapshot } from '../../core/portfolio/portfolio.models';
import { PortfolioService } from '../../core/portfolio/portfolio.service';
import { PortfolioValuationService } from '../../core/portfolio/portfolio-valuation.service';

type SnapshotState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly snapshot: PortfolioSnapshot }
  | { readonly status: 'error'; readonly message: string };

@Component({
  selector: 'app-portfolio-page',
  imports: [CurrencyPipe, DecimalPipe, PercentPipe],
  templateUrl: './portfolio-page.component.html',
  styleUrl: './portfolio-page.component.scss',
})
export class PortfolioPageComponent implements OnInit {
  private readonly portfolio = inject(PortfolioService);
  private readonly valuation = inject(PortfolioValuationService);

  protected readonly snapshotState = signal<SnapshotState>({ status: 'loading' });

  ngOnInit(): void {
    this.refreshSnapshot();
  }

  protected refreshSnapshot(): void {
    this.snapshotState.set({ status: 'loading' });

    this.valuation.getSnapshot().subscribe({
      next: (snapshot) => this.snapshotState.set({ status: 'loaded', snapshot }),
      error: () =>
        this.snapshotState.set({
          status: 'error',
          message: 'Не вдалося оновити оцінку портфеля.',
        }),
    });
  }

  protected resetPortfolio(): void {
    this.portfolio.reset();
    this.refreshSnapshot();
  }
}
