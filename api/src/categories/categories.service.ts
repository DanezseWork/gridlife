import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { slugifyIdentifier } from '../common/defaults';
import { PrismaService } from '../prisma.service';
import {
  CreateCategoryDto,
  ReorderCategoriesDto,
  UpdateCategoryDto,
} from './dto/category.dto';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string, includeArchived = false) {
    return this.prisma.category.findMany({
      where: {
        userId,
        ...(includeArchived ? {} : { archivedAt: null }),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async create(userId: string, dto: CreateCategoryDto) {
    const name = dto.name.trim();
    const slug = dto.slug
      ? dto.slug.trim().toLowerCase()
      : slugifyIdentifier(name);
    if (!slug) {
      throw new BadRequestException(
        'Category name must contain at least one letter or number',
      );
    }

    const kind = dto.kind ?? 'expense';
    const countsTowardBudget =
      dto.countsTowardBudget ?? (kind === 'income' ? false : true);

    const existing = await this.prisma.category.findUnique({
      where: { userId_slug: { userId, slug } },
    });

    if (existing) {
      if (existing.archivedAt === null) {
        throw new BadRequestException(`Category "${slug}" already exists`);
      }
      return this.prisma.category.update({
        where: { id: existing.id },
        data: {
          name,
          kind,
          ...(dto.color !== undefined && { color: dto.color }),
          ...(dto.icon !== undefined && { icon: dto.icon }),
          countsTowardBudget,
          archivedAt: null,
        },
      });
    }

    const agg = await this.prisma.category.aggregate({
      where: { userId },
      _max: { sortOrder: true },
    });
    const sortOrder = (agg._max.sortOrder ?? -1) + 1;

    return this.prisma.category.create({
      data: {
        userId,
        slug,
        name,
        kind,
        color: dto.color ?? '#00ffff',
        icon: dto.icon ?? 'sparkles',
        sortOrder,
        countsTowardBudget,
      },
    });
  }

  async update(userId: string, categoryId: string, dto: UpdateCategoryDto) {
    const category = await this.ensureOwnership(userId, categoryId);

    return this.prisma.category.update({
      where: { id: category.id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.kind !== undefined && { kind: dto.kind }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.icon !== undefined && { icon: dto.icon }),
        ...(dto.countsTowardBudget !== undefined && {
          countsTowardBudget: dto.countsTowardBudget,
        }),
        ...(dto.archived !== undefined && {
          archivedAt: dto.archived ? (category.archivedAt ?? new Date()) : null,
        }),
      },
    });
  }

  async reorder(userId: string, dto: ReorderCategoriesDto) {
    const categories = await this.prisma.category.findMany({
      where: { userId },
      select: { id: true },
    });
    const ownedIds = new Set(categories.map((c) => c.id));
    for (const id of dto.categoryIds) {
      if (!ownedIds.has(id)) {
        throw new BadRequestException(`Unknown category id "${id}"`);
      }
    }

    await this.prisma.$transaction(
      dto.categoryIds.map((id, index) =>
        this.prisma.category.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );

    return this.findAll(userId, true);
  }

  async remove(userId: string, categoryId: string) {
    const category = await this.ensureOwnership(userId, categoryId);

    const usedCount = await this.prisma.transaction.count({
      where: { userId, category: category.slug },
    });

    if (usedCount > 0) {
      throw new BadRequestException(
        `Cannot delete category "${category.slug}" because it is used by ${usedCount} transaction(s). Archive it instead.`,
      );
    }

    await this.prisma.category.delete({ where: { id: category.id } });
    return { deleted: true, id: category.id };
  }

  async resolveValidSlug(
    userId: string,
    rawSlug: string | undefined,
    fallbackSlug: string,
  ): Promise<string> {
    const slug = (rawSlug?.trim().toLowerCase() || fallbackSlug).trim();
    const active = await this.prisma.category.findMany({
      where: { userId, archivedAt: null },
      select: { slug: true },
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
    });

    if (active.some((c) => c.slug === slug)) {
      return slug;
    }

    // If caller did not specify a category and the fallback itself was archived,
    // allow falling back to the user's first active category if only fallback was tried.
    if (!rawSlug && active.length > 0) {
      const other = active.find((c) => c.slug === 'other');
      if (other) return other.slug;
    }

    const validList =
      active.length > 0 ? active.map((c) => c.slug).join(', ') : '(none)';
    throw new BadRequestException(
      `Unknown category "${slug}". Valid categories: ${validList}`,
    );
  }

  private async ensureOwnership(userId: string, categoryId: string) {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }
    if (category.userId !== userId) {
      throw new ForbiddenException();
    }
    return category;
  }
}
