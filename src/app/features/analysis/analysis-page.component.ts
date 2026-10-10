import { CurrencyPipe, DatePipe, DecimalPipe, PercentPipe, isPlatformBrowser } from '@angular/common';
import { Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  BehaviorSubject,
  Observable,
  catchError,
  combineLatest,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { ExchangeId, MarketPair, MarketTicker } from '../../core/market-data/market-data.models';
import { MarketDataService } from '../../core/market-data/market-data.service';
import { CoinGeckoCoinInfo, CoinGeckoCoinInfoService } from '../../core/market-data/coingecko-coin-info.service';
import {
  PortfolioCancelledLimitOrder,
  PortfolioOrderStatus,
  PortfolioTradeHistoryItem,
} from '../../core/portfolio/portfolio.models';
import { OrderSide, PortfolioService } from '../../core/portfolio/portfolio.service';
import { VirtualTradingService } from '../../core/trading/virtual-trading.service';
import { TradingViewWidgetComponent } from '../../shared/trading-view-widget/trading-view-widget.component';

type TickerState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly ticker: MarketTicker }
  | { readonly status: 'error'; readonly message: string };
type CoinGeckoState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly coin: CoinGeckoCoinInfo }
  | { readonly status: 'error'; readonly message: string };
type PairSearchFilter = 'all' | 'favorites' | 'usd' | string;
type MarketTab = 'chart' | 'news' | 'signals';
type OrderType = 'market' | 'limit';
type TradePanelSide = 'quote' | 'order';
type OrdersPanelTab = 'open' | 'history';
type OrdersSideFilter = 'all' | OrderSide;
type OrdersTypeFilter = 'all' | OrderType;
type OrdersDateFilter = 'all' | 'today' | '7d';
type OrdersHistoryStatus = Exclude<PortfolioOrderStatus, 'active'>;

interface OrderBookRow {
  readonly price: number;
  readonly quantity: number;
  readonly total: number;
  readonly depth: number;
}

interface OrderBookState {
  readonly asks: readonly OrderBookRow[];
  readonly bids: readonly OrderBookRow[];
  readonly askQuantity: number;
  readonly askTotal: number;
  readonly bestAsk: number;
  readonly bestBid: number;
  readonly bidQuantity: number;
  readonly bidTotal: number;
  readonly imbalancePercent: number;
  readonly midPrice: number;
}

interface PairSearchTicker {
  readonly lastPrice: number;
  readonly priceChangePercent: number;
}

interface ExchangeButton {
  readonly id: ExchangeId;
  readonly label: string;
  readonly iconSrc: string;
  readonly enabled: boolean;
}

interface MarketTabButton {
  readonly id: MarketTab;
  readonly label: string;
}

interface OrdersHistoryRow {
  readonly id: string;
  readonly exchangeId: ExchangeId;
  readonly baseAsset: string;
  readonly quoteAsset: string;
  readonly side: OrderSide;
  readonly orderType: OrderType;
  readonly status: OrdersHistoryStatus;
  readonly quantity: number;
  readonly filledQuantity: number;
  readonly remainingQuantity: number;
  readonly price: number;
  readonly total: number;
  readonly fee: number;
  readonly pnl: number | null;
  readonly eventTime: Date;
}

