import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';

import { ExchangeDescriptor, ExchangeId, MarketPair, MarketTicker } from './market-data.models';

export interface MarketDataProvider {
  readonly exchange: ExchangeDescriptor;
  readonly pairs: readonly MarketPair[];

  getTicker(symbol: string): Observable<MarketTicker>;
  getTradingViewSymbol(symbol: string): string;
}

export const MARKET_DATA_PROVIDERS = new InjectionToken<MarketDataProvider[]>(
  'JogiBay market data providers',
  {
    providedIn: 'root',
    factory: () => [],
  },
);

export function sameMarket(exchangeId: ExchangeId, symbol: string): string {
  return `${exchangeId}:${symbol.toUpperCase()}`;
}
