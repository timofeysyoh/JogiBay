import { CurrencyPipe, DecimalPipe, PercentPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ExchangeId, MarketPair } from '../../core/market-data/market-data.models';
import { MarketDataService } from '../../core/market-data/market-data.service';
import { PortfolioSnapshot } from '../../core/portfolio/portfolio.models';
import { PortfolioService } from '../../core/portfolio/portfolio.service';
import { PortfolioValuationService } from '../../core/portfolio/portfolio-valuation.service';

type MarketExchangeFilter = 'all' | ExchangeId;
type MarketQuoteFilter = 'all' | string;
type MarketSortKey = 'profit' | 'growth' | 'pairs' | 'name';
type SnapshotState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly snapshot: PortfolioSnapshot }
  | { readonly status: 'error' };

interface ExchangeMarketCard {
  readonly id: ExchangeId;
  readonly name: string;
  readonly iconSrc: string;
  readonly pairCount: number;
  readonly quotes: readonly string[];
  readonly tradeCount: number;
  readonly openOrderCount: number;
  readonly realizedPnl: number;
  readonly unrealizedPnl: number;
  readonly totalProfit: number;
  readonly exposure: number;
  readonly profitPercent: number;
  readonly growthPercent: number;
  readonly score: number;
  readonly sparkLinePath: string;
  readonly sparkFillPath: string;
  readonly rank: number;
  readonly statusLabel: string;
}

interface MarketRow {
  readonly pair: MarketPair;
  readonly exchangeName: string;
  readonly iconSrc: string;
  readonly exchangeProfit: number;
  readonly exchangeProfitPercent: number;
  readonly exchangeGrowthPercent: number;
  readonly exchangeRank: number;
  readonly exchangePairCount: number;
}

@Component({
  selector: 'app-markets-page',
  imports: [CurrencyPipe, DecimalPipe, PercentPipe, RouterLink],
  templateUrl: './markets-page.component.html',
  styleUrl: './markets-page.component.scss',
})
export class MarketsPageComponent implements OnInit {
  private readonly marketData = inject(MarketDataService);
  private readonly portfolio = inject(PortfolioService);
  private readonly valuation = inject(PortfolioValuationService);
  private readonly exchangeIcons: Record<string, string> = {
    binance: '/Binance.png',
    bybit: '/Bybit.png',
    okx: '/OKX.png',
    kraken: '/Kraken.png',
    coinbase: '/Coinbase.png',
    mexc: '/MEXC.png',
    uniswap: '/Uniswap.png',
    gateio: '/Gate.io.png',
  };

  protected readonly snapshotState = signal<SnapshotState>({ status: 'loading' });
  protected readonly selectedExchangeFilter = signal<MarketExchangeFilter>('all');
  protected readonly selectedQuoteFilter = signal<MarketQuoteFilter>('all');
  protected readonly selectedMarketSort = signal<MarketSortKey>('profit');
  protected readonly marketSearch = signal('');

  protected readonly exchangeCards = computed<readonly ExchangeMarketCard[]>(() => {
    const snapshotState = this.snapshotState();
    const snapshot = snapshotState.status === 'loaded' ? snapshotState.snapshot : null;
    const cards = this.marketData.exchanges.map((exchange) => this.createExchangeCard(exchange.id, exchange.name, snapshot));

    return cards
      .sort((firstCard, secondCard) => {
        const profitDiff = secondCard.totalProfit - firstCard.totalProfit;
        return profitDiff !== 0 ? profitDiff : secondCard.score - firstCard.score;
      })
      .map((card, index) => ({ ...card, rank: index + 1 }));
  });
  protected readonly quoteFilters = computed(() =>
    [...new Set(this.allMarketRows().map((row) => row.pair.quoteAsset))].sort(),
  );
  protected readonly allMarketRows = computed<readonly MarketRow[]>(() => {
    const exchangeCards = new Map(this.exchangeCards().map((exchange) => [exchange.id, exchange]));

    return this.marketData.exchanges.flatMap((exchange) => {
      const exchangeCard = exchangeCards.get(exchange.id);

      return this.marketData.getPairs(exchange.id).map((pair) => ({
        pair,
        exchangeName: exchange.name,
        iconSrc: this.exchangeIcons[exchange.id] ?? '/assets/crypto-icons/generic.svg',
        exchangeProfit: exchangeCard?.totalProfit ?? 0,
        exchangeProfitPercent: exchangeCard?.profitPercent ?? 0,
        exchangeGrowthPercent: exchangeCard?.growthPercent ?? 0,
        exchangeRank: exchangeCard?.rank ?? 0,
        exchangePairCount: exchangeCard?.pairCount ?? 0,
      }));
    });
  });
  protected readonly marketRows = computed<readonly MarketRow[]>(() => {
    const exchangeFilter = this.selectedExchangeFilter();
    const quoteFilter = this.selectedQuoteFilter();
    const search = this.marketSearch().trim().toLowerCase();
    const sort = this.selectedMarketSort();

    return this.allMarketRows()
      .filter(
        (row) =>
          (exchangeFilter === 'all' || row.pair.exchangeId === exchangeFilter) &&
          (quoteFilter === 'all' || row.pair.quoteAsset === quoteFilter) &&
          this.matchesSearch(row, search),
      )
      .sort((firstRow, secondRow) => this.sortMarketRows(firstRow, secondRow, sort));
  });
  protected readonly bestExchange = computed(() => this.exchangeCards()[0] ?? null);
  protected readonly totalPairCount = computed(() =>
    this.marketData.exchanges.reduce((sum, exchange) => sum + this.marketData.getPairs(exchange.id).length, 0),
  );
  protected readonly quoteAssetCount = computed(() => this.quoteFilters().length);

