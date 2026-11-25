import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

const DEFAULT_MESSAGES: Record<number, string> = { 400: 'Bad request', 401: 'Please sign in', 403: 'You don’t have access to this', 404: 'Not found', 409: 'Conflict', 413: 'Request too large' };

/** Standardized error envelope: { error: { code, message, details, requestId } }. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const { status, body } = this.map(exception);
    if (status >= 500) {
      this.logger.error({ err: exception, requestId: req.id, path: req.originalUrl }, 'Unhandled error');
    }
    if (res.headersSent) return;
    res.status(status).json({ error: { ...body, requestId: req.id } });
  }

  private map(e: unknown): { status: number; body: ErrorBody } {
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const r = e.getResponse();
      if (typeof r === 'object' && r && 'code' in r) return { status, body: r as ErrorBody };
      const message = typeof r === 'string' ? r : ((r as { message?: string | string[] }).message ?? e.message);
      if (Array.isArray(message)) {
        return { status: HttpStatus.UNPROCESSABLE_ENTITY, body: { code: 'VALIDATION_FAILED', message: 'Validation failed', details: message } };
      }
      // Framework exceptions (e.g. "ThrottlerException: Too Many Requests") must not leak class names to users.
      const text = String(message);
      const safe = status === 429 ? 'Too many requests. Please wait a minute and try again.' : /^[A-Z]\w*Exception\b/.test(text) ? (DEFAULT_MESSAGES[status] ?? 'Request failed') : text;
      return { status, body: { code: this.codeFor(status), message: safe } };
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') return { status: 409, body: { code: 'ALREADY_EXISTS', message: 'A record with these details already exists' } };
      if (e.code === 'P2025') return { status: 404, body: { code: 'NOT_FOUND', message: 'Record not found' } };
      if (e.code === 'P2003') return { status: 409, body: { code: 'REFERENCE_CONFLICT', message: 'Related record missing or still referenced' } };
    }
    const msg = e instanceof Error ? e.message : '';
    if (msg.includes('23P01') || msg.includes('exclusion constraint')) {
      return { status: 409, body: { code: 'SLOT_UNAVAILABLE', message: 'That time is no longer available. Please choose another slot.' } };
    }
    return { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } };
  }

  private codeFor(status: number): string {
    return ({ 400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 422: 'VALIDATION_FAILED', 429: 'RATE_LIMITED' } as Record<number, string>)[status] ?? 'ERROR';
  }
}
