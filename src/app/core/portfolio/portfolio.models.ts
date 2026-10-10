import { ExchangeId } from '../market-data/market-data.models';

export interface PortfolioPosition {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly quantity: number;
  readonly averageBuyPrice: number;
}

export type PortfolioOrderSide = 'buy' | 'sell';
export type PortfolioOrderType = 'market' | 'limit';
export type PortfolioOrderStatus = 'active' | 'executed' | 'cancelled';

export interface PortfolioTradeHistoryItem {
  readonly id: string;
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly side: PortfolioOrderSide;
  readonly orderType: PortfolioOrderType;
  readonly quantity: number;
  readonly price: number;
  readonly total: number;
  readonly fee: number;
  readonly pnl: number | null;
  readonly executedAt: Date;
}

export interface PortfolioLimitOrder {
  readonly id: string;
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly side: PortfolioOrderSide;
  readonly orderType: 'limit';
  readonly status: 'active';
  readonly quantity: number;
  readonly price: number;
  readonly total: number;
  readonly createdAt: Date;
}

export interface PortfolioCancelledLimitOrder extends Omit<PortfolioLimitOrder, 'status'> {
  readonly status: 'cancelled';
  readonly cancelledAt: Date;
}

export interface PortfolioState {
  readonly cashBalance: number;
  readonly positions: readonly PortfolioPosition[];
  readonly trades: readonly PortfolioTradeHistoryItem[];
  readonly activeLimitOrders: readonly PortfolioLimitOrder[];
  readonly cancelledLimitOrders: readonly PortfolioCancelledLimitOrder[];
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