  ngOnInit(): void {
    this.refreshSnapshot();
  }

  protected refreshSnapshot(): void {
    this.snapshotState.set({ status: 'loading' });

    this.valuation.getSnapshot().subscribe({
      next: (snapshot) => this.snapshotState.set({ status: 'loaded', snapshot }),
      error: () => this.snapshotState.set({ status: 'error' }),
    });
  }

  private createExchangeCard(
    exchangeId: ExchangeId,
    name: string,
    snapshot: PortfolioSnapshot | null,
  ): ExchangeMarketCard {
    const pairs = this.marketData.getPairs(exchangeId);
    const quotes = [...new Set(pairs.map((pair) => pair.quoteAsset))].sort();
    const trades = this.portfolio.trades().filter((trade) => trade.exchangeId === exchangeId);
    const openOrders = this.portfolio.activeLimitOrders().filter((order) => order.exchangeId === exchangeId);
    const positions = snapshot?.positions.filter((position) => position.exchangeId === exchangeId) ?? [];
    const realizedPnl = trades.reduce((sum, trade) => sum + (trade.pnl ?? 0) - trade.fee, 0);
    const unrealizedPnl = positions.reduce((sum, position) => sum + position.unrealizedPnl, 0);
    const exposure = positions.reduce((sum, position) => sum + position.currentValue, 0);
    const totalVolume = trades.reduce((sum, trade) => sum + trade.total, 0);
    const totalProfit = realizedPnl + unrealizedPnl;
    const profitBase = Math.max(totalVolume + exposure, 1);
    const profitPercent = (totalProfit / profitBase) * 100;
    const coverageGrowth = pairs.length * 0.42 + quotes.length * 0.65;
    const growthPercent = trades.length > 0 || positions.length > 0 ? profitPercent : coverageGrowth;
    const score = pairs.length * 10 + quotes.length * 12 + openOrders.length * 4 + Math.max(growthPercent, 0) * 5;
    const trend = this.createExchangeTrend(exchangeId, pairs.length, quotes.length, totalProfit, growthPercent);
    const spark = this.createSparkPath(trend);

    return {
      id: exchangeId,
      name,
      iconSrc: this.exchangeIcons[exchangeId] ?? '/assets/crypto-icons/generic.svg',
      pairCount: pairs.length,
      quotes,
      tradeCount: trades.length,
      openOrderCount: openOrders.length,
      realizedPnl,
      unrealizedPnl,
      totalProfit,
      exposure,
      profitPercent,
      growthPercent,
      score,
      sparkLinePath: spark.linePath,
      sparkFillPath: spark.fillPath,
      rank: 0,
      statusLabel: totalProfit > 0 ? 'Прибуткова' : totalProfit < 0 ? 'Просадка' : 'Watchlist',
    };
  }

  private matchesSearch(row: MarketRow, search: string): boolean {
    if (!search) {
      return true;
    }

    return [
      row.pair.displayName,
      row.pair.symbol,
      row.pair.baseAsset,
      row.pair.quoteAsset,
      row.exchangeName,
      row.pair.tradingViewSymbol,
    ].some((value) => value.toLowerCase().includes(search));
  }

  private sortMarketRows(firstRow: MarketRow, secondRow: MarketRow, sort: MarketSortKey): number {
    switch (sort) {
      case 'growth':
        return secondRow.exchangeGrowthPercent - firstRow.exchangeGrowthPercent;
      case 'pairs':
        return secondRow.exchangePairCount - firstRow.exchangePairCount;
      case 'name':
        return firstRow.exchangeName.localeCompare(secondRow.exchangeName);
      case 'profit':
        return secondRow.exchangeProfit - firstRow.exchangeProfit;
    }
  }

  private createExchangeTrend(
    exchangeId: ExchangeId,
    pairCount: number,
    quoteCount: number,
    totalProfit: number,
    growthPercent: number,
  ): readonly number[] {
    const seed = String(exchangeId)
      .split('')
      .reduce((sum, char) => sum + char.charCodeAt(0), 0);
    const baseline = pairCount * 0.4 + quoteCount * 0.8;
    const profitBias = totalProfit / 120;
    const trendEnd = growthPercent + profitBias;

    return Array.from({ length: 7 }, (_, index) => {
      const progress = index / 6;
      const wave = Math.sin(progress * Math.PI * 1.5 + seed * 0.05) * 0.65;
      return baseline * 0.4 + trendEnd * progress + wave;
    });
  }

  private createSparkPath(values: readonly number[]): { readonly linePath: string; readonly fillPath: string } {
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = Math.max(maxValue - minValue, 1);
    const xStep = 92 / Math.max(values.length - 1, 1);
    const points = values.map((value, index) => ({
      x: 4 + index * xStep,
      y: 30 - ((value - minValue) / range) * 24,
    }));
    const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    return {
      linePath,
      fillPath: `${linePath} L ${lastPoint.x} 32 L ${firstPoint.x} 32 Z`,
    };
  }
}
