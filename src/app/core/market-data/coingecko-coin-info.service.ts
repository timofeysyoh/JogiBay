import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, shareReplay, throwError } from 'rxjs';

interface CoinGeckoCoinResponse {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly description?: {
    readonly en?: string;
  };
  readonly categories?: readonly string[];
  readonly image?: {
    readonly small?: string;
    readonly large?: string;
  };
  readonly links?: {
    readonly homepage?: readonly string[];
    readonly blockchain_site?: readonly string[];
  };
  readonly sentiment_votes_up_percentage?: number | null;
  readonly sentiment_votes_down_percentage?: number | null;
  readonly market_cap_rank?: number | null;
  readonly last_updated?: string | null;
  readonly market_data?: {
    readonly market_cap?: {
      readonly usd?: number;
    };
    readonly fully_diluted_valuation?: {
      readonly usd?: number;
    };
    readonly total_volume?: {
      readonly usd?: number;
    };
    readonly circulating_supply?: number | null;
    readonly total_supply?: number | null;
    readonly max_supply?: number | null;
    readonly ath?: {
      readonly usd?: number;
    };
    readonly ath_change_percentage?: {
      readonly usd?: number;
    };
    readonly price_change_percentage_7d?: number | null;
    readonly price_change_percentage_7d_in_currency?: {
      readonly usd?: number | null;
    };
  };
}

export interface CoinGeckoCoinInfo {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly description: string;
  readonly categories: readonly string[];
  readonly imageUrl: string | null;
  readonly homepageUrl: string | null;
  readonly blockchainUrl: string | null;
  readonly sentimentUpPercentage: number | null;
  readonly sentimentDownPercentage: number | null;
  readonly marketCapRank: number | null;
  readonly lastUpdated: Date | null;
  readonly marketCapUsd: number | null;
  readonly fullyDilutedValuationUsd: number | null;
  readonly totalVolumeUsd: number | null;
  readonly circulatingSupply: number | null;
  readonly totalSupply: number | null;
  readonly maxSupply: number | null;
  readonly athUsd: number | null;
  readonly athChangePercentageUsd: number | null;
  readonly priceChangePercentage7d: number | null;
}

const COINGECKO_IDS_BY_ASSET = new Map<string, string>([
  ['BTC', 'bitcoin'],
  ['ETH', 'ethereum'],
  ['BNB', 'binancecoin'],
  ['SOL', 'solana'],
]);

@Injectable({ providedIn: 'root' })
export class CoinGeckoCoinInfoService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = 'https://api.coingecko.com/api/v3';
  private readonly cache = new Map<string, Observable<CoinGeckoCoinInfo>>();

  getCoinInfoByAsset(asset: string): Observable<CoinGeckoCoinInfo> {
    const coinId = COINGECKO_IDS_BY_ASSET.get(asset.toUpperCase());

    if (!coinId) {
      return throwError(() => new Error(`CoinGecko coin id is not mapped for ${asset}.`));
    }

    const cachedRequest = this.cache.get(coinId);

    if (cachedRequest) {
      return cachedRequest;
    }

    const params = new HttpParams()
      .set('localization', 'false')
      .set('tickers', 'false')
      .set('market_data', 'true')
      .set('community_data', 'false')
      .set('developer_data', 'false')
      .set('sparkline', 'false');

    const request = this.http
      .get<CoinGeckoCoinResponse>(`${this.apiBaseUrl}/coins/${coinId}`, { params })
      .pipe(
        map((coin) => this.mapCoinInfo(coin)),
        shareReplay({ bufferSize: 1, refCount: false }),
      );

    this.cache.set(coinId, request);
    return request;
  }

  private mapCoinInfo(coin: CoinGeckoCoinResponse): CoinGeckoCoinInfo {
    return {
      id: coin.id,
      symbol: coin.symbol.toUpperCase(),
      name: coin.name,
      description: this.toPlainText(coin.description?.en ?? ''),
      categories: coin.categories?.filter(Boolean).slice(0, 5) ?? [],
      imageUrl: coin.image?.large ?? coin.image?.small ?? null,
      homepageUrl: this.firstValidUrl(coin.links?.homepage),
      blockchainUrl: this.firstValidUrl(coin.links?.blockchain_site),
      sentimentUpPercentage: this.toNullableNumber(coin.sentiment_votes_up_percentage),
      sentimentDownPercentage: this.toNullableNumber(coin.sentiment_votes_down_percentage),
      marketCapRank: this.toNullableNumber(coin.market_cap_rank),
      lastUpdated: coin.last_updated ? new Date(coin.last_updated) : null,
      marketCapUsd: this.toNullableNumber(coin.market_data?.market_cap?.usd),
      fullyDilutedValuationUsd: this.toNullableNumber(coin.market_data?.fully_diluted_valuation?.usd),
      totalVolumeUsd: this.toNullableNumber(coin.market_data?.total_volume?.usd),
      circulatingSupply: this.toNullableNumber(coin.market_data?.circulating_supply),
      totalSupply: this.toNullableNumber(coin.market_data?.total_supply),
      maxSupply: this.toNullableNumber(coin.market_data?.max_supply),
      athUsd: this.toNullableNumber(coin.market_data?.ath?.usd),
      athChangePercentageUsd: this.toNullableNumber(coin.market_data?.ath_change_percentage?.usd),
      priceChangePercentage7d: this.toNullableNumber(
        coin.market_data?.price_change_percentage_7d_in_currency?.usd ??
          coin.market_data?.price_change_percentage_7d,
      ),
    };
  }

  private toPlainText(value: string): string {
    return value
      .replace(/<[^>]*>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private firstValidUrl(urls: readonly string[] | undefined): string | null {
    return urls?.find((url) => url.trim().startsWith('http')) ?? null;
  }

  private toNullableNumber(value: number | null | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
}
