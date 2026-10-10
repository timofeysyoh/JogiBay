export type ExchangeId =
  | 'binance'
  | 'bybit'
  | 'okx'
  | 'kraken'
  | 'coinbase'
  | 'mexc'
  | 'uniswap'
  | 'gateio'
  | (string & {});

export interface ExchangeDescriptor {
  readonly id: ExchangeId;
  readonly name: string;
}

export interface MarketPair {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly displayName: string;
  readonly tradingViewSymbol: string;
}

export interface MarketTicker {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly lastPrice: number;
  readonly priceChange: number;
  readonly priceChangePercent: number;
  readonly highPrice: number;
  readonly lowPrice: number;
  readonly volume: number;
  readonly quoteVolume: number;
  readonly fetchedAt: Date;
}
