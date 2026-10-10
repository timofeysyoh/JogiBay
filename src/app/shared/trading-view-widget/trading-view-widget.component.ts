import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  AfterViewInit,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  PLATFORM_ID,
  SimpleChanges,
  inject,
} from '@angular/core';

interface TradingViewWidgetConstructor {
  new (options: Record<string, unknown>): unknown;
}

interface TradingViewWindow extends Window {
  TradingView?: {
    widget: TradingViewWidgetConstructor;
  };
}

const TRADING_VIEW_SCRIPT_ID = 'tradingview-widget-script';

@Component({
  selector: 'app-trading-view-widget',
  template: `
    <div class="chart-frame">
      <div [id]="containerId" class="trading-view-container"></div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      z-index: 0;
      min-height: 0;
      overflow: hidden;
      contain: layout paint;
    }

    .chart-frame,
    .trading-view-container {
      position: relative;
      z-index: 0;
      width: 100%;
      height: 100%;
      min-height: 0;
      overflow: hidden;
    }

    .chart-frame {
      border: 0;
      border-radius: 0;
      background: #0c0c0c;
    }

    :host ::ng-deep .trading-view-container iframe {
      display: block;
      max-width: 100%;
      max-height: 100%;
    }

    :host(.chart-attached) .chart-frame {
      border-top-left-radius: 0;
      border-top-right-radius: 0;
    }

    .chart-fallback {
      display: grid;
      min-height: 100%;
      place-items: center;
      color: var(--muted-text);
      padding: 24px;
      text-align: center;
    }
  `,
})
export class TradingViewWidgetComponent implements AfterViewInit, OnChanges, OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private scriptPromise: Promise<void> | null = null;
  private viewReady = false;
  private destroyed = false;

  @Input({ required: true }) symbol = '';
  @Input() interval = '60';

  readonly containerId = 'jogibay-tradingview-widget';

  ngAfterViewInit(): void {
    this.viewReady = true;
    void this.renderWidget();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (this.viewReady && (changes['symbol'] || changes['interval'])) {
      void this.renderWidget();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  private async renderWidget(): Promise<void> {
    if (!this.isBrowser || !this.symbol) {
      return;
    }

    try {
      await this.loadTradingViewScript();
    } catch {
      this.showFallback();
      return;
    }

    if (this.destroyed) {
      return;
    }

    const win = this.document.defaultView as TradingViewWindow | null;
    const container = this.document.getElementById(this.containerId);

    if (!win?.TradingView || !container) {
      return;
    }

    container.innerHTML = '';

    new win.TradingView.widget({
      autosize: true,
      symbol: this.symbol,
      interval: this.interval,
      timezone: 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      toolbar_bg: '#151916',
      enable_publishing: false,
      allow_symbol_change: false,
      hide_side_toolbar: false,
      container_id: this.containerId,
    });
  }

  private showFallback(): void {
    const container = this.document.getElementById(this.containerId);

    if (!container) {
      return;
    }

    container.innerHTML =
      '<div class="chart-fallback">TradingView зараз недоступний. Ринкова ціна і демо-угоди залишаються активними.</div>';
  }

  private loadTradingViewScript(): Promise<void> {
    const win = this.document.defaultView as TradingViewWindow | null;

    if (win?.TradingView) {
      return Promise.resolve();
    }

    if (this.scriptPromise) {
      return this.scriptPromise;
    }

    this.scriptPromise = new Promise((resolve, reject) => {
      const existingScript = this.document.getElementById(TRADING_VIEW_SCRIPT_ID) as
        | HTMLScriptElement
        | null;

      if (existingScript) {
        existingScript.addEventListener('load', () => resolve(), { once: true });
        existingScript.addEventListener('error', () => reject(), { once: true });
        return;
      }

      const script = this.document.createElement('script');
      script.id = TRADING_VIEW_SCRIPT_ID;
      script.src = 'https://s3.tradingview.com/tv.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject();
      this.document.body.appendChild(script);
    });

    return this.scriptPromise;
  }
}
