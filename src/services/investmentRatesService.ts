import { DEFAULT_MARKET_RATES, type MarketRates } from '../lib/investments';

let memoryRatesCache: { rates: MarketRates; fetchedAt: number } | null = null;
const MEMORY_CACHE_MS = 10 * 60 * 1000;

export async function fetchOfficialMarketRates(
  forceRefresh = false
): Promise<MarketRates> {
  if (
    !forceRefresh &&
    memoryRatesCache &&
    Date.now() - memoryRatesCache.fetchedAt < MEMORY_CACHE_MS
  ) {
    return memoryRatesCache.rates;
  }

  try {
    const res = await fetch('/api/bcb-rates.php', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const text = await res.text();
    const json = JSON.parse(text) as {
      ok?: boolean;
      source?: 'bcb' | 'fallback';
      updatedAt?: string;
      rates?: { selic?: number; cdi?: number; ipca?: number; trMonthly?: number };
    };
    if (res.ok && json?.ok && json.rates) {
      const next: MarketRates = {
        selic: Number(json.rates.selic ?? DEFAULT_MARKET_RATES.selic),
        cdi: Number(json.rates.cdi ?? DEFAULT_MARKET_RATES.cdi),
        ipca: Number(json.rates.ipca ?? DEFAULT_MARKET_RATES.ipca),
        trMonthly: Number(json.rates.trMonthly ?? DEFAULT_MARKET_RATES.trMonthly),
        updatedAt: json.updatedAt || new Date().toISOString(),
        source: json.source === 'bcb' ? 'bcb' : 'fallback',
      };
      memoryRatesCache = { rates: next, fetchedAt: Date.now() };
      return next;
    }
  } catch {
    // Fallback offline/dev mode
  }

  return { ...DEFAULT_MARKET_RATES, updatedAt: new Date().toISOString() };
}
