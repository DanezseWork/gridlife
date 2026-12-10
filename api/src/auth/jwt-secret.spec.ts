import { Test } from '@nestjs/testing';
import { PrismaModule } from '../prisma.module';
import { AuthModule } from './auth.module';
import { resolveJwtSecret } from './jwt-secret';

describe('resolveJwtSecret', () => {
  it('fails Nest AuthModule boot when JWT_SECRET is missing in production', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevJwtSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      await expect(
        Test.createTestingModule({
          imports: [PrismaModule, AuthModule],
        }).compile(),
      ).rejects.toThrow(
        /JWT_SECRET environment variable is required in production/,
      );
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = prevJwtSecret;
      }
    }
  });
  it('throws on boot when JWT_SECRET is missing in NODE_ENV=production', () => {
    expect(() =>
      resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '' }),
    ).toThrow(/JWT_SECRET environment variable is required in production/);

    expect(() => resolveJwtSecret({ NODE_ENV: 'production' })).toThrow(
      /JWT_SECRET environment variable is required in production/,
    );
  });

  it('throws on boot when JWT_SECRET is missing with VERCEL=1 even if NODE_ENV is unset', () => {
    expect(() => resolveJwtSecret({ VERCEL: '1' })).toThrow(
      /JWT_SECRET environment variable is required in production/,
    );
  });

  it('logs a warning without refusing to start when production JWT_SECRET is shorter than 32 chars', () => {
    const warn = jest.fn();
    const secret = resolveJwtSecret(
      { NODE_ENV: 'production', JWT_SECRET: 'short-existing-prod-secret' },
      { warn },
    );

    expect(secret).toBe('short-existing-prod-secret');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/shorter than 32/));
  });

  it('returns production JWT_SECRET without warning when length >= 32', () => {
    const warn = jest.fn();
    const strong = 'a'.repeat(32);
    expect(
      resolveJwtSecret(
        { NODE_ENV: 'production', JWT_SECRET: strong },
        { warn },
      ),
    ).toBe(strong);
    expect(warn).not.toHaveBeenCalled();
  });

  it('uses local dev secret in non-production when JWT_SECRET is omitted', () => {
    const warn = jest.fn();
    const secret = resolveJwtSecret({ NODE_ENV: 'test' }, { warn });
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(secret).not.toBe('fallback-secret');
  });
});
