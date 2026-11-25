import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import type { ClinicContext } from '../authz/auth-user';
import { tenantScope } from '../../infrastructure/database/tenant-scope';

/**
 * RLS stage 2: a request whose AuthGuard resolved a clinic membership runs inside that clinic's tenant scope, so
 * every database query it makes is subject to the tenant row-level security policies (docs/RLS.md). Guards run
 * before interceptors, so the membership lookup itself is not tenant-filtered.
 */
@Injectable()
export class TenantScopeInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const clinicId = (ctx.switchToHttp().getRequest<Request & { clinic?: ClinicContext }>()).clinic?.clinicId;
    if (!clinicId) return next.handle();
    // Subscribe inside run(): the handler and everything it awaits inherit the store.
    return new Observable((subscriber) => tenantScope.run({ clinicId }, () => next.handle().subscribe(subscriber)));
  }
}
