import { isDeadlock, retryOnDeadlock } from '../../src/infrastructure/database/deadlock-retry';

const deadlock = () => Object.assign(new Error('ConnectorError … PostgresError { code: "40P01", message: "deadlock detected" }'));

describe('retryOnDeadlock', () => {
  it('recognises PostgreSQL and Prisma deadlock errors only', () => {
    expect(isDeadlock(deadlock())).toBe(true);
    expect(isDeadlock(Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' }))).toBe(true);
    expect(isDeadlock(new Error('conflicting key value violates exclusion constraint (23P01)'))).toBe(false);
    expect(isDeadlock('40P01')).toBe(false);
  });

  it('re-runs a deadlock victim and returns the later result', async () => {
    const fn = jest.fn().mockRejectedValueOnce(deadlock()).mockResolvedValueOnce('booked');
    await expect(retryOnDeadlock(fn)).resolves.toBe('booked');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('never retries other errors', async () => {
    const err = new Error('exclusion constraint 23P01');
    const fn = jest.fn().mockRejectedValue(err);
    await expect(retryOnDeadlock(fn)).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('gives up after the attempt limit with the deadlock error', async () => {
    const fn = jest.fn().mockRejectedValue(deadlock());
    await expect(retryOnDeadlock(fn, 3)).rejects.toThrow('40P01');
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
