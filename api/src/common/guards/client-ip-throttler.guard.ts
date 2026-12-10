import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    const headers = req.headers as Record<string, unknown> | undefined;
    const forwarded = headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return Promise.resolve(forwarded.split(',')[0].trim());
    }
    if (Array.isArray(forwarded) && typeof forwarded[0] === 'string') {
      return Promise.resolve(forwarded[0].split(',')[0].trim());
    }
    const ip = typeof req.ip === 'string' && req.ip ? req.ip : 'unknown';
    return Promise.resolve(ip);
  }
}
