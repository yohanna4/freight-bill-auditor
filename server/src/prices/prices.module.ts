import { Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config.js';
import { eiaPrices, FETCH_PRICES } from './eia.client.js';
import { PricesService } from './prices.service.js';

@Module({
  providers: [PricesService, { provide: FETCH_PRICES, useFactory: (config: Config) => eiaPrices(config.eiaApiKey), inject: [CONFIG] }],
  exports: [PricesService],
})
export class PricesModule {}
