import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { PlannedTransactionsModule } from '../planned-transactions/planned-transactions.module';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [PlannedTransactionsModule, CategoriesModule],
  controllers: [TransactionsController],
  providers: [TransactionsService],
})
export class TransactionsModule {}
