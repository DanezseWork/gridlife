import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { serializeUserSettings } from '../settings/settings.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
        settings: true,
      },
    });

    return {
      ...user,
      settings: user.settings ? serializeUserSettings(user.settings) : null,
    };
  }
}
