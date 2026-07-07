import { ExchangeId } from '../market-data/market-data.models';

export interface PortfolioPosition {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly quantity: number;
  readonly averageBuyPrice: number;
}

export interface PortfolioState {
  readonly cashBalance: number;
  readonly positions: readonly PortfolioPosition[];
}

export interface PortfolioPositionValuation extends PortfolioPosition {
  readonly costBasis: number;
  readonly currentPrice: number | null;
  readonly currentValue: number;
  readonly unrealizedPnl: number;
  readonly unrealizedPnlPercent: number;
}

export interface PortfolioSnapshot {
  readonly cashBalance: number;
  readonly positions: readonly PortfolioPositionValuation[];
  readonly totalCostBasis: number;
  readonly totalMarketValue: number;
  readonly totalEquity: number;
  readonly unrealizedPnl: number;
}
