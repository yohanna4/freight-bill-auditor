import type { WeeklyPrice } from '../src/prices/eia.client.js';

/** Real US diesel prices, downloaded from the EIA API (series EMD_EPD2D_PTE_NUS_DPG) on 26 December 2026. */
export const DOWNLOADED_AT = new Date('2026-12-26T09:00:00Z');
export const savedPrices: WeeklyPrice[] = [
  { period: '2026-12-21', priceMills: 4786 },
  { period: '2026-12-14', priceMills: 5015 },
  { period: '2026-12-07', priceMills: 5286 },
  { period: '2026-11-30', priceMills: 5474 },
];
