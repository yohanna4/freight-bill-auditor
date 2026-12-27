import { Module } from '@nestjs/common';
import { PricesModule } from '../prices/prices.module.js';
import { IssuesService } from './issues.service.js';

@Module({ imports: [PricesModule], providers: [IssuesService], exports: [IssuesService] })
export class IssuesModule {}
