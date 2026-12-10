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
  AdjustWalletBalanceDto,
  CreateWalletDto,
  UpdateWalletDto,
} from './dto/wallet.dto';
import { WalletsService } from './wallets.service';

@ApiTags('wallets')
@ApiBearerAuth()
@Controller('wallets')
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  @Get()
  @ApiOperation({
    summary: 'List wallets',
    description: 'Each wallet includes a computed balance string.',
  })
  @ApiWrappedOkResponse('Wallet list', {
    type: 'array',
    items: { type: 'object' },
  })
  findAll(@CurrentUser() user: AuthUser) {
    return this.walletsService.findAll(user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a wallet' })
  @ApiWrappedCreatedResponse('Created wallet')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWalletDto) {
    return this.walletsService.create(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a wallet' })
  @ApiWrappedOkResponse('Updated wallet')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateWalletDto,
  ) {
    return this.walletsService.update(user.id, id, dto);
  }

  @Post(':id/adjust-balance')
  @ApiOperation({
    summary: 'Adjust wallet balance to a target amount',
    description:
      'Creates an isAdjustment=true transaction for the difference so balance reaches targetBalance without counting as income or spending.',
  })
  @ApiWrappedCreatedResponse(
    'Adjusted wallet and created adjustment transaction',
  )
  adjustBalance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AdjustWalletBalanceDto,
  ) {
    return this.walletsService.adjustBalance(user.id, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a wallet' })
  @ApiWrappedOkResponse('Wallet deleted', { type: 'null', nullable: true })
  delete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.walletsService.delete(user.id, id);
  }
}
