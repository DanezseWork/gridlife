import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { slugifyIdentifier } from '../common/defaults';
import { PrismaService } from '../prisma.service';
import { CreateAreaDto, ReorderAreasDto, UpdateAreaDto } from './dto/area.dto';

@Injectable()
export class AreasService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string, includeArchived = false) {
    return this.prisma.area.findMany({
      where: {
        userId,
        ...(includeArchived ? {} : { archivedAt: null }),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async create(userId: string, dto: CreateAreaDto) {
    const name = dto.name.trim();
    const slug = dto.slug
      ? dto.slug.trim().toLowerCase()
      : slugifyIdentifier(name);
    if (!slug) {
      throw new BadRequestException(
        'Area name must contain at least one letter or number',
      );
    }

    const existing = await this.prisma.area.findUnique({
      where: { userId_slug: { userId, slug } },
    });

    if (existing) {
      if (existing.archivedAt === null) {
        throw new BadRequestException(`Area "${slug}" already exists`);
      }
      return this.prisma.area.update({
        where: { id: existing.id },
        data: {
          name,
          ...(dto.color !== undefined && { color: dto.color }),
          archivedAt: null,
        },
      });
    }

    const agg = await this.prisma.area.aggregate({
      where: { userId },
      _max: { sortOrder: true },
    });
    const sortOrder = (agg._max.sortOrder ?? -1) + 1;

    return this.prisma.area.create({
      data: {
        userId,
        slug,
        name,
        color: dto.color ?? '#00ffff',
        sortOrder,
      },
    });
  }

  async update(userId: string, areaId: string, dto: UpdateAreaDto) {
    const area = await this.ensureOwnership(userId, areaId);

    return this.prisma.area.update({
      where: { id: area.id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.archived !== undefined && {
          archivedAt: dto.archived ? (area.archivedAt ?? new Date()) : null,
        }),
      },
    });
  }

  async reorder(userId: string, dto: ReorderAreasDto) {
    const areas = await this.prisma.area.findMany({
      where: { userId },
      select: { id: true },
    });
    const ownedIds = new Set(areas.map((a) => a.id));
    for (const id of dto.areaIds) {
      if (!ownedIds.has(id)) {
        throw new BadRequestException(`Unknown area id "${id}"`);
      }
    }

    await this.prisma.$transaction(
      dto.areaIds.map((id, index) =>
        this.prisma.area.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );

    return this.findAll(userId, true);
  }

  async remove(userId: string, areaId: string) {
    const area = await this.ensureOwnership(userId, areaId);

    const usedCount = await this.prisma.task.count({
      where: { userId, area: area.slug },
    });

    if (usedCount > 0) {
      throw new BadRequestException(
        `Cannot delete area "${area.slug}" because it is used by ${usedCount} task(s). Archive it instead.`,
      );
    }

    await this.prisma.area.delete({ where: { id: area.id } });
    return { deleted: true, id: area.id };
  }

  async resolveValidSlug(
    userId: string,
    rawSlug: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (rawSlug === undefined) return undefined;
    if (rawSlug === null) return null;
    const slug = rawSlug.trim().toLowerCase();
    if (!slug) return null;

    const active = await this.prisma.area.findMany({
      where: { userId, archivedAt: null },
      select: { slug: true },
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
    });

    if (active.some((a) => a.slug === slug)) {
      return slug;
    }

    const validList =
      active.length > 0 ? active.map((a) => a.slug).join(', ') : '(none)';
    throw new BadRequestException(
      `Unknown area "${slug}". Valid areas: ${validList}`,
    );
  }

  private async ensureOwnership(userId: string, areaId: string) {
    const area = await this.prisma.area.findUnique({
      where: { id: areaId },
    });
    if (!area) {
      throw new NotFoundException('Area not found');
    }
    if (area.userId !== userId) {
      throw new ForbiddenException();
    }
    return area;
  }
}
