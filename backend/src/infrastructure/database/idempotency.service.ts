import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../common/errors';
import { sha256 } from '../../common/utils/crypto';
import { PrismaService } from './prisma.service';

/**
 * Idempotency keys for critical endpoints (booking, payments). A retried request with the same key
 * returns the original response; the same key with a different body is rejected; concurrent duplicates get 409.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(userId: string, scope: string, key: string | undefined, body: unknown, fn: () => Promise<T>): Promise<T> {
    if (!key) throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required for this request', 400);
    if (!/^[\w-]{8,100}$/.test(key)) throw new AppError('IDEMPOTENCY_KEY_INVALID', 'Invalid Idempotency-Key', 400);
    const requestHash = sha256(JSON.stringify(body ?? {}));
    let row;
    try {
      row = await this.prisma.idempotencyKey.create({ data: { userId, scope, key, requestHash, expiresAt: new Date(Date.now() + 24 * 3_600_000) } });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      const existing = await this.prisma.idempotencyKey.findUniqueOrThrow({ where: { userId_scope_key: { userId, scope, key } } });
      if (existing.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request', 422);
      if (existing.responseStatus == null) throw new AppError('REQUEST_IN_PROGRESS', 'An identical request is still being processed', 409);
      if (existing.responseStatus >= 400) throw new AppError(String((existing.responseBody as { code?: string })?.code ?? 'ERROR'), String((existing.responseBody as { message?: string })?.message ?? 'Request failed'), existing.responseStatus);
      return existing.responseBody as T;
    }
    try {
      const result = await fn();
      await this.prisma.idempotencyKey.update({ where: { id: row.id }, data: { responseStatus: 200, responseBody: JSON.parse(JSON.stringify(result ?? null)) as Prisma.InputJsonValue } });
      return result;
    } catch (e) {
      // Business errors are replayed; unexpected errors free the key so the client can retry.
      if (e instanceof AppError && e.getStatus() < 500) {
        await this.prisma.idempotencyKey.update({ where: { id: row.id }, data: { responseStatus: e.getStatus(), responseBody: { code: e.code, message: e.message } } });
      } else {
        await this.prisma.idempotencyKey.delete({ where: { id: row.id } }).catch(() => undefined);
      }
      throw e;
    }
  }
}

@Global()
@Module({ providers: [IdempotencyService], exports: [IdempotencyService] })
export class IdempotencyModule {}
