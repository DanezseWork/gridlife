import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';

@Injectable()
export class ResponseInterceptor implements NestInterceptor<
  unknown,
  { data: unknown; timestamp: string }
> {
  intercept(
    _context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<{ data: unknown; timestamp: string }> {
    return next.handle().pipe(
      map((data: unknown) => ({
        data,
        timestamp: new Date().toISOString(),
      })),
    );
  }
}
