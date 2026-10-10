import { Injectable, inject } from '@angular/core';
import { Observable, map, of } from 'rxjs';

import { ExchangeId } from '../market-data/market-data.models';
import { MarketDataService } from '../market-data/market-data.service';
import { OrderSide, PortfolioLimitOrderResult, PortfolioService, PortfolioTradeResult } from '../portfolio/portfolio.service';

export interface VirtualMarketOrder {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly quantity: number;
  readonly price?: number;
}

export interface VirtualLimitOrder {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly side: OrderSide;
  readonly quantity: number;
  readonly price: number;
}

@Injectable({ providedIn: 'root' })
export class VirtualTradingService {
  private readonly marketData = inject(MarketDataService);
  private readonly portfolio = inject(PortfolioService);

  executeMarketOrder(order: VirtualMarketOrder): Observable<PortfolioTradeResult> {
    const pair = this.marketData.getPair(order.exchangeId, order.symbol);

    if (order.price !== undefined) {
      return of(
        this.portfolio.executeTrade({
          exchangeId: order.exchangeId,
          symbol: order.symbol,
          baseAsset: pair.baseAsset,
          quoteAsset: pair.quoteAsset,
          side: order.side,
          orderType: 'market',
          quantity: order.quantity,
          price: order.price,
        }),
      );
    }

    return this.marketData.getTicker(order.exchangeId, order.symbol).pipe(
      map((ticker) =>
        this.portfolio.executeTrade({
          exchangeId: order.exchangeId,
          symbol: ticker.symbol,
          baseAsset: pair.baseAsset,
          quoteAsset: pair.quoteAsset,
          side: order.side,
          orderType: 'market',
          quantity: order.quantity,
          price: ticker.lastPrice,
        }),
      ),
    );
  }

  createLimitOrder(order: VirtualLimitOrder): Observable<PortfolioLimitOrderResult> {
    const pair = this.marketData.getPair(order.exchangeId, order.symbol);

    return of(
      this.portfolio.createLimitOrder({
        exchangeId: order.exchangeId,
        symbol: order.symbol,
        baseAsset: pair.baseAsset,
        quoteAsset: pair.quoteAsset,
        side: order.side,
        orderType: 'limit',
        quantity: order.quantity,
        price: order.price,
      }),
    );
  }
}
