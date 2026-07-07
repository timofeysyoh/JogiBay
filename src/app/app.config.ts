import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { BinanceMarketDataProvider } from './core/market-data/binance-market-data.provider';
import { CHART_EXCHANGE_MARKET_DATA_PROVIDERS } from './core/market-data/chart-exchange-market-data.providers';
import { MARKET_DATA_PROVIDERS } from './core/market-data/market-data-provider';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withFetch()),
    provideClientHydration(withEventReplay()),
    BinanceMarketDataProvider,
    {
      provide: MARKET_DATA_PROVIDERS,
      useExisting: BinanceMarketDataProvider,
      multi: true,
    },
    ...CHART_EXCHANGE_MARKET_DATA_PROVIDERS,
  ]
};
