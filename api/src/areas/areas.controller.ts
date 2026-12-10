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
import { AreasService } from './areas.service';
import {
  CreateAreaDto,
  ListAreasQueryDto,
  ReorderAreasDto,
  UpdateAreaDto,
} from './dto/area.dto';

@ApiTags('areas')
@ApiBearerAuth()
@Controller('areas')
export class AreasController {
  constructor(private readonly areasService: AreasService) {}

  @Get()
  @ApiOperation({ summary: 'List task areas' })
  @ApiWrappedOkResponse('List of task areas')
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListAreasQueryDto) {
    return this.areasService.findAll(user.id, query.includeArchived === 'true');
  }

  @Post()
  @ApiOperation({ summary: 'Create or unarchive a task area' })
  @ApiWrappedCreatedResponse('Created area')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAreaDto) {
    return this.areasService.create(user.id, dto);
  }

  @Post('reorder')
  @ApiOperation({ summary: 'Reorder task areas' })
  @ApiWrappedOkResponse('Reordered task areas')
  reorder(@CurrentUser() user: AuthUser, @Body() dto: ReorderAreasDto) {
    return this.areasService.reorder(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update or archive a task area' })
  @ApiWrappedOkResponse('Updated task area')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateAreaDto,
  ) {
    return this.areasService.update(user.id, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an unused task area' })
  @ApiWrappedOkResponse('Deleted task area')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.areasService.remove(user.id, id);
  }
}
