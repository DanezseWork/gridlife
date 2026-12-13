import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  ApiWrappedCreatedResponse,
  ApiWrappedOkResponse,
} from '../common/swagger/api-response.helpers';
import type { AuthUser } from '../common/types/auth-user';
import { BudgetsService } from './budgets.service';
import {
  CreateBudgetDto,
  ListBudgetsQueryDto,
  ListBudgetTransactionsQueryDto,
  ReorderBudgetsDto,
  UpdateBudgetDto,
} from './dto/budget.dto';

@ApiTags('budgets')
@ApiBearerAuth()
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgetsService: BudgetsService) {}

  @Get()
  @ApiOperation({
    summary: 'List budgets and overall spending budget (flex)',
    description:
      'Computes spent, left, pct, window, daysLeft, perDayLeft, status, and 3 recent transactions per budget, plus flex with exact parity to gridlife.claude_flex.',
  })
  @ApiWrappedOkResponse('Budgets overview')
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListBudgetsQueryDto) {
    return this.budgetsService.findAll(user.id, {
      includeArchived: query.includeArchived === 'true',
      date: query.date,
    });
  }

  @Get(':id/transactions')
  @ApiOperation({
    summary:
      'List paginated transactions matching a budget in its current window',
  })
  @ApiWrappedOkResponse('Paginated budget transactions')
  findTransactions(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query() query: ListBudgetTransactionsQueryDto,
  ) {
    return this.budgetsService.findTransactions(user.id, id, {
      cursor: query.cursor,
      limit: query.limit,
    });
  }

  @Post()
  @ApiOperation({ summary: 'Create a budget' })
  @ApiWrappedCreatedResponse('Created budget')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBudgetDto) {
    return this.budgetsService.create(user.id, dto);
  }

  @Post('reorder')
  @ApiOperation({ summary: 'Reorder budgets' })
  @ApiWrappedOkResponse('Reordered budgets')
  reorder(@CurrentUser() user: AuthUser, @Body() dto: ReorderBudgetsDto) {
    return this.budgetsService.reorder(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update, archive, or restore a budget' })
  @ApiWrappedOkResponse('Updated budget')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateBudgetDto,
  ) {
    return this.budgetsService.update(user.id, id, dto);
  }

  @Post(':id/restore')
  @ApiOperation({ summary: 'Restore an archived budget' })
  @ApiWrappedOkResponse('Restored budget')
  restore(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.budgetsService.restore(user.id, id);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Archive a budget (soft delete; preserves transaction history)',
  })
  @ApiWrappedOkResponse('Archived budget')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.budgetsService.archive(user.id, id);
  }
}
