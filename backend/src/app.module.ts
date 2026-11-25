import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AuthGuard } from './common/guards/auth.guard';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { TenantScopeInterceptor } from './common/interceptors/tenant-scope.interceptor';
import { CsrfMiddleware } from './common/middleware/csrf.middleware';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { CoreModule } from './core.module';
import { loggerOptions } from './infrastructure/monitoring/logger';
import { RedisThrottlerStorage, ThrottlerStorageModule } from './infrastructure/redis/redis-throttler.storage';
import { FEATURE_MODULES } from './modules';
import { rateLimitThrottlers } from './common/guards/rate-limit';

@Module({
  imports: [
    CoreModule,
    LoggerModule.forRoot(loggerOptions()),
    JwtModule.register({}),
    ThrottlerModule.forRootAsync({
      imports: [ThrottlerStorageModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({ storage, throttlers: rateLimitThrottlers() }),
    }),
    ...FEATURE_MODULES,
  ],
  providers: [
    // AuthGuard runs first so the throttler can count authenticated traffic per user (SEC-12).
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    // RLS stage 2: clinic-scoped requests run with the tenant set on every query (docs/RLS.md).
    { provide: APP_INTERCEPTOR, useClass: TenantScopeInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware, CsrfMiddleware).forRoutes({ path: '{*splat}', method: RequestMethod.ALL });
  }
}
