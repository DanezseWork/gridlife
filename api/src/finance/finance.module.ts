import { Module } from '@nestjs/common';
import { PlannedTransactionsModule } from '../planned-transactions/planned-transactions.module';
import { WalletsModule } from '../wallets/wallets.module';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [PlannedTransactionsModule, WalletsModule],
  controllers: [FinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule {}
