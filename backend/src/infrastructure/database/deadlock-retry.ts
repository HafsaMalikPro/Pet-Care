/**
 * PostgreSQL deadlocks (SQLSTATE 40P01) between concurrent writers are resolved by aborting one transaction, which
 * is then safe to run again from the start. Exclusion constraints make this expected, not exceptional: two bookings
 * for overlapping slots each insert their row, then each waits for the other's to settle (see
 * appointments_doctor_no_overlap). Retrying turns the loser into a clean outcome: it either succeeds or now sees the
 * committed winner and fails with the constraint's own conflict error.
 */
export function isDeadlock(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const code = (e as { code?: string }).code;
  return code === 'P2034' || e.message.includes('40P01') || /deadlock detected/i.test(e.message);
}

/** Run a whole transaction again (with short jittered back-off) when the database aborts it as a deadlock victim. */
export async function retryOnDeadlock<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= attempts || !isDeadlock(e)) throw e;
      await new Promise((r) => setTimeout(r, 5 + Math.random() * 25 * i));
    }
  }
}
