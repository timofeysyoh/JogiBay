import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import { MarketDataService } from '../market-data/market-data.service';
import { MarketTicker } from '../market-data/market-data.models';
import { PortfolioCalculatorService } from './portfolio-calculator.service';
import { PortfolioSnapshot } from './portfolio.models';
import { PortfolioService } from './portfolio.service';

@Injectable({ providedIn: 'root' })
export class PortfolioValuationService {
  private readonly calculator = inject(PortfolioCalculatorService);
  private readonly marketData = inject(MarketDataService);
  private readonly portfolio = inject(PortfolioService);

  getSnapshot(): Observable<PortfolioSnapshot> {
    const state = this.portfolio.state();

    if (state.positions.length === 0) {
      return of(this.calculator.calculateSnapshot(state, []));
    }

    const tickerRequests = state.positions.map((position) =>
      this.marketData.getTicker(position.exchangeId, position.symbol).pipe(
        catchError(() => of(null)),
      ),
    );

    return forkJoin(tickerRequests).pipe(
      map((tickers) =>
        this.calculator.calculateSnapshot(
          state,
          tickers.filter((ticker): ticker is MarketTicker => ticker !== null),
        ),
      ),
    );
  }
}
