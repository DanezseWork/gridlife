import { Module } from '@nestjs/common';
import { PlannedTransactionsModule } from '../planned-transactions/planned-transactions.module';
import { BudgetsController } from './budgets.controller';
import { BudgetsService } from './budgets.service';

@Module({
  imports: [PlannedTransactionsModule],
  controllers: [BudgetsController],
  providers: [BudgetsService],
  exports: [BudgetsService],
})
export class BudgetsModule {}
