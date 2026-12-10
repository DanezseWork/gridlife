import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ApiWrappedOkResponse } from '../common/swagger/api-response.helpers';
import type { AuthUser } from '../common/types/auth-user';
import { FinanceSummaryQueryDto } from './dto/finance-summary-query.dto';
import { FinanceService } from './finance.service';

@ApiTags('finance')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Get monthly cash-flow summary and normalized monthly pace',
    description:
      'Returns month-to-date received income (overall and per source), still-expected income, planned vs everyday spending, normalized monthly pace, and 3/6/12-month projected balances in UserSettings.currency (with non-base currencies listed separately).',
  })
  @ApiWrappedOkResponse('Cash-flow summary')
  getSummary(
    @CurrentUser() user: AuthUser,
    @Query() query: FinanceSummaryQueryDto,
  ) {
    return this.financeService.getSummary(user.id, query.month);
  }
}
