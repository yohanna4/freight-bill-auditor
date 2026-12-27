/** Saves the sample trucking companies, loads and real diesel prices: npm run samples:load */
import { DOWNLOADED_AT, savedPrices } from '../samples/diesel-prices.js';
import { carriers, loads } from '../samples/samples.js';
import { loadConfig } from '../src/config/config.js';
import { PricesService } from '../src/prices/prices.service.js';
import { openStore } from '../src/store/firebase.js';
import { safeId } from '../src/store/store.js';

const address = process.env.TRUCKING_COMPANY_EMAIL?.trim().toLowerCase();
if (!address) {
  console.error('Fill in TRUCKING_COMPANY_EMAIL in .env first');
  process.exit(1);
}
const store = openStore(loadConfig());
for (const carrier of carriers) await store.put('carriers', carrier.id, { ...carrier, email: address });
let added = 0;
for (const { agreement, ...load } of loads) {
  // create() keeps a load that is already there, with any proof it has received.
  const saved = { ...agreement, savedAt: new Date().toISOString(), savedBy: 'sample data' };
  if (await store.create('loads', safeId(load.loadNumber), { ...load, agreements: [saved], proof: null })) added += 1;
}
// Does nothing when newer prices are already saved.
await new PricesService(store, async () => savedPrices, () => DOWNLOADED_AT).refresh();
console.log(`Saved ${carriers.length} trucking companies and ${added} new loads`);
process.exit(0);
