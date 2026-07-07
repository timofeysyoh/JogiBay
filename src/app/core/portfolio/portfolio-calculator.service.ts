import { Injectable } from '@angular/core';

import { sameMarket } from '../market-data/market-data-provider';
import { ExchangeId, MarketTicker } from '../market-data/market-data.models';
import { PortfolioSnapshot, PortfolioState } from './portfolio.models';

@Injectable({ providedIn: 'root' })
export class PortfolioCalculatorService {
  calculateSnapshot(state: PortfolioState, tickers: readonly MarketTicker[]): PortfolioSnapshot {
    const tickerByMarket = new Map(
      tickers.map((ticker) => [sameMarket(ticker.exchangeId, ticker.symbol), ticker]),
    );

    const positions = state.positions.map((position) => {
      const ticker = tickerByMarket.get(sameMarket(position.exchangeId, position.symbol));
      const currentPrice = ticker?.lastPrice ?? null;
      const costBasis = position.quantity * position.averageBuyPrice;
      const currentValue = currentPrice === null ? costBasis : position.quantity * currentPrice;
      const unrealizedPnl = currentPrice === null ? 0 : currentValue - costBasis;

      return {
        ...position,
        costBasis,
        currentPrice,
        currentValue,
        unrealizedPnl,
        unrealizedPnlPercent: costBasis === 0 ? 0 : (unrealizedPnl / costBasis) * 100,
      };
    });

    const totalCostBasis = positions.reduce((sum, position) => sum + position.costBasis, 0);
    const totalMarketValue = positions.reduce((sum, position) => sum + position.currentValue, 0);
    const unrealizedPnl = totalMarketValue - totalCostBasis;

    return {
      cashBalance: state.cashBalance,
      positions,
      totalCostBasis,
      totalMarketValue,
      totalEquity: state.cashBalance + totalMarketValue,
      unrealizedPnl,
    };
  }

  marketKey(exchangeId: ExchangeId, symbol: string): string {
    return sameMarket(exchangeId, symbol);
  }
}
