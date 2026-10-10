import { HttpClient } from '@angular/common/http';
import { Provider } from '@angular/core';
import { Observable, map, throwError } from 'rxjs';

import { MARKET_DATA_PROVIDERS, MarketDataProvider } from './market-data-provider';
import { ExchangeId, MarketPair, MarketTicker } from './market-data.models';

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

interface PairDefinition {
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly displayName: string;
  readonly tickerSymbol?: string;
}

interface ChartExchangeConfig {
  readonly id: ExchangeId;
  readonly name: string;
  readonly tradingViewPrefix: string;
  readonly pairs: readonly PairDefinition[];
}

const USDT_PAIRS: readonly PairDefinition[] = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', displayName: 'BTC / USDT' },
  { symbol: 'ETHUSDT', baseAsset: 'ETH', quoteAsset: 'USDT', displayName: 'ETH / USDT' },
  { symbol: 'BNBUSDT', baseAsset: 'BNB', quoteAsset: 'USDT', displayName: 'BNB / USDT' },
  { symbol: 'SOLUSDT', baseAsset: 'SOL', quoteAsset: 'USDT', displayName: 'SOL / USDT' },
];

const USD_PAIRS: readonly PairDefinition[] = [
  { symbol: 'BTCUSD', baseAsset: 'BTC', quoteAsset: 'USD', displayName: 'BTC / USD', tickerSymbol: 'BTCUSDT' },
  { symbol: 'ETHUSD', baseAsset: 'ETH', quoteAsset: 'USD', displayName: 'ETH / USD', tickerSymbol: 'ETHUSDT' },
  { symbol: 'SOLUSD', baseAsset: 'SOL', quoteAsset: 'USD', displayName: 'SOL / USD', tickerSymbol: 'SOLUSDT' },
];

const CHART_EXCHANGE_CONFIGS: readonly ChartExchangeConfig[] = [
  { id: 'bybit', name: 'Bybit', tradingViewPrefix: 'BYBIT', pairs: USDT_PAIRS },
  { id: 'okx', name: 'OKX', tradingViewPrefix: 'OKX', pairs: USDT_PAIRS },
  { id: 'kraken', name: 'Kraken', tradingViewPrefix: 'KRAKEN', pairs: USD_PAIRS },
  { id: 'coinbase', name: 'Coinbase', tradingViewPrefix: 'COINBASE', pairs: USD_PAIRS },
  { id: 'mexc', name: 'MEXC', tradingViewPrefix: 'MEXC', pairs: USDT_PAIRS },
  { id: 'uniswap', name: 'Uniswap', tradingViewPrefix: 'UNISWAP', pairs: USDT_PAIRS },
  { id: 'gateio', name: 'Gate.io', tradingViewPrefix: 'GATEIO', pairs: USDT_PAIRS },
];

export const CHART_EXCHANGE_MARKET_DATA_PROVIDERS: Provider[] = CHART_EXCHANGE_CONFIGS.map((config) => ({
  provide: MARKET_DATA_PROVIDERS,
  multi: true,
  deps: [HttpClient],
  useFactory: (http: HttpClient) => createChartExchangeMarketDataProvider(http, config),
}));

function createChartExchangeMarketDataProvider(
  http: HttpClient,
  config: ChartExchangeConfig,
): MarketDataProvider {
  const apiBaseUrl = 'https://api.binance.com';
  const pairs = config.pairs.map((pair) => toMarketPair(config, pair));

  return {
    exchange: {
      id: config.id,
      name: config.name,
    },
    pairs,
    getTicker(symbol: string): Observable<MarketTicker> {
      const normalizedSymbol = symbol.toUpperCase();
      const pair = config.pairs.find((item) => item.symbol === normalizedSymbol);

      if (!pair) {
        return throwError(() => new Error(`Trading pair ${normalizedSymbol} is not supported for ${config.name}.`));
      }

      return http
        .get<BinanceTicker24hResponse>(`${apiBaseUrl}/api/v3/ticker/24hr`, {
          params: { symbol: pair.tickerSymbol ?? pair.symbol },
        })
        .pipe(
          map((ticker) => ({
            exchangeId: config.id,
            symbol: normalizedSymbol,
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
    },
    getTradingViewSymbol(symbol: string): string {
      return `${config.tradingViewPrefix}:${symbol.toUpperCase()}`;
    },
  };
}

function toMarketPair(config: ChartExchangeConfig, pair: PairDefinition): MarketPair {
  return {
    exchangeId: config.id,
    symbol: pair.symbol,
    baseAsset: pair.baseAsset,
    quoteAsset: pair.quoteAsset,
    displayName: pair.displayName,
    tradingViewSymbol: `${config.tradingViewPrefix}:${pair.symbol}`,
  };
}