@Component({
  selector: 'app-analysis-page',
  imports: [
    CurrencyPipe,
    DatePipe,
    DecimalPipe,
    PercentPipe,
    ReactiveFormsModule,
    TradingViewWidgetComponent,
  ],
  templateUrl: './analysis-page.component.html',
  styleUrl: './analysis-page.component.scss',
})
export class AnalysisPageComponent {
  private readonly marketData = inject(MarketDataService);
  private readonly coinGeckoInfo = inject(CoinGeckoCoinInfoService);
  private readonly trading = inject(VirtualTradingService);
  private readonly portfolio = inject(PortfolioService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly refreshRequest = new BehaviorSubject(0);
  private readonly favoritePairsStorageKey = 'jogibay.favoritePairs';
  private pairSearchCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private noticeClearTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly exchangeButtons: readonly ExchangeButton[] = [
    { id: 'binance', label: 'Binance', iconSrc: '/Binance.png', enabled: true },
    { id: 'bybit', label: 'Bybit', iconSrc: '/Bybit.png', enabled: true },
    { id: 'okx', label: 'OKX', iconSrc: '/OKX.png', enabled: true },
    { id: 'kraken', label: 'Kraken', iconSrc: '/Kraken.png', enabled: true },
    { id: 'coinbase', label: 'Coinbase', iconSrc: '/Coinbase.png', enabled: true },
    { id: 'mexc', label: 'MEXC', iconSrc: '/MEXC.png', enabled: true },
    { id: 'uniswap', label: 'Uniswap', iconSrc: '/Uniswap.png', enabled: true },
    { id: 'gateio', label: 'Gate.io', iconSrc: '/Gate.io.png', enabled: true },
  ];
  protected readonly marketTabs: readonly MarketTabButton[] = [
    { id: 'chart', label: 'Графік' },
    { id: 'news', label: 'Новини' },
    { id: 'signals', label: 'Сигнали' },
  ];
  protected readonly allocationPresets = [25, 50, 75] as const;
  protected readonly marketForm = new FormGroup({
    exchangeId: new FormControl<ExchangeId>('binance', { nonNullable: true }),
    symbol: new FormControl('BTCUSDT', { nonNullable: true }),
  });
  protected readonly pairSearchControl = new FormControl('BTC / USDT', { nonNullable: true });
  protected readonly pairSearchFilter = signal<PairSearchFilter>('all');
  protected readonly favoritePairSymbols = signal<readonly string[]>([]);
  protected readonly pairSearchOpen = signal(false);
  protected readonly orderForm = new FormGroup({
    side: new FormControl<OrderSide>('buy', { nonNullable: true }),
    orderType: new FormControl<OrderType>('market', { nonNullable: true }),
    totalQuote: new FormControl(250, { nonNullable: true }),
    limitPrice: new FormControl(0, { nonNullable: true }),
    allocationPercent: new FormControl(25, { nonNullable: true }),
    quantity: new FormControl(0.01, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0.00000001)],
    }),
  });
  protected readonly tradeCalculatorForm = new FormGroup({
    amountQuote: new FormControl<number | null>(null),
    takeProfitPrice: new FormControl<number | null>(null),
    stopLossPrice: new FormControl<number | null>(null),
  });
  protected readonly notice = signal<string | null>(null);
  protected readonly noticeVisible = signal(false);
  protected readonly orderPending = signal(false);
  protected readonly selectedExchangeButton = signal<ExchangeId>('binance');
  protected readonly selectedMarketTab = signal<MarketTab>('chart');
  protected readonly selectedTradePanelSide = signal<TradePanelSide>('quote');
  protected readonly selectedOrdersPanelTab = signal<OrdersPanelTab>('open');
  protected readonly selectedOrdersSideFilter = signal<OrdersSideFilter>('all');
  protected readonly selectedOrdersTypeFilter = signal<OrdersTypeFilter>('all');
  protected readonly selectedOrdersDateFilter = signal<OrdersDateFilter>('all');
  private readonly selectedMarketTab$ = toObservable(this.selectedMarketTab);

  protected readonly selectedExchange = toSignal(
    this.marketForm.controls.exchangeId.valueChanges.pipe(
      startWith(this.marketForm.controls.exchangeId.value),
    ),
    { initialValue: this.marketForm.controls.exchangeId.value },
  );
  private readonly selectedSymbol = toSignal(
    this.marketForm.controls.symbol.valueChanges.pipe(startWith(this.marketForm.controls.symbol.value)),
    { initialValue: this.marketForm.controls.symbol.value },
  );
  private readonly pairSearch = toSignal(
    this.pairSearchControl.valueChanges.pipe(startWith(this.pairSearchControl.value)),
    { initialValue: this.pairSearchControl.value },
  );
  protected readonly selectedSide = toSignal(
    this.orderForm.controls.side.valueChanges.pipe(startWith(this.orderForm.controls.side.value)),
    { initialValue: this.orderForm.controls.side.value },
  );
  protected readonly selectedOrderType = toSignal(
    this.orderForm.controls.orderType.valueChanges.pipe(startWith(this.orderForm.controls.orderType.value)),
    { initialValue: this.orderForm.controls.orderType.value },
  );
  protected readonly allocationPercent = toSignal(
    this.orderForm.controls.allocationPercent.valueChanges.pipe(
      startWith(this.orderForm.controls.allocationPercent.value),
    ),
    { initialValue: this.orderForm.controls.allocationPercent.value },
  );
  private readonly selectedLimitPrice = toSignal(
    this.orderForm.controls.limitPrice.valueChanges.pipe(startWith(this.orderForm.controls.limitPrice.value)),
    { initialValue: this.orderForm.controls.limitPrice.value },
  );
  private readonly selectedQuantity = toSignal(
    this.orderForm.controls.quantity.valueChanges.pipe(startWith(this.orderForm.controls.quantity.value)),
    { initialValue: this.orderForm.controls.quantity.value },
  );
  private readonly tradeCalculatorAmountInput = toSignal(
    this.tradeCalculatorForm.controls.amountQuote.valueChanges.pipe(
      startWith(this.tradeCalculatorForm.controls.amountQuote.value),
    ),
    { initialValue: this.tradeCalculatorForm.controls.amountQuote.value },
  );
  private readonly tradeCalculatorTakeProfitInput = toSignal(
    this.tradeCalculatorForm.controls.takeProfitPrice.valueChanges.pipe(
      startWith(this.tradeCalculatorForm.controls.takeProfitPrice.value),
    ),
    { initialValue: this.tradeCalculatorForm.controls.takeProfitPrice.value },
  );
  private readonly tradeCalculatorStopLossInput = toSignal(
    this.tradeCalculatorForm.controls.stopLossPrice.valueChanges.pipe(
      startWith(this.tradeCalculatorForm.controls.stopLossPrice.value),
    ),
    { initialValue: this.tradeCalculatorForm.controls.stopLossPrice.value },
  );

  protected readonly pairs = computed(() => this.marketData.getPairs(this.selectedExchange()));
  protected readonly quoteFilters = computed(() =>
    [...new Set(this.pairs().map((pair) => pair.quoteAsset))].sort(),
  );
  protected readonly filteredPairs = computed(() => {
    const term = this.pairSearch().trim().toLowerCase();
    const compactTerm = this.compactSearchValue(term);
    const filter = this.pairSearchFilter();
    const pairs = this.pairs().filter((pair) => this.matchesPairFilter(pair, filter));

    if (!term) {
      return pairs;
    }

    return pairs.filter((pair) => {
      const searchableValues = [
        pair.symbol,
        pair.baseAsset,
        pair.quoteAsset,
        pair.displayName,
        `${pair.baseAsset}${pair.quoteAsset}`,
        `${pair.baseAsset}/${pair.quoteAsset}`,
      ];

      return searchableValues.some((value) => {
        const normalizedValue = value.toLowerCase();
        return (
          normalizedValue.includes(term) ||
          this.compactSearchValue(normalizedValue).includes(compactTerm)
        );
      });
    });
  });
  protected readonly selectedPair = computed(() =>
    this.pairs().find((pair) => pair.symbol === this.selectedSymbol()),
  );
  protected readonly selectedExchangeLabel = computed(
    () => this.exchangeButtons.find((exchange) => exchange.id === this.selectedExchange())?.label ?? this.selectedExchange(),
  );
  protected readonly portfolioCashBalance = this.portfolio.cashBalance;
  protected readonly portfolioAssetCount = computed(() => this.portfolio.positions().length);
  protected readonly selectedPosition = computed(
    () =>
      this.portfolio
        .positions()
        .find((position) => position.exchangeId === this.selectedExchange() && position.symbol === this.selectedSymbol()) ??
      null,
  );
  protected readonly selectedAssetQuantity = computed(() => this.selectedPosition()?.quantity ?? 0);
  protected readonly allocationAvailable = computed(() =>
    this.selectedSide() === 'buy' ? this.portfolio.cashBalance() : (this.selectedPosition()?.quantity ?? 0),
  );
  protected readonly allocationAsset = computed(() => {
    const pair = this.selectedPair();
    return this.selectedSide() === 'buy' ? (pair?.quoteAsset ?? 'USDT') : (pair?.baseAsset ?? '');
  });
  protected readonly tradingViewSymbol = computed(() => {
    const pair = this.selectedPair();
    return pair?.tradingViewSymbol ?? this.marketData.getTradingViewSymbol('binance', 'BTCUSDT');
  });
  protected readonly tickerState = toSignal(this.createTickerStream(), {
    initialValue: { status: 'loading' } as TickerState,
  });
  protected readonly pairSearchTickers = toSignal(this.createPairSearchTickersStream(), {
    initialValue: {} as Record<string, PairSearchTicker>,
  });
  protected readonly coinGeckoState = toSignal(this.createCoinGeckoStream(), {
    initialValue: { status: 'idle' } as CoinGeckoState,
  });
  protected readonly tradeCalculatorFeeRate = 0.001;
  protected readonly tradeCalculatorEntryPrice = computed(() => {
    const tickerState = this.tickerState();
    return tickerState.status === 'loaded' ? tickerState.ticker.lastPrice : 0;
  });
  protected readonly tradeCalculatorQuoteAmount = computed(() => {
    const amount = Number(this.tradeCalculatorAmountInput());
    return Number.isFinite(amount) ? Math.max(amount, 0) : 0;
  });
  protected readonly tradeCalculatorQuantity = computed(() => {
    const price = this.tradeCalculatorEntryPrice();

    if (price <= 0) {
      return 0;
    }

    return this.toTradeQuantity(this.tradeCalculatorQuoteAmount() / price);
  });
  protected readonly tradeCalculatorFee = computed(() =>
    this.toQuoteValue(this.tradeCalculatorQuoteAmount() * this.tradeCalculatorFeeRate),
  );
  protected readonly tradeCalculatorBreakEvenPrice = computed(() => {
    const entryPrice = this.tradeCalculatorEntryPrice();

    if (entryPrice <= 0) {
      return 0;
    }

    const feeMultiplier = this.selectedSide() === 'buy'
      ? 1 + this.tradeCalculatorFeeRate
      : 1 - this.tradeCalculatorFeeRate;

    return this.toPriceValue(entryPrice * feeMultiplier);
  });
  protected readonly tradeCalculatorTakeProfitPrice = computed(() => {
    const inputPrice = Number(this.tradeCalculatorTakeProfitInput());

    if (Number.isFinite(inputPrice) && inputPrice > 0) {
      return this.toPriceValue(inputPrice);
    }

    const entryPrice = this.tradeCalculatorEntryPrice();

    if (entryPrice <= 0) {
      return 0;
    }

    return this.toPriceValue(entryPrice * (this.selectedSide() === 'buy' ? 1.03 : 0.97));
  });
  protected readonly tradeCalculatorStopLossPrice = computed(() => {
    const inputPrice = Number(this.tradeCalculatorStopLossInput());

    if (Number.isFinite(inputPrice) && inputPrice > 0) {
      return this.toPriceValue(inputPrice);
    }

    const entryPrice = this.tradeCalculatorEntryPrice();

    if (entryPrice <= 0) {
      return 0;
    }

    return this.toPriceValue(entryPrice * (this.selectedSide() === 'buy' ? 0.985 : 1.015));
  });
  protected readonly tradeCalculatorTakeProfitPnl = computed(() =>
    this.calculateTradeCalculatorPnl(this.tradeCalculatorTakeProfitPrice()),
  );
  protected readonly tradeCalculatorStopLossPnl = computed(() =>
    this.calculateTradeCalculatorPnl(this.tradeCalculatorStopLossPrice()),
  );
  protected readonly orderPrice = computed(() => {
    const tickerState = this.tickerState();

    if (this.selectedOrderType() === 'limit') {
      return Math.max(Number(this.selectedLimitPrice()), 0);
    }

    return tickerState.status === 'loaded' ? tickerState.ticker.lastPrice : 0;
  });
  protected readonly estimatedValue = computed(() => {
    const price = this.orderPrice();

    if (price <= 0) {
      return 0;
    }

    return price * this.selectedQuantity();
  });
  protected readonly quoteSpreadPercent = computed(() => {
    const tickerState = this.tickerState();

    if (tickerState.status !== 'loaded') {
      return 0;
    }

    if (tickerState.ticker.quoteVolume >= 1_000_000_000) {
      return 0.0003;
    }

    if (tickerState.ticker.quoteVolume >= 100_000_000) {
      return 0.0007;
    }

    return 0.0012;
  });
  protected readonly orderBook = computed<OrderBookState>(() => {
    const tickerState = this.tickerState();

    if (tickerState.status !== 'loaded' || tickerState.ticker.lastPrice <= 0) {
      return {
        asks: [],
        bids: [],
        askQuantity: 0,
        askTotal: 0,
        bestAsk: 0,
        bestBid: 0,
        bidQuantity: 0,
        bidTotal: 0,
        imbalancePercent: 0,
        midPrice: 0,
      };
    }

    const midPrice = tickerState.ticker.lastPrice;
    const spreadValue = midPrice * Math.max(this.quoteSpreadPercent(), 0.0003);
    const baseQuantity = Math.max(tickerState.ticker.volume / 18000, 0.01);
    const asks = [...this.createOrderBookRows(midPrice + spreadValue / 2, 1, baseQuantity)].reverse();
    const bids = this.createOrderBookRows(midPrice - spreadValue / 2, -1, baseQuantity);
    const askQuantity = asks.reduce((sum, row) => sum + row.quantity, 0);
    const bidQuantity = bids.reduce((sum, row) => sum + row.quantity, 0);
    const totalDepth = askQuantity + bidQuantity;

    return {
      asks,
      bids,
      askQuantity: this.toTradeQuantity(askQuantity),
      askTotal: this.toQuoteValue(asks.reduce((sum, row) => sum + row.total, 0)),
      bestAsk: asks[asks.length - 1]?.price ?? 0,
      bestBid: bids[0]?.price ?? 0,
      bidQuantity: this.toTradeQuantity(bidQuantity),
      bidTotal: this.toQuoteValue(bids.reduce((sum, row) => sum + row.total, 0)),
      imbalancePercent: totalDepth > 0 ? (bidQuantity - askQuantity) / totalDepth : 0,
      midPrice,
    };
  });
  protected readonly selectedPositionPnl = computed(() => {
    const position = this.selectedPosition();
    const tickerState = this.tickerState();

    if (!position || tickerState.status !== 'loaded') {
      return null;
    }

    return (tickerState.ticker.lastPrice - position.averageBuyPrice) * position.quantity;
  });
  protected readonly selectedActiveLimitOrders = computed(() => {
    const exchangeId = this.selectedExchange();
    const symbol = this.selectedSymbol();

    return this.portfolio
      .activeLimitOrders()
      .filter(
        (order) =>
          order.exchangeId === exchangeId &&
          order.symbol === symbol &&
          this.matchesOpenOrdersFilters(order.side, order.createdAt),
      );
  });
  protected readonly selectedPairTradeHistory = computed(() => {
    const exchangeId = this.selectedExchange();
    const symbol = this.selectedSymbol();
    const executedTrades = this.portfolio
      .trades()
      .filter(
        (trade) =>
          trade.exchangeId === exchangeId &&
          trade.symbol === symbol,
      )
      .map((trade) => this.tradeToOrdersHistoryRow(trade));
    const cancelledOrders = this.portfolio
      .cancelledLimitOrders()
      .filter(
        (order) =>
          order.exchangeId === exchangeId &&
          order.symbol === symbol,
      )
      .map((order) => this.cancelledOrderToOrdersHistoryRow(order));

    return [...executedTrades, ...cancelledOrders]
      .filter((row) => this.matchesOrdersFilters(row.side, row.orderType, row.eventTime))
      .sort((firstRow, secondRow) => secondRow.eventTime.getTime() - firstRow.eventTime.getTime())
      .slice(0, 12);
  });
  constructor() {
    if (this.isBrowser) {
      this.favoritePairSymbols.set(this.readFavoritePairs());
    }

    this.destroyRef.onDestroy(() => {
      this.clearNoticeTimer();
      this.clearPairSearchCloseTimer();
    });

    this.marketForm.controls.symbol.valueChanges
      .pipe(startWith(this.marketForm.controls.symbol.value), takeUntilDestroyed(this.destroyRef))
      .subscribe((symbol) => {
        this.syncPairSearchWithSymbol(symbol);
        this.orderForm.controls.limitPrice.setValue(0);
      });

    this.marketForm.controls.exchangeId.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((exchangeId) => {
      const pairs = this.marketData.getPairs(exchangeId);
      const [firstPair] = pairs;
      const selectedSymbol = this.selectedSymbol();
      const matchingPair =
        pairs.find((pair) => pair.symbol === selectedSymbol) ??
        pairs.find((pair) => selectedSymbol.startsWith(pair.baseAsset));

      if (firstPair && !matchingPair) {
        this.marketForm.controls.symbol.setValue(firstPair.symbol);
      } else if (matchingPair && matchingPair.symbol !== selectedSymbol) {
        this.marketForm.controls.symbol.setValue(matchingPair.symbol);
      }
    });

    this.orderForm.controls.totalQuote.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((total) => {
      if (this.selectedOrderType() === 'market') {
        this.syncMarketQuantityWithTotal(total);
      }
    });

    this.orderForm.controls.quantity.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((quantity) => {
      if (this.selectedOrderType() === 'market') {
        this.syncMarketTotalWithQuantity(quantity);
      }
    });

    this.orderForm.controls.limitPrice.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.selectedOrderType() === 'limit') {
        this.syncQuantityWithAllocation();
      }
    });

    effect(() => {
      this.syncLimitPriceWithTicker();
      this.syncTradeCalculatorTargetsWithTicker();
      this.syncQuantityWithAllocation();
    });
  }

  protected openPairSearch(): void {
    this.clearPairSearchCloseTimer();
    this.pairSearchOpen.set(true);
    this.pairSearchControl.setValue('');
  }

  protected closePairSearch(): void {
    this.clearPairSearchCloseTimer();
    this.pairSearchCloseTimer = setTimeout(() => {
      this.pairSearchOpen.set(false);
      this.syncPairSearchWithSymbol(this.marketForm.controls.symbol.value);
      this.pairSearchCloseTimer = null;
    }, 100);
  }

  protected togglePairSearch(input: HTMLInputElement): void {
    this.clearPairSearchCloseTimer();

    if (this.pairSearchOpen()) {
      this.pairSearchOpen.set(false);
      this.syncPairSearchWithSymbol(this.marketForm.controls.symbol.value);
      return;
    }

    input.focus();
    this.openPairSearch();
  }

  protected selectPair(pair: MarketPair, input: HTMLInputElement): void {
    this.clearPairSearchCloseTimer();
    this.marketForm.controls.symbol.setValue(pair.symbol);
    this.pairSearchControl.setValue(pair.displayName);
    this.pairSearchOpen.set(false);
    input.blur();

    if (this.isBrowser) {
      requestAnimationFrame(() => {
        input.blur();

        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
    }
  }

  protected coinIconUrl(pair: MarketPair): string {
    return `/assets/crypto-icons/${pair.baseAsset.toLowerCase()}.svg`;
  }

  protected handleCoinIconError(event: Event): void {
    const image = event.target as HTMLImageElement;
    image.onerror = null;
    image.src = '/assets/crypto-icons/generic.svg';
  }

  protected setPairSearchFilter(filter: PairSearchFilter): void {
    this.pairSearchFilter.set(filter);
  }

  protected quoteFilterId(quoteAsset: string): string {
    return `quote:${quoteAsset}`;
  }

  protected isFavoritePair(pair: MarketPair): boolean {
    return this.favoritePairSymbols().includes(pair.symbol);
  }

  protected pairSearchTicker(pair: MarketPair): PairSearchTicker | null {
    return this.pairSearchTickers()[pair.symbol] ?? null;
  }

  protected toggleFavoritePair(pair: MarketPair, event: Event): void {
    event.preventDefault();
    event.stopPropagation();

    const favorites = this.favoritePairSymbols();
    const nextFavorites = favorites.includes(pair.symbol)
      ? favorites.filter((symbol) => symbol !== pair.symbol)
      : [...favorites, pair.symbol];

    this.favoritePairSymbols.set(nextFavorites);
    this.persistFavoritePairs(nextFavorites);
  }

  protected refreshTicker(): void {
    this.refreshRequest.next(Date.now());
  }

  protected selectExchange(exchangeId: ExchangeId): void {
    this.selectedExchangeButton.set(exchangeId);

    const exchange = this.exchangeButtons.find((item) => item.id === exchangeId);

    if (exchange?.enabled) {
      this.marketForm.controls.exchangeId.setValue(exchangeId);
    }
  }

  protected scrollExchangeStrip(strip: HTMLElement): void {
    const maxScrollLeft = strip.scrollWidth - strip.clientWidth;

    if (maxScrollLeft <= 0) {
      return;
    }

    const firstExchangeShell = strip.querySelector<HTMLElement>('.exchange-button-shell:not(.exchange-scroll-shell)');
    const stripStyles = getComputedStyle(strip);
    const gap = Number.parseFloat(stripStyles.columnGap || stripStyles.gap) || 0;
    const scrollStep = firstExchangeShell ? firstExchangeShell.offsetWidth + gap : strip.clientWidth * 0.6;
    const nextScrollLeft =
      strip.scrollLeft >= maxScrollLeft - 4
        ? 0
        : Math.min(Math.ceil((strip.scrollLeft + 1) / scrollStep) * scrollStep, maxScrollLeft);

    strip.scrollTo({ left: nextScrollLeft, behavior: 'smooth' });
  }

  protected setSide(side: OrderSide): void {
    this.orderForm.controls.side.setValue(side);
  }

  protected setOrderType(orderType: OrderType): void {
    this.orderForm.controls.orderType.setValue(orderType);
  }

  protected useOrderBookPrice(price: number): void {
    const limitPrice = this.toPriceValue(price);

    if (limitPrice <= 0 || this.selectedOrderType() !== 'limit') {
      return;
    }

    this.orderForm.controls.limitPrice.setValue(limitPrice);
  }

  protected setAllocationPercent(percent: number): void {
    this.orderForm.controls.allocationPercent.setValue(percent);
  }

  protected coinGeckoCategorySummary(coin: CoinGeckoCoinInfo): string {
    return coin.categories.length ? coin.categories.join(' · ') : 'Категорії не вказані';
  }

  protected coinGeckoShortDescription(coin: CoinGeckoCoinInfo): string {
    if (!coin.description) {
      return 'CoinGecko не повернув короткий опис для цієї монети.';
    }

    return coin.description.length > 260 ? `${coin.description.slice(0, 260).trim()}...` : coin.description;
  }

  protected compactUsd(value: number | null): string {
    if (value === null) {
      return 'Немає даних';
    }

    return new Intl.NumberFormat('en-US', {
      currency: 'USD',
      maximumFractionDigits: 1,
      notation: 'compact',
      style: 'currency',
    }).format(value);
  }

  protected liquidityLabel(quoteVolume: number): string {
    if (quoteVolume >= 1_000_000_000) {
      return 'Висока';
    }

    if (quoteVolume >= 100_000_000) {
      return 'Середня';
    }

    return 'Низька';
  }

  protected orderSideLabel(side: OrderSide): string {
    return side === 'buy' ? 'Купівля' : 'Продаж';
  }

  protected orderTypeLabel(orderType: OrderType): string {
    return orderType === 'market' ? 'Маркет' : 'Ліміт';
  }

  protected orderStatusLabel(status: PortfolioOrderStatus): string {
    switch (status) {
      case 'active':
        return 'Відкритий';
      case 'executed':
        return 'Виконано';
      case 'cancelled':
        return 'Скасовано';
    }
  }

  protected cancelLimitOrder(orderId: string): void {
    this.clearNoticeTimer();
    const cancelledOrder = this.portfolio.cancelLimitOrder(orderId);

    if (!cancelledOrder) {
      this.notice.set('Лімітний ордер вже не активний.');
      this.noticeVisible.set(true);
      this.scheduleNoticeClear();
      return;
    }

    this.notice.set(
      `Скасовано лімітний ордер ${cancelledOrder.baseAsset} / ${cancelledOrder.quoteAsset}.`,
    );
    this.noticeVisible.set(true);
    this.scheduleNoticeClear();
  }

  protected submitOrder(): void {
    this.clearNoticeTimer();
    this.noticeVisible.set(false);
    const orderType = this.selectedOrderType();
    const limitPrice = Number(this.orderForm.controls.limitPrice.value);

    if (this.orderForm.invalid) {
      this.noticeVisible.set(true);
      this.notice.set('Вкажіть коректну кількість для віртуальної угоди.');
      return;
    }

    if (orderType === 'limit' && (!Number.isFinite(limitPrice) || limitPrice <= 0)) {
      this.noticeVisible.set(true);
      this.notice.set('Вкажіть коректну ціну монети для лімітної угоди.');
      return;
    }

    this.orderPending.set(true);

    if (orderType === 'limit') {
      this.trading
        .createLimitOrder({
          exchangeId: this.selectedExchange(),
          symbol: this.selectedSymbol(),
          side: this.orderForm.controls.side.value,
          quantity: this.orderForm.controls.quantity.value,
          price: limitPrice,
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (result) => {
            const action = result.order.side === 'buy' ? 'купівлю' : 'продаж';
            this.notice.set(
              `Створено лімітний ордер на ${action}: ${result.order.quantity} ${result.order.baseAsset} за ${result.order.price.toFixed(2)} ${result.order.quoteAsset}.`,
            );
            this.noticeVisible.set(true);
            this.scheduleNoticeClear();
            this.orderPending.set(false);
          },
          error: (error: unknown) => {
            this.notice.set(error instanceof Error ? error.message : 'Не вдалося створити лімітний ордер.');
            this.noticeVisible.set(true);
            this.orderPending.set(false);
          },
        });
      return;
    }

    this.trading
      .executeMarketOrder({
        exchangeId: this.selectedExchange(),
        symbol: this.selectedSymbol(),
        side: this.orderForm.controls.side.value,
        quantity: this.orderForm.controls.quantity.value,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          const action = result.order.side === 'buy' ? 'купівлю' : 'продаж';
          this.notice.set(
            `Виконано віртуальну ${action}: ${result.order.quantity} ${result.order.baseAsset} за ${result.order.price.toFixed(2)} ${result.order.quoteAsset}.`,
          );
          this.noticeVisible.set(true);
          this.scheduleNoticeClear();
          this.orderPending.set(false);
        },
        error: (error: unknown) => {
          this.notice.set(error instanceof Error ? error.message : 'Не вдалося виконати віртуальну угоду.');
          this.noticeVisible.set(true);
          this.orderPending.set(false);
        },
      });
  }

  private createTickerStream(): Observable<TickerState> {
    if (!this.isBrowser) {
      return of({ status: 'loading' });
    }

    return combineLatest([
      this.marketForm.controls.exchangeId.valueChanges.pipe(
        startWith(this.marketForm.controls.exchangeId.value),
      ),
      this.marketForm.controls.symbol.valueChanges.pipe(startWith(this.marketForm.controls.symbol.value)),
      this.refreshRequest.asObservable(),
    ]).pipe(
      switchMap(([exchangeId, symbol]) =>
        this.marketData.getTicker(exchangeId, symbol).pipe(
          tap((ticker) => this.handleTriggeredLimitOrders(ticker)),
          map((ticker) => ({ status: 'loaded', ticker }) as TickerState),
          catchError(() =>
            of({
              status: 'error',
              message: 'Не вдалося отримати ринкові дані. Спробуйте оновити пізніше.',
            } as TickerState),
          ),
        ),
      ),
    );
  }

  private createPairSearchTickersStream(): Observable<Record<string, PairSearchTicker>> {
    if (!this.isBrowser) {
      return of({});
    }

    return this.marketForm.controls.exchangeId.valueChanges.pipe(
      startWith(this.marketForm.controls.exchangeId.value),
      switchMap((exchangeId) => {
        const pairs = this.marketData.getPairs(exchangeId);

        if (pairs.length === 0) {
          return of({});
        }

        return forkJoin(
          pairs.map((pair) =>
            this.marketData.getTicker(exchangeId, pair.symbol).pipe(
              map((ticker) => ({ pair, ticker })),
              catchError(() => of(null)),
            ),
          ),
        ).pipe(
          map((rows) =>
            rows.reduce<Record<string, PairSearchTicker>>((tickers, row) => {
              if (row) {
                tickers[row.pair.symbol] = {
                  lastPrice: row.ticker.lastPrice,
                  priceChangePercent: row.ticker.priceChangePercent,
                };
              }

              return tickers;
            }, {}),
          ),
        );
      }),
    );
  }

  private handleTriggeredLimitOrders(ticker: MarketTicker): void {
    const executedOrders = this.portfolio.executeTriggeredLimitOrders(
      ticker.exchangeId,
      ticker.symbol,
      ticker.lastPrice,
    );

    if (executedOrders.length === 0) {
      return;
    }

    const firstOrder = executedOrders[0];

    if (!firstOrder) {
      return;
    }

    const action = firstOrder.order.side === 'buy' ? 'купівлю' : 'продаж';
    const suffix = executedOrders.length > 1 ? ` та ще ${executedOrders.length - 1}` : '';

    this.clearNoticeTimer();
    this.notice.set(
      `Виконано лімітний ордер на ${action}: ${firstOrder.order.quantity} ${firstOrder.order.baseAsset} за ${firstOrder.order.price.toFixed(2)} ${firstOrder.order.quoteAsset}${suffix}.`,
    );
    this.noticeVisible.set(true);
    this.scheduleNoticeClear();
  }

  private createCoinGeckoStream(): Observable<CoinGeckoState> {
    if (!this.isBrowser) {
      return of({ status: 'idle' });
    }

    return combineLatest([
      this.selectedMarketTab$,
      this.marketForm.controls.exchangeId.valueChanges.pipe(startWith(this.marketForm.controls.exchangeId.value)),
      this.marketForm.controls.symbol.valueChanges.pipe(startWith(this.marketForm.controls.symbol.value)),
    ]).pipe(
      switchMap(([tab, exchangeId, symbol]) => {
        if (tab !== 'news') {
          return of({ status: 'idle' } as CoinGeckoState);
        }

        const pair = this.marketData.getPairs(exchangeId).find((item) => item.symbol === symbol);
        const baseAsset = pair?.baseAsset ?? symbol.replace(/(USDT|USD)$/i, '');

        return this.coinGeckoInfo.getCoinInfoByAsset(baseAsset).pipe(
          map((coin) => ({ status: 'loaded', coin }) as CoinGeckoState),
          startWith({ status: 'loading' } as CoinGeckoState),
          catchError(() =>
            of({
              status: 'error',
              message: 'Не вдалося отримати дані CoinGecko для цієї монети. Спробуйте відкрити вкладку пізніше.',
            } as CoinGeckoState),
          ),
        );
      }),
    );
  }

  private syncPairSearchWithSymbol(symbol: string): void {
    const pair = this.pairs().find((item) => item.symbol === symbol);

    if (pair && this.pairSearchControl.value !== pair.displayName) {
      this.pairSearchControl.setValue(pair.displayName);
    }
  }

  private compactSearchValue(value: string): string {
    return value.replace(/[\s/_-]/g, '');
  }

  private matchesPairFilter(pair: MarketPair, filter: PairSearchFilter): boolean {
    if (filter === 'favorites') {
      return this.isFavoritePair(pair);
    }

    if (filter === 'usd') {
      return pair.quoteAsset.includes('USD');
    }

    return filter.startsWith('quote:') ? pair.quoteAsset === filter.slice(6) : true;
  }

  private syncQuantityWithAllocation(): void {
    const percent = Math.min(Math.max(Number(this.allocationPercent()), 0), 100) / 100;
    const price = this.orderPrice();

    if (price <= 0) {
      return;
    }

    let quantity: number;

    if (this.selectedSide() === 'buy') {
      const quoteAmount = this.portfolio.cashBalance() * percent;

      if (this.selectedOrderType() === 'market') {
        this.orderForm.controls.totalQuote.setValue(this.toQuoteValue(quoteAmount), { emitEvent: false });
      }

      quantity = quoteAmount / price;
    } else {
      quantity = (this.selectedPosition()?.quantity ?? 0) * percent;

      if (this.selectedOrderType() === 'market') {
        this.orderForm.controls.totalQuote.setValue(this.toQuoteValue(quantity * price), { emitEvent: false });
      }
    }

    this.orderForm.controls.quantity.setValue(this.toTradeQuantity(quantity));
  }

  private syncMarketQuantityWithTotal(total: number): void {
    const price = this.orderPrice();

    if (price <= 0) {
      return;
    }

    this.orderForm.controls.quantity.setValue(this.toTradeQuantity(Number(total) / price));
  }

  private syncMarketTotalWithQuantity(quantity: number): void {
    const price = this.orderPrice();
    const nextTotal = Number(quantity) * price;

    if (price <= 0 || !Number.isFinite(nextTotal)) {
      return;
    }

    this.orderForm.controls.totalQuote.setValue(this.toQuoteValue(nextTotal), { emitEvent: false });
  }

  private syncLimitPriceWithTicker(): void {
    const tickerState = this.tickerState();

    if (tickerState.status !== 'loaded' || tickerState.ticker.lastPrice <= 0) {
      return;
    }

    if (Number(this.orderForm.controls.limitPrice.value) <= 0) {
      this.orderForm.controls.limitPrice.setValue(this.toPriceValue(tickerState.ticker.lastPrice));
    }
  }

  private syncTradeCalculatorTargetsWithTicker(): void {
    const tickerState = this.tickerState();

    if (tickerState.status !== 'loaded' || tickerState.ticker.lastPrice <= 0) {
      return;
    }

    const currentPrice = this.toPriceValue(tickerState.ticker.lastPrice);

    if (Number(this.tradeCalculatorForm.controls.takeProfitPrice.value) !== currentPrice) {
      this.tradeCalculatorForm.controls.takeProfitPrice.setValue(currentPrice);
    }

    if (Number(this.tradeCalculatorForm.controls.stopLossPrice.value) !== currentPrice) {
      this.tradeCalculatorForm.controls.stopLossPrice.setValue(currentPrice);
    }
  }

  private calculateTradeCalculatorPnl(exitPrice: number): number {
    const entryPrice = this.tradeCalculatorEntryPrice();
    const quantity = this.tradeCalculatorQuantity();

    if (entryPrice <= 0 || exitPrice <= 0 || quantity <= 0) {
      return 0;
    }

    const grossPnl = this.selectedSide() === 'buy'
      ? (exitPrice - entryPrice) * quantity
      : (entryPrice - exitPrice) * quantity;
    const roundTripFees = this.tradeCalculatorQuoteAmount() * this.tradeCalculatorFeeRate * 2;

    return this.toSignedQuoteValue(grossPnl - roundTripFees);
  }

  private matchesOrdersFilters(side: OrderSide, orderType: OrderType, eventTime: Date): boolean {
    const sideFilter = this.selectedOrdersSideFilter();
    const typeFilter = this.selectedOrdersTypeFilter();

    return (
      (sideFilter === 'all' || side === sideFilter) &&
      (typeFilter === 'all' || orderType === typeFilter) &&
      this.matchesOrdersDateFilter(eventTime)
    );
  }

  private matchesOpenOrdersFilters(side: OrderSide, eventTime: Date): boolean {
    const sideFilter = this.selectedOrdersSideFilter();

    return (sideFilter === 'all' || side === sideFilter) && this.matchesOrdersDateFilter(eventTime);
  }

  private matchesOrdersDateFilter(eventTime: Date): boolean {
    const filter = this.selectedOrdersDateFilter();

    if (filter === 'all') {
      return true;
    }

    const eventTimestamp = eventTime.getTime();

    if (!Number.isFinite(eventTimestamp)) {
      return false;
    }

    const now = new Date();

    if (filter === 'today') {
      return (
        eventTime.getFullYear() === now.getFullYear() &&
        eventTime.getMonth() === now.getMonth() &&
        eventTime.getDate() === now.getDate()
      );
    }

    return eventTimestamp >= now.getTime() - 7 * 24 * 60 * 60 * 1000;
  }

  private tradeToOrdersHistoryRow(trade: PortfolioTradeHistoryItem): OrdersHistoryRow {
    return {
      id: trade.id,
      exchangeId: trade.exchangeId,
      baseAsset: trade.baseAsset,
      quoteAsset: trade.quoteAsset,
      side: trade.side,
      orderType: trade.orderType,
      status: 'executed',
      quantity: trade.quantity,
      filledQuantity: trade.quantity,
      remainingQuantity: 0,
      price: trade.price,
      total: trade.total,
      fee: trade.fee,
      pnl: trade.pnl,
      eventTime: trade.executedAt,
    };
  }

  private cancelledOrderToOrdersHistoryRow(order: PortfolioCancelledLimitOrder): OrdersHistoryRow {
    return {
      id: order.id,
      exchangeId: order.exchangeId,
      baseAsset: order.baseAsset,
      quoteAsset: order.quoteAsset,
      side: order.side,
      orderType: order.orderType,
      status: 'cancelled',
      quantity: order.quantity,
      filledQuantity: 0,
      remainingQuantity: order.quantity,
      price: order.price,
      total: order.total,
      fee: 0,
      pnl: null,
      eventTime: order.cancelledAt,
    };
  }

  private toTradeQuantity(quantity: number): number {
    return Math.floor(Math.max(quantity, 0) * 100000000) / 100000000;
  }

  private toQuoteValue(value: number): number {
    return Math.floor(Math.max(value, 0) * 100) / 100;
  }

  private toSignedQuoteValue(value: number): number {
    if (!Number.isFinite(value)) {
      return 0;
    }

    const sign = value < 0 ? -1 : 1;
    return sign * Math.floor(Math.abs(value) * 100) / 100;
  }

  private toPriceValue(value: number): number {
    return Math.floor(Math.max(value, 0) * 100000000) / 100000000;
  }

  private createOrderBookRows(startPrice: number, direction: 1 | -1, baseQuantity: number): readonly OrderBookRow[] {
    const quantityMultipliers = [1.42, 0.96, 1.23, 0.78, 1.08, 1.31, 0.89];
    const rows = quantityMultipliers.map((multiplier, index) => {
      const price = this.toPriceValue(startPrice + direction * startPrice * 0.00034 * index);
      const quantity = this.toTradeQuantity(baseQuantity * multiplier * (1 + index * 0.08));

      return {
        price,
        quantity,
        total: this.toQuoteValue(price * quantity),
        depth: 0,
      };
    });
    const maxQuantity = Math.max(...rows.map((row) => row.quantity), 1);

    return rows.map((row) => ({
      ...row,
      depth: Math.max(14, Math.min(100, (row.quantity / maxQuantity) * 100)),
    }));
  }

  private readFavoritePairs(): readonly string[] {
    try {
      const value = localStorage.getItem(this.favoritePairsStorageKey);
      const parsedValue = value ? JSON.parse(value) : [];
      return Array.isArray(parsedValue) ? parsedValue.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  }

  private persistFavoritePairs(favorites: readonly string[]): void {
    if (this.isBrowser) {
      localStorage.setItem(this.favoritePairsStorageKey, JSON.stringify(favorites));
    }
  }

  private clearPairSearchCloseTimer(): void {
    if (this.pairSearchCloseTimer) {
      clearTimeout(this.pairSearchCloseTimer);
      this.pairSearchCloseTimer = null;
    }
  }

  private scheduleNoticeClear(): void {
    this.clearNoticeTimer();
    this.noticeClearTimer = setTimeout(() => {
      this.noticeVisible.set(false);
      this.noticeClearTimer = null;
    }, 3500);
  }

  private clearNoticeTimer(): void {
    if (this.noticeClearTimer) {
      clearTimeout(this.noticeClearTimer);
      this.noticeClearTimer = null;
    }
  }
}
