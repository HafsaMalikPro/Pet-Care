import { Global, Module } from '@nestjs/common';
import { AccessService } from './access.service';
import { AuthCacheService } from './auth-cache.service';

@Global()
@Module({ providers: [AccessService, AuthCacheService], exports: [AccessService, AuthCacheService] })
export class PermissionsModule {}
