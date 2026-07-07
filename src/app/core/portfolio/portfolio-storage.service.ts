import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';

import { PortfolioState } from './portfolio.models';

const STORAGE_KEY = 'jogibay.portfolio.v1';
const INITIAL_CASH_BALANCE = 10_000;

function defaultState(): PortfolioState {
  return {
    cashBalance: INITIAL_CASH_BALANCE,
    positions: [],
  };
}

function cloneState(state: PortfolioState): PortfolioState {
  return {
    cashBalance: state.cashBalance,
    positions: state.positions.map((position) => ({ ...position })),
  };
}

function isPortfolioState(value: unknown): value is PortfolioState {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<PortfolioState>;
  return typeof candidate.cashBalance === 'number' && Array.isArray(candidate.positions);
}

@Injectable({ providedIn: 'root' })
export class PortfolioStorageService {
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  load(): PortfolioState {
    if (!this.isBrowser) {
      return defaultState();
    }

    const rawValue = this.document.defaultView?.localStorage.getItem(STORAGE_KEY);

    if (!rawValue) {
      return defaultState();
    }

    try {
      const parsedValue: unknown = JSON.parse(rawValue);
      return isPortfolioState(parsedValue) ? cloneState(parsedValue) : defaultState();
    } catch {
      return defaultState();
    }
  }

  save(state: PortfolioState): void {
    if (!this.isBrowser) {
      return;
    }

    this.document.defaultView?.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  clear(): PortfolioState {
    const state = defaultState();

    if (this.isBrowser) {
      this.document.defaultView?.localStorage.removeItem(STORAGE_KEY);
    }

    return state;
  }
}
