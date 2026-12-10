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
import { CategoriesService } from './categories.service';
import {
  CreateCategoryDto,
  ListCategoriesQueryDto,
  ReorderCategoriesDto,
  UpdateCategoryDto,
} from './dto/category.dto';

@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @ApiOperation({ summary: 'List transaction categories' })
  @ApiWrappedOkResponse('List of categories')
  findAll(
    @CurrentUser() user: AuthUser,
    @Query() query: ListCategoriesQueryDto,
  ) {
    return this.categoriesService.findAll(
      user.id,
      query.includeArchived === 'true',
    );
  }

  @Post()
  @ApiOperation({ summary: 'Create or unarchive a transaction category' })
  @ApiWrappedCreatedResponse('Created category')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(user.id, dto);
  }

  @Post('reorder')
  @ApiOperation({ summary: 'Reorder categories' })
  @ApiWrappedOkResponse('Reordered categories')
  reorder(@CurrentUser() user: AuthUser, @Body() dto: ReorderCategoriesDto) {
    return this.categoriesService.reorder(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update or archive a category' })
  @ApiWrappedOkResponse('Updated category')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(user.id, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an unused category' })
  @ApiWrappedOkResponse('Deleted category')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.categoriesService.remove(user.id, id);
  }
}
