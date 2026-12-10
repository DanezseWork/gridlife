import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AuthService } from '../auth/auth.service';
import { DEFAULT_AREAS, DEFAULT_CATEGORIES } from '../common/defaults';
import { PrismaService } from '../prisma.service';
import { CompleteSetupDto } from './dto/setup.dto';

export function constantTimeTokenMatch(
  provided: string,
  expected: string,
): boolean {
  if (!provided || !expected) return false;
  const hashProvided = createHash('sha256').update(provided, 'utf8').digest();
  const hashExpected = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(hashProvided, hashExpected);
}

export async function provisionSingleOwner(
  prisma: PrismaClient,
  input: { email: string; password: string; name?: string | null },
) {
  const email = input.email.trim().toLowerCase();
  const name = input.name?.trim() || null;
  const passwordHash = await bcrypt.hash(input.password, 10);

  return prisma.$transaction(
    async (tx) => {
      const existingCount = await tx.user.count();
      if (existingCount > 0) {
        throw new ConflictException(
          'Setup refused: an owner account already exists',
        );
      }

      const user = await tx.user.create({
        data: {
          email,
          password: passwordHash,
          name,
          settings: {
            create: {
              baseColor: '#000000',
              accentColor: '#ffffff',
              currency: 'USD',
              timezone: 'UTC',
              budgetPeriod: 'monthly',
              periodAnchors: [1],
              floorDayLabel: 'Rest day',
              onboardedAt: null,
            },
          },
          categories: {
            create: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
          },
          areas: {
            create: DEFAULT_AREAS.map((a) => ({ ...a })),
          },
        },
      });

      return user;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

@Injectable()
export class SetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
  ) {}

  async getStatus() {
    const userCount = await this.prisma.user.count();
    return { needsSetup: userCount === 0 };
  }

  async completeSetup(dto: CompleteSetupDto) {
    const existingCount = await this.prisma.user.count();
    if (existingCount > 0) {
      throw new ConflictException(
        'Setup refused: an owner account already exists',
      );
    }

    const expectedToken = process.env.SETUP_TOKEN?.trim() ?? '';
    if (!expectedToken) {
      throw new ForbiddenException(
        'First-run setup is disabled (SETUP_TOKEN is not configured)',
      );
    }

    if (!constantTimeTokenMatch(dto.setupToken, expectedToken)) {
      throw new ForbiddenException('Invalid setup token');
    }

    const user = await provisionSingleOwner(this.prisma, {
      email: dto.email,
      password: dto.password,
      name: dto.name,
    });

    const token = this.authService.signToken(user.id, user.email);
    return { token };
  }
}
