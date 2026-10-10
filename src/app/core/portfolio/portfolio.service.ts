import { Injectable, computed, inject, signal } from '@angular/core';

import { ExchangeId } from '../market-data/market-data.models';
import {
  PortfolioCancelledLimitOrder,
  PortfolioLimitOrder,
  PortfolioOrderType,
  PortfolioState,
  PortfolioTradeHistoryItem,
} from './portfolio.models';
import { PortfolioStorageService } from './portfolio-storage.service';

export type OrderSide = 'buy' | 'sell';

const PORTFOLIO_FEE_RATE = 0.001;

export interface PortfolioTradeOrder {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly side: OrderSide;
  readonly orderType?: PortfolioOrderType;
  readonly quantity: number;
  readonly price: number;
}

export interface PortfolioTradeResult {
  readonly order: PortfolioTradeOrder;
  readonly cashBalance: number;
  readonly executedAt: Date;
}

export interface PortfolioLimitOrderResult {
  readonly order: PortfolioLimitOrder;
  readonly cashBalance: number;
  readonly createdAt: Date;
}

export interface PortfolioExecutedLimitOrderResult {
  readonly order: PortfolioLimitOrder;
  readonly trade: PortfolioTradeHistoryItem;
  readonly cashBalance: number;
  readonly marketPrice: number;
  readonly executedAt: Date;
}

@Injectable({ providedIn: 'root' })
export class PortfolioService {
  private readonly storage = inject(PortfolioStorageService);
  private readonly stateSignal = signal<PortfolioState>(this.storage.load());

  readonly state = computed(() => this.stateSignal());
  readonly cashBalance = computed(() => this.stateSignal().cashBalance);
  readonly positions = computed(() => this.stateSignal().positions);
  readonly trades = computed(() => this.stateSignal().trades);
  readonly activeLimitOrders = computed(() => this.stateSignal().activeLimitOrders);
  readonly cancelledLimitOrders = computed(() => this.stateSignal().cancelledLimitOrders);

  executeTrade(order: PortfolioTradeOrder): PortfolioTradeResult {
    this.validateOrder(order);

    const currentState = this.stateSignal();
    const tradeValue = order.quantity * order.price;
    const executedAt = new Date();
    const existingPosition = currentState.positions.find(
      (position) => position.exchangeId === order.exchangeId && position.symbol === order.symbol,
    );
    const realizedPnl =
      order.side === 'sell' && existingPosition
        ? (order.price - existingPosition.averageBuyPrice) * order.quantity
        : null;

    const nextPortfolioState =
      order.side === 'buy'
        ? this.applyBuy(currentState, order, tradeValue, existingPosition)
        : this.applySell(currentState, order, tradeValue, existingPosition);
    const trade = this.createTradeHistoryItem(order, tradeValue, realizedPnl, executedAt);
    const nextState = {
      ...nextPortfolioState,
      trades: [trade, ...currentState.trades].slice(0, 120),
    };

    this.stateSignal.set(nextState);
    this.storage.save(nextState);

    return {
      order,
      cashBalance: nextState.cashBalance,
      executedAt,
    };
  }

  createLimitOrder(order: PortfolioTradeOrder): PortfolioLimitOrderResult {
    this.validateOrder(order);

    const currentState = this.stateSignal();
    const tradeValue = order.quantity * order.price;
    const existingPosition = currentState.positions.find(
      (position) => position.exchangeId === order.exchangeId && position.symbol === order.symbol,
    );

    if (order.side === 'buy' && tradeValue > currentState.cashBalance) {
      throw new Error('Недостатньо демо-балансу для лімітної купівлі.');
    }

    if (order.side === 'sell' && (!existingPosition || existingPosition.quantity < order.quantity)) {
      throw new Error('Недостатньо активу в демо-портфелі для лімітного продажу.');
    }

    const createdAt = new Date();
    const limitOrder: PortfolioLimitOrder = {
      id: this.createOrderId('limit'),
      exchangeId: order.exchangeId,
      symbol: order.symbol,
      baseAsset: order.baseAsset,
      quoteAsset: order.quoteAsset,
      side: order.side,
      orderType: 'limit',
      status: 'active',
      quantity: order.quantity,
      price: order.price,
      total: tradeValue,
      createdAt,
    };
    const nextState = {
      ...currentState,
      activeLimitOrders: [limitOrder, ...currentState.activeLimitOrders].slice(0, 80),
    };

    this.stateSignal.set(nextState);
    this.storage.save(nextState);

    return {
      order: limitOrder,
      cashBalance: nextState.cashBalance,
      createdAt,
    };
  }

  cancelLimitOrder(orderId: string): PortfolioCancelledLimitOrder | null {
    return this.cancelLimitOrders([orderId])[0] ?? null;
  }

  cancelLimitOrders(orderIds: readonly string[]): readonly PortfolioCancelledLimitOrder[] {
    const currentState = this.stateSignal();
    const orderIdSet = new Set(orderIds);
    const matchingOrders = currentState.activeLimitOrders.filter((order) => orderIdSet.has(order.id));

    if (matchingOrders.length === 0) {
      return [];
    }

    const cancelledAt = new Date();
    const cancelledOrders: readonly PortfolioCancelledLimitOrder[] = matchingOrders.map((order) => ({
      ...order,
      status: 'cancelled' as const,
      cancelledAt,
    }));
    const nextState = {
      ...currentState,
      activeLimitOrders: currentState.activeLimitOrders.filter((order) => !orderIdSet.has(order.id)),
      cancelledLimitOrders: [...cancelledOrders, ...currentState.cancelledLimitOrders].slice(0, 120),
    };

    this.stateSignal.set(nextState);
    this.storage.save(nextState);

    return cancelledOrders;
  }

