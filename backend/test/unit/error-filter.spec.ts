import { ArgumentsHost, BadRequestException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AllExceptionsFilter } from '../../src/common/filters/all-exceptions.filter';

function run(e: unknown) {
  let status = 0; let json: { error: { code: string; message: string } } | undefined;
  const res = { headersSent: false, status: (s: number) => { status = s; return res; }, json: (b: typeof json) => { json = b; } };
  const host = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ id: 'req-1', originalUrl: '/x' }) }) } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(e, host);
  return { status, ...json!.error };
}

describe('error envelope', () => {
  it('rate limits get a stable code and a human message, never the framework class name', () => {
    const r = run(new ThrottlerException());
    expect(r).toMatchObject({ status: 429, code: 'RATE_LIMITED', message: 'Too many requests. Please wait a minute and try again.' });
    expect(r.message).not.toMatch(/Exception/);
  });
  it('other framework exception names are replaced; intentional messages are kept', () => {
    expect(run(new HttpException('ForbiddenException: Forbidden resource', 403))).toMatchObject({ code: 'FORBIDDEN', message: 'You don’t have access to this' });
    expect(run(new NotFoundException('Clinic not found'))).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Clinic not found' });
    expect(run(new ForbiddenException('Only the pet’s owner can do this')).message).toBe('Only the pet’s owner can do this');
  });
  it('validation arrays become VALIDATION_FAILED with details; unknown errors hide internals', () => {
    expect(run(new BadRequestException(['name should not be empty']))).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(run(new Error('relation "users" does not exist at character 15'))).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' });
  });
});
