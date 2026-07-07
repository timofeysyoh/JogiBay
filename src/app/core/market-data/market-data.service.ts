import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { MARKET_DATA_PROVIDERS, MarketDataProvider } from './market-data-provider';
import { ExchangeDescriptor, ExchangeId, MarketPair, MarketTicker } from './market-data.models';

@Injectable({ providedIn: 'root' })
export class MarketDataService {
  private readonly providers = inject(MARKET_DATA_PROVIDERS);

  readonly exchanges: readonly ExchangeDescriptor[] = this.providers.map((provider) => provider.exchange);

  getPairs(exchangeId: ExchangeId): readonly MarketPair[] {
    return this.getProvider(exchangeId).pairs;
  }

  getPair(exchangeId: ExchangeId, symbol: string): MarketPair {
    const normalizedSymbol = symbol.toUpperCase();
    const pair = this.getPairs(exchangeId).find((item) => item.symbol === normalizedSymbol);

    if (!pair) {
      throw new Error(`Trading pair ${normalizedSymbol} is not supported for ${exchangeId}.`);
    }

    return pair;
  }

  getTicker(exchangeId: ExchangeId, symbol: string): Observable<MarketTicker> {
    return this.getProvider(exchangeId).getTicker(symbol);
  }

  getTradingViewSymbol(exchangeId: ExchangeId, symbol: string): string {
    return this.getProvider(exchangeId).getTradingViewSymbol(symbol);
  }

  private getProvider(exchangeId: ExchangeId): MarketDataProvider {
    const provider = this.providers.find((item) => item.exchange.id === exchangeId);

    if (!provider) {
      throw new Error(`Market data provider ${exchangeId} is not registered.`);
    }

    return provider;
  }
}