  executeTriggeredLimitOrders(
    exchangeId: ExchangeId,
    symbol: string,
    marketPrice: number,
  ): readonly PortfolioExecutedLimitOrderResult[] {
    if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
      return [];
    }

    let workingState = this.stateSignal();
    const matchingOrders = workingState.activeLimitOrders.filter(
      (order) =>
        order.exchangeId === exchangeId &&
        order.symbol === symbol &&
        this.shouldExecuteLimitOrder(order, marketPrice),
    );
    const executedOrders: PortfolioExecutedLimitOrderResult[] = [];

    for (const order of matchingOrders) {
      if (!this.canExecuteLimitOrder(workingState, order)) {
        continue;
      }

      const tradeValue = order.quantity * order.price;
      const executedAt = new Date();
      const existingPosition = workingState.positions.find(
        (position) => position.exchangeId === order.exchangeId && position.symbol === order.symbol,
      );
      const realizedPnl =
        order.side === 'sell' && existingPosition
          ? (order.price - existingPosition.averageBuyPrice) * order.quantity
          : null;
      const nextPortfolioState =
        order.side === 'buy'
          ? this.applyBuy(workingState, order, tradeValue, existingPosition)
          : this.applySell(workingState, order, tradeValue, existingPosition);
      const trade = this.createTradeHistoryItem(order, tradeValue, realizedPnl, executedAt);

      workingState = {
        ...nextPortfolioState,
        activeLimitOrders: nextPortfolioState.activeLimitOrders.filter((item) => item.id !== order.id),
        trades: [trade, ...nextPortfolioState.trades].slice(0, 120),
      };
      executedOrders.push({
        order,
        trade,
        cashBalance: workingState.cashBalance,
        marketPrice,
        executedAt,
      });
    }

    if (executedOrders.length > 0) {
      this.stateSignal.set(workingState);
      this.storage.save(workingState);
    }

    return executedOrders;
  }

  reset(): void {
    this.stateSignal.set(this.storage.clear());
  }

  private validateOrder(order: PortfolioTradeOrder): void {
    if (!Number.isFinite(order.quantity) || order.quantity <= 0) {
      throw new Error('Вкажіть кількість більше нуля.');
    }

    if (!Number.isFinite(order.price) || order.price <= 0) {
      throw new Error('Неможливо виконати угоду без актуальної ринкової ціни.');
    }
  }

  private applyBuy(
    state: PortfolioState,
    order: PortfolioTradeOrder,
    tradeValue: number,
    existingPosition: PortfolioState['positions'][number] | undefined,
  ): PortfolioState {
    if (tradeValue > state.cashBalance) {
      throw new Error('Недостатньо демо-балансу для купівлі.');
    }

    const positions = existingPosition
      ? state.positions.map((position) => {
          if (position.exchangeId !== order.exchangeId || position.symbol !== order.symbol) {
            return position;
          }

          const nextQuantity = position.quantity + order.quantity;
          const nextCostBasis = position.averageBuyPrice * position.quantity + tradeValue;

          return {
            ...position,
            quantity: nextQuantity,
            averageBuyPrice: nextCostBasis / nextQuantity,
          };
        })
      : [
          ...state.positions,
          {
            exchangeId: order.exchangeId,
            symbol: order.symbol,
            baseAsset: order.baseAsset,
            quoteAsset: order.quoteAsset,
            quantity: order.quantity,
            averageBuyPrice: order.price,
          },
        ];

    return {
      ...state,
      cashBalance: state.cashBalance - tradeValue,
      positions,
    };
  }

  private applySell(
    state: PortfolioState,
    order: PortfolioTradeOrder,
    tradeValue: number,
    existingPosition: PortfolioState['positions'][number] | undefined,
  ): PortfolioState {
    if (!existingPosition || existingPosition.quantity < order.quantity) {
      throw new Error('Недостатньо активу в демо-портфелі для продажу.');
    }

    const positions = state.positions
      .map((position) => {
        if (position.exchangeId !== order.exchangeId || position.symbol !== order.symbol) {
          return position;
        }

        return {
          ...position,
          quantity: position.quantity - order.quantity,
        };
      })
      .filter((position) => position.quantity > 0.00000001);

    return {
      ...state,
      cashBalance: state.cashBalance + tradeValue,
      positions,
    };
  }

  private shouldExecuteLimitOrder(order: PortfolioLimitOrder, marketPrice: number): boolean {
    return order.side === 'buy' ? marketPrice <= order.price : marketPrice >= order.price;
  }

  private canExecuteLimitOrder(state: PortfolioState, order: PortfolioLimitOrder): boolean {
    if (order.side === 'buy') {
      return order.total <= state.cashBalance;
    }

    const existingPosition = state.positions.find(
      (position) => position.exchangeId === order.exchangeId && position.symbol === order.symbol,
    );

    return !!existingPosition && existingPosition.quantity >= order.quantity;
  }

  private createTradeHistoryItem(
    order: PortfolioTradeOrder,
    tradeValue: number,
    realizedPnl: number | null,
    executedAt: Date,
  ): PortfolioTradeHistoryItem {
    return {
      id: this.createOrderId('trade'),
      exchangeId: order.exchangeId,
      symbol: order.symbol,
      baseAsset: order.baseAsset,
      quoteAsset: order.quoteAsset,
      side: order.side,
      orderType: order.orderType ?? 'market',
      quantity: order.quantity,
      price: order.price,
      total: tradeValue,
      fee: tradeValue * PORTFOLIO_FEE_RATE,
      pnl: realizedPnl,
      executedAt,
    };
  }

  private createOrderId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}
