import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  ApiWrappedCreatedResponse,
  ApiWrappedOkResponse,
} from '../common/swagger/api-response.helpers';
import type { AuthUser } from '../common/types/auth-user';
import { CheckinsService } from './checkins.service';
import {
  CheckinDateQueryDto,
  CreateCheckinFieldDto,
  ListCheckinFieldsQueryDto,
  ReorderCheckinFieldsDto,
  UpdateCheckinFieldDto,
  UpsertCheckinDto,
} from './dto/checkin.dto';

@ApiTags('checkins')
@ApiBearerAuth()
@Controller('checkins')
export class CheckinsController {
  constructor(private readonly checkinsService: CheckinsService) {}

  @Get('fields')
  @ApiOperation({ summary: 'List custom daily check-in fields' })
  @ApiWrappedOkResponse('List of check-in fields')
  findAllFields(
    @CurrentUser() user: AuthUser,
    @Query() query: ListCheckinFieldsQueryDto,
  ) {
    return this.checkinsService.findAllFields(
      user.id,
      query.includeArchived === 'true',
    );
  }

  @Post('fields')
  @ApiOperation({ summary: 'Create or unarchive a check-in field' })
  @ApiWrappedCreatedResponse('Created check-in field')
  createField(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCheckinFieldDto,
  ) {
    return this.checkinsService.createField(user.id, dto);
  }

  @Post('fields/reorder')
  @ApiOperation({ summary: 'Reorder check-in fields' })
  @ApiWrappedOkResponse('Reordered check-in fields')
  reorderFields(
    @CurrentUser() user: AuthUser,
    @Body() dto: ReorderCheckinFieldsDto,
  ) {
    return this.checkinsService.reorderFields(user.id, dto);
  }

  @Patch('fields/:id')
  @ApiOperation({ summary: 'Update or archive a check-in field' })
  @ApiWrappedOkResponse('Updated check-in field')
  updateField(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateCheckinFieldDto,
  ) {
    return this.checkinsService.updateField(user.id, id, dto);
  }

  @Delete('fields/:id')
  @ApiOperation({ summary: 'Delete an unused check-in field' })
  @ApiWrappedOkResponse('Deleted check-in field')
  removeField(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checkinsService.removeField(user.id, id);
  }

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
