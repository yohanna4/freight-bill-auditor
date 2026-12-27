export interface WeeklyPrice {
  /** The Monday the price is for. */
  period: string;
  priceMills: number;
}
export const FETCH_PRICES = Symbol('FetchWeeklyPrices');
export type FetchWeeklyPrices = () => Promise<WeeklyPrice[]>;

/** "4.786" -> 4786 mills */
export function parseMills(price: string): number | null {
  const match = /^(\d{1,2})\.(\d{1,3})$/.exec(price);
  return match ? Number(match[1]) * 1000 + Number(match[2]!.padEnd(3, '0')) : null;
}

export function eiaPrices(apiKey: string): FetchWeeklyPrices {
  return async () => {
    const query = new URLSearchParams({
      frequency: 'weekly', 'data[0]': 'value', 'facets[series][]': 'EMD_EPD2D_PTE_NUS_DPG',
      'sort[0][column]': 'period', 'sort[0][direction]': 'desc', length: '12', api_key: apiKey,
    });
    const response = await fetch(`https://api.eia.gov/v2/petroleum/pri/gnd/data/?${query}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`EIA_${response.status}`);
    const answer = (await response.json()) as { response?: { data?: { period?: unknown; value?: unknown }[] } };
    const prices = (answer.response?.data ?? []).map(({ period, value }) => {
      const priceMills = parseMills(String(value));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(period)) || priceMills === null) throw new Error('EIA_UNEXPECTED_ANSWER');
      return { period: String(period), priceMills };
    });
    if (prices.length === 0) throw new Error('EIA_UNEXPECTED_ANSWER');
    return prices;
  };
}
