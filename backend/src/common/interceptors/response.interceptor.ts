import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { Paginated } from '../pagination/pagination';

/** Consistent success envelope: { data } or { data, meta } for paginated lists. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((result) => {
        if (result instanceof StreamableFile) return result;
        if (result instanceof Paginated) return { data: result.data, meta: result.meta };
        return { data: result ?? null };
      }),
    );
  }
}
