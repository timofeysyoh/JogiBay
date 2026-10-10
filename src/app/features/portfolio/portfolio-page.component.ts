import { CurrencyPipe, DecimalPipe, PercentPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';

import { ExchangeId } from '../../core/market-data/market-data.models';
import { PortfolioPositionValuation, PortfolioSnapshot } from '../../core/portfolio/portfolio.models';
import { PortfolioService } from '../../core/portfolio/portfolio.service';
import { PortfolioValuationService } from '../../core/portfolio/portfolio-valuation.service';

type SnapshotState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly snapshot: PortfolioSnapshot }
  | { readonly status: 'error'; readonly message: string };

type PnlDirection = 'positive' | 'negative' | 'flat';

interface PortfolioAssetRow extends PortfolioPositionValuation {
  readonly exchangeLabel: string;
  readonly weightPercent: number;
  readonly pnlBarPercent: number;
  readonly pnlDirection: PnlDirection;
  readonly statusLabel: string;
}

interface PortfolioChartPoint {
  readonly x: number;
  readonly y: number;
  readonly value: number;
  readonly label: string;
}

interface PortfolioAnalytics {
  readonly pnlPercent: number;
  readonly investedPercent: number;
  readonly cashPercent: number;
  readonly profitableCount: number;
  readonly losingCount: number;
  readonly bestAssetLabel: string;
  readonly bestAssetPnl: number;
  readonly largestAssetLabel: string;
  readonly largestAssetWeight: number;
  readonly chartLinePath: string;
  readonly chartFillPath: string;
  readonly chartPoints: readonly PortfolioChartPoint[];
  readonly chartDirection: PnlDirection;
}

@Component({
  selector: 'app-portfolio-page',
  imports: [CurrencyPipe, DecimalPipe, PercentPipe],
  templateUrl: './portfolio-page.component.html',
  styleUrl: './portfolio-page.component.scss',
})
export class PortfolioPageComponent implements OnInit {
  private readonly portfolio = inject(PortfolioService);
  private readonly valuation = inject(PortfolioValuationService);

  protected readonly snapshotState = signal<SnapshotState>({ status: 'loading' });
  protected readonly activeLimitOrderCount = computed(() => this.portfolio.activeLimitOrders().length);
  protected readonly tradeCount = computed(() => this.portfolio.trades().length);
  protected readonly assetRows = computed<readonly PortfolioAssetRow[]>(() => {
    const state = this.snapshotState();

    if (state.status !== 'loaded') {
      return [];
    }

    return this.createAssetRows(state.snapshot);
  });
  protected readonly portfolioAnalytics = computed<PortfolioAnalytics | null>(() => {
    const state = this.snapshotState();

    if (state.status !== 'loaded') {
      return null;
    }

    return this.createPortfolioAnalytics(state.snapshot, this.assetRows());
  });

  ngOnInit(): void {
    this.refreshSnapshot();
  }

  protected refreshSnapshot(): void {
    this.snapshotState.set({ status: 'loading' });

    this.valuation.getSnapshot().subscribe({
      next: (snapshot) => this.snapshotState.set({ status: 'loaded', snapshot }),
      error: () =>
        this.snapshotState.set({
          status: 'error',
          message: 'Не вдалося оновити оцінку портфеля.',
        }),
    });
  }

  protected resetPortfolio(): void {
    this.portfolio.reset();
    this.refreshSnapshot();
  }

  private createAssetRows(snapshot: PortfolioSnapshot): readonly PortfolioAssetRow[] {
    const maxPnl = Math.max(...snapshot.positions.map((position) => Math.abs(position.unrealizedPnl)), 1);

    return [...snapshot.positions]
      .sort((firstPosition, secondPosition) => secondPosition.currentValue - firstPosition.currentValue)
      .map((position) => {
        const pnlDirection = this.toPnlDirection(position.unrealizedPnl);

        return {
          ...position,
          exchangeLabel: this.exchangeLabel(position.exchangeId),
          weightPercent: snapshot.totalEquity > 0 ? (position.currentValue / snapshot.totalEquity) * 100 : 0,
          pnlBarPercent: Math.max(6, Math.min(100, (Math.abs(position.unrealizedPnl) / maxPnl) * 100)),
          pnlDirection,
          statusLabel: this.positionStatusLabel(position.currentPrice, pnlDirection),
        };
      });
  }

