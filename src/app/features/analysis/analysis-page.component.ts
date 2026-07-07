import { CurrencyPipe, DatePipe, DecimalPipe, PercentPipe, isPlatformBrowser } from '@angular/common';
import { Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  BehaviorSubject,
  Observable,
  catchError,
  combineLatest,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import { ExchangeId, MarketPair, MarketTicker } from '../../core/market-data/market-data.models';
import { MarketDataService } from '../../core/market-data/market-data.service';
import { OrderSide, PortfolioService } from '../../core/portfolio/portfolio.service';
import { VirtualTradingService } from '../../core/trading/virtual-trading.service';
import { TradingViewWidgetComponent } from '../../shared/trading-view-widget/trading-view-widget.component';

type TickerState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly ticker: MarketTicker }
  | { readonly status: 'error'; readonly message: string };
type PairSearchFilter = 'all' | 'favorites' | 'usd' | string;
type MarketTab = 'chart' | 'news' | 'signals';
type OrderType = 'market' | 'limit';
type TradePanelSide = 'quote' | 'order';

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
  protected readonly notice = signal<string | null>(null);
  protected readonly noticeVisible = signal(false);
  protected readonly orderPending = signal(false);
  protected readonly selectedExchangeButton = signal<ExchangeId>('binance');
  protected readonly selectedMarketTab = signal<MarketTab>('chart');
  protected readonly selectedTradePanelSide = signal<TradePanelSide>('quote');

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
  protected readonly selectedPosition = computed(
    () =>
      this.portfolio
        .positions()
        .find((position) => position.exchangeId === this.selectedExchange() && position.symbol === this.selectedSymbol()) ??
      null,
  );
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

  protected setSide(side: OrderSide): void {
    this.orderForm.controls.side.setValue(side);
  }

  protected setOrderType(orderType: OrderType): void {
    this.orderForm.controls.orderType.setValue(orderType);
  }

  protected setAllocationPercent(percent: number): void {
    this.orderForm.controls.allocationPercent.setValue(percent);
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

    this.trading
      .executeMarketOrder({
        exchangeId: this.selectedExchange(),
        symbol: this.selectedSymbol(),
        side: this.orderForm.controls.side.value,
        quantity: this.orderForm.controls.quantity.value,
        price: orderType === 'limit' ? limitPrice : undefined,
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

  private toTradeQuantity(quantity: number): number {
    return Math.floor(Math.max(quantity, 0) * 100000000) / 100000000;
  }

  private toQuoteValue(value: number): number {
    return Math.floor(Math.max(value, 0) * 100) / 100;
  }

  private toPriceValue(value: number): number {
    return Math.floor(Math.max(value, 0) * 100000000) / 100000000;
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
