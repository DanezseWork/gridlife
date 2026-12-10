import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { PlannedTransactionsController } from './planned-transactions.controller';
import { PlannedTransactionsService } from './planned-transactions.service';

@Module({
  imports: [CategoriesModule],
  controllers: [PlannedTransactionsController],
  providers: [PlannedTransactionsService],
  exports: [PlannedTransactionsService],
})
export class PlannedTransactionsModule {}
