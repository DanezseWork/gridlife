import { Logger } from '@nestjs/common';

const DEV_LOCAL_JWT_SECRET =
  'dev-only-gridlife-local-jwt-secret-do-not-use-in-production';

export function isProductionRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.NODE_ENV === 'production' || env.VERCEL === '1';
}

export function resolveJwtSecret(
  env: NodeJS.ProcessEnv = process.env,
  logger: Pick<Logger, 'warn'> = new Logger('AuthConfig'),
): string {
  const isProd = isProductionRuntime(env);
  const secret = env.JWT_SECRET?.trim() ?? '';

  if (!secret) {
    if (isProd) {
      throw new Error(
        'JWT_SECRET environment variable is required in production',
      );
    }
    return DEV_LOCAL_JWT_SECRET;
  }

  if (isProd && secret.length < 32) {
    logger.warn(
      'JWT_SECRET is shorter than 32 characters; consider rotating to a >= 32-character secret.',
    );
  }

  return secret;
}
