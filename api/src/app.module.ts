import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AreasModule } from './areas/areas.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { BudgetsModule } from './budgets/budgets.module';
import { CategoriesModule } from './categories/categories.module';
import { CheckinsModule } from './checkins/checkins.module';
import { WalletBalanceExceptionFilter } from './common/filters/wallet-balance.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { TimezoneMiddleware } from './common/middleware/timezone.middleware';
import { FinanceModule } from './finance/finance.module';
import { HabitsModule } from './habits/habits.module';
import { HealthController } from './health.controller';
import { PlannedTransactionsModule } from './planned-transactions/planned-transactions.module';
import { PrismaModule } from './prisma.module';
import { SettingsModule } from './settings/settings.module';
import { SetupModule } from './setup/setup.module';
import { StudyModule } from './study/study.module';
import { TasksModule } from './tasks/tasks.module';
import { TransactionsModule } from './transactions/transactions.module';
import { UsersModule } from './users/users.module';
import { WalletsModule } from './wallets/wallets.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 5,
      },
    ]),
    PrismaModule,
    AuthModule,
    SetupModule,
    UsersModule,
    CategoriesModule,
    AreasModule,
    HabitsModule,
    TasksModule,
    CheckinsModule,
    WalletsModule,
    BudgetsModule,
    TransactionsModule,
    PlannedTransactionsModule,
    FinanceModule,
    SettingsModule,
    StudyModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: WalletBalanceExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TimezoneMiddleware).forRoutes('*');
  }
}
