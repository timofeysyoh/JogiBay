import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { MarketDataProvider } from './market-data-provider';
import { ExchangeDescriptor, MarketPair, MarketTicker } from './market-data.models';

interface BinanceTicker24hResponse {
  readonly symbol: string;
  readonly priceChange: string;
  readonly priceChangePercent: string;
  readonly lastPrice: string;
  readonly highPrice: string;
  readonly lowPrice: string;
  readonly volume: string;
  readonly quoteVolume: string;
}

const BINANCE_EXCHANGE: ExchangeDescriptor = {
  id: 'binance',
  name: 'Binance',
};

const BINANCE_PAIRS: readonly MarketPair[] = [
  {
    exchangeId: 'binance',
    symbol: 'BTCUSDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    displayName: 'BTC / USDT',
    tradingViewSymbol: 'BINANCE:BTCUSDT',
  },
  {
    exchangeId: 'binance',
    symbol: 'ETHUSDT',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    displayName: 'ETH / USDT',
    tradingViewSymbol: 'BINANCE:ETHUSDT',
  },
  {
    exchangeId: 'binance',
    symbol: 'BNBUSDT',
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    displayName: 'BNB / USDT',
    tradingViewSymbol: 'BINANCE:BNBUSDT',
  },
  {
    exchangeId: 'binance',
    symbol: 'SOLUSDT',
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    displayName: 'SOL / USDT',
    tradingViewSymbol: 'BINANCE:SOLUSDT',
  },
];

@Injectable()
export class BinanceMarketDataProvider implements MarketDataProvider {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = 'https://api.binance.com';

  readonly exchange = BINANCE_EXCHANGE;
  readonly pairs = BINANCE_PAIRS;

  getTicker(symbol: string): Observable<MarketTicker> {
    const normalizedSymbol = symbol.toUpperCase();

    return this.http
      .get<BinanceTicker24hResponse>(`${this.apiBaseUrl}/api/v3/ticker/24hr`, {
        params: { symbol: normalizedSymbol },
      })
      .pipe(
        map((ticker) => ({
          exchangeId: 'binance',
          symbol: ticker.symbol,
          lastPrice: Number(ticker.lastPrice),
          priceChange: Number(ticker.priceChange),
          priceChangePercent: Number(ticker.priceChangePercent),
          highPrice: Number(ticker.highPrice),
          lowPrice: Number(ticker.lowPrice),
          volume: Number(ticker.volume),
          quoteVolume: Number(ticker.quoteVolume),
          fetchedAt: new Date(),
        })),
      );
  }

  getTradingViewSymbol(symbol: string): string {
    return `BINANCE:${symbol.toUpperCase()}`;
  }
}
