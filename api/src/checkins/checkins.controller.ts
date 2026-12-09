import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ApiWrappedOkResponse } from '../common/swagger/api-response.helpers';
import type { AuthUser } from '../common/types/auth-user';
import { CheckinsService } from './checkins.service';
import { CheckinDateQueryDto, UpsertCheckinDto } from './dto/checkin.dto';

@ApiTags('checkins')
@ApiBearerAuth()
@Controller('checkins')
export class CheckinsController {
  constructor(private readonly checkinsService: CheckinsService) {}

  @Get()
  @ApiOperation({ summary: 'Get daily check-in and derived spend status' })
  @ApiWrappedOkResponse('Daily check-in for the given date')
  findForDate(
    @CurrentUser() user: AuthUser,
    @Query() query: CheckinDateQueryDto,
  ) {
    return this.checkinsService.findForDate(user.id, query.date);
  }

  @Put(':date')
  @ApiOperation({ summary: 'Save daily check-in (today or yesterday)' })
  @ApiWrappedOkResponse('Saved daily check-in')
  upsertForDate(
    @CurrentUser() user: AuthUser,
    @Param('date') date: string,
    @Body() dto: UpsertCheckinDto,
  ) {
    return this.checkinsService.upsertForDate(user.id, date, dto);
  }
}
