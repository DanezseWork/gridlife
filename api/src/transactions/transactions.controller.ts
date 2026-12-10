import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiWrappedCreatedResponse,
  ApiWrappedOkResponse,
} from '../common/swagger/api-response.helpers';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/types/auth-user';
import {
  CreateTransactionDto,
  UpdateTransactionDto,
} from './dto/transaction.dto';
import { TransactionsService } from './transactions.service';

@ApiTags('transactions')
@ApiBearerAuth()
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Get()
  @ApiOperation({ summary: 'List all transactions' })
  @ApiWrappedOkResponse('Transaction list', {
    type: 'array',
    items: { type: 'object' },
  })
  findAll(@CurrentUser() user: AuthUser) {
    return this.transactionsService.findAll(user.id);
  }

  @Post()
  @ApiOperation({
    summary: 'Create a transaction',
    description:
      'Supports income, expense, and transfer types. Non-adjustment income auto-links an expected occurrence within ±7 days.',
  })
  @ApiWrappedCreatedResponse('Created transaction')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTransactionDto) {
    return this.transactionsService.create(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a transaction' })
  @ApiWrappedOkResponse('Updated transaction')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactionsService.update(user.id, id, dto);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Delete a transaction',
    description:
      'Unlinks any PlannedOccurrence (returns autoPost=false occurrences to Expected/Late; keeps autoPost=true occurrence rows with transactionId=null so they do not re-post).',
  })
  @ApiWrappedOkResponse('Deleted transaction')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.transactionsService.remove(user.id, id);
  }
}