  private createPortfolioAnalytics(
    snapshot: PortfolioSnapshot,
    rows: readonly PortfolioAssetRow[],
  ): PortfolioAnalytics {
    const pnlPercent = snapshot.totalCostBasis > 0 ? (snapshot.unrealizedPnl / snapshot.totalCostBasis) * 100 : 0;
    const investedPercent = snapshot.totalEquity > 0 ? (snapshot.totalMarketValue / snapshot.totalEquity) * 100 : 0;
    const cashPercent = snapshot.totalEquity > 0 ? (snapshot.cashBalance / snapshot.totalEquity) * 100 : 100;
    const profitableRows = rows.filter((row) => row.unrealizedPnl > 0);
    const losingRows = rows.filter((row) => row.unrealizedPnl < 0);
    const [bestAsset] = [...rows].sort((firstRow, secondRow) => secondRow.unrealizedPnl - firstRow.unrealizedPnl);
    const [largestAsset] = rows;
    const chart = this.createPortfolioChart(rows);

    return {
      pnlPercent,
      investedPercent,
      cashPercent,
      profitableCount: profitableRows.length,
      losingCount: losingRows.length,
      bestAssetLabel: bestAsset ? `${bestAsset.baseAsset} / ${bestAsset.quoteAsset}` : 'Немає позицій',
      bestAssetPnl: bestAsset?.unrealizedPnl ?? 0,
      largestAssetLabel: largestAsset ? `${largestAsset.baseAsset} / ${largestAsset.quoteAsset}` : 'Немає позицій',
      largestAssetWeight: largestAsset?.weightPercent ?? 0,
      chartLinePath: chart.linePath,
      chartFillPath: chart.fillPath,
      chartPoints: chart.points,
      chartDirection: this.toPnlDirection(snapshot.unrealizedPnl),
    };
  }

  private createPortfolioChart(rows: readonly PortfolioAssetRow[]): {
    readonly linePath: string;
    readonly fillPath: string;
    readonly points: readonly PortfolioChartPoint[];
  } {
    const cumulativeValues = rows.reduce<number[]>(
      (values, row) => [...values, values[values.length - 1] + row.unrealizedPnl],
      [0],
    );
    const values = cumulativeValues.length > 1 ? cumulativeValues : [0, 0];
    const minValue = Math.min(...values, 0);
    const maxValue = Math.max(...values, 0);
    const valueRange = Math.max(maxValue - minValue, 1);
    const xStep = values.length > 1 ? 92 / (values.length - 1) : 92;
    const points = values.map((value, index) => ({
      x: 4 + xStep * index,
      y: 38 - ((value - minValue) / valueRange) * 30,
      value,
      label: index === 0 ? 'Старт' : rows[index - 1]?.baseAsset ?? 'P/L',
    }));
    const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    return {
      linePath,
      fillPath: `${linePath} L ${lastPoint.x} 42 L ${firstPoint.x} 42 Z`,
      points,
    };
  }

  private exchangeLabel(exchangeId: ExchangeId): string {
    const labels: Record<string, string> = {
      binance: 'Binance',
      bybit: 'Bybit',
      okx: 'OKX',
      kraken: 'Kraken',
      coinbase: 'Coinbase',
      mexc: 'MEXC',
      uniswap: 'Uniswap',
      gateio: 'Gate.io',
    };

    return labels[exchangeId] ?? exchangeId;
  }

  private positionStatusLabel(currentPrice: number | null, pnlDirection: PnlDirection): string {
    if (currentPrice === null) {
      return 'Немає ціни';
    }

    if (pnlDirection === 'positive') {
      return 'В плюсі';
    }

    return pnlDirection === 'negative' ? 'Просадка' : 'Без змін';
  }

  private toPnlDirection(value: number): PnlDirection {
    if (value > 0) {
      return 'positive';
    }

    return value < 0 ? 'negative' : 'flat';
  }
}
