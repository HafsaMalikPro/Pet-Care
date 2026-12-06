import { Prisma } from '@prisma/client';
import { auditJson } from '../../src/infrastructure/monitoring/audit.service';

describe('audit snapshots (auditJson)', () => {
  it('keeps dates and decimals instead of mangling them', () => {
    const at = new Date('2026-11-26T08:00:00.000Z');
    const out = auditJson({ givenAt: at, ratingAverage: new Prisma.Decimal('4.50'), price: new Prisma.Decimal(12), nested: [{ at }] }) as Record<string, unknown>;
    expect(out).toEqual({ givenAt: '2026-11-26T08:00:00.000Z', ratingAverage: '4.5', price: '12', nested: [{ at: '2026-11-26T08:00:00.000Z' }] });
  });
  it('redacts secrets at any depth', () => {
    expect(auditJson({ email: 'a@b.c', passwordHash: 'x', inner: { refreshToken: 't', ok: 1 } })).toEqual({ email: 'a@b.c', passwordHash: '[redacted]', inner: { refreshToken: '[redacted]', ok: 1 } });
  });
  it('drops undefined and functions, converts BigInt, and passes scalars through', () => {
    expect(auditJson({ a: undefined, f: () => 1, n: BigInt(5) })).toEqual({ n: '5' });
    expect(auditJson(undefined)).toBeUndefined();
    expect(auditJson('note')).toBe('note');
    expect(auditJson(null)).toBeNull();
  });
});
