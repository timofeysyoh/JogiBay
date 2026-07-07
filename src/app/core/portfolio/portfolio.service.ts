import { Injectable, computed, inject, signal } from '@angular/core';

import { ExchangeId } from '../market-data/market-data.models';
import { PortfolioState } from './portfolio.models';
import { PortfolioStorageService } from './portfolio-storage.service';

export type OrderSide = 'buy' | 'sell';

export interface PortfolioTradeOrder {
  readonly exchangeId: ExchangeId;
  readonly symbol: string;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly side: OrderSide;
  readonly quantity: number;
  readonly price: number;
}

export interface PortfolioTradeResult {
  readonly order: PortfolioTradeOrder;
  readonly cashBalance: number;
  readonly executedAt: Date;
}

@Injectable({ providedIn: 'root' })
export class PortfolioService {
  private readonly storage = inject(PortfolioStorageService);
  private readonly stateSignal = signal<PortfolioState>(this.storage.load());

  readonly state = computed(() => this.stateSignal());
  readonly cashBalance = computed(() => this.stateSignal().cashBalance);
  readonly positions = computed(() => this.stateSignal().positions);

  executeTrade(order: PortfolioTradeOrder): PortfolioTradeResult {
    this.validateOrder(order);

    const currentState = this.stateSignal();
    const tradeValue = order.quantity * order.price;
    const existingPosition = currentState.positions.find(
      (position) => position.exchangeId === order.exchangeId && position.symbol === order.symbol,
    );

    const nextState =
      order.side === 'buy'
        ? this.applyBuy(currentState, order, tradeValue, existingPosition)
        : this.applySell(currentState, order, tradeValue, existingPosition);

    this.stateSignal.set(nextState);
    this.storage.save(nextState);

    return {
      order,
      cashBalance: nextState.cashBalance,
      executedAt: new Date(),
    };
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
      cashBalance: state.cashBalance + tradeValue,
      positions,
    };
  }
}
