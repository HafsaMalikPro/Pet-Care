import { assertRuntimeRole } from '../../src/infrastructure/database/runtime-role';

const client = (row: { name: string; super: boolean; bypass: boolean } | undefined) => ({ $queryRaw: jest.fn().mockResolvedValue(row ? [row] : []) });
const logger = () => ({ warn: jest.fn(), error: jest.fn() }) as never;

describe('database runtime role check (RLS must be enforceable)', () => {
  it('accepts a NOSUPERUSER NOBYPASSRLS role in production', async () => {
    await expect(assertRuntimeRole(client({ name: 'petcare_app', super: false, bypass: false }), { NODE_ENV: 'production' }, logger())).resolves.toBeUndefined();
  });
  it('refuses to start production as a superuser or a BYPASSRLS role', async () => {
    await expect(assertRuntimeRole(client({ name: 'postgres', super: true, bypass: true }), { NODE_ENV: 'production' }, logger())).rejects.toThrow(/superuser/);
    await expect(assertRuntimeRole(client({ name: 'svc', super: false, bypass: true }), { NODE_ENV: 'production' }, logger())).rejects.toThrow(/BYPASSRLS/);
  });
  it('allows the explicit escape hatch in production, loudly', async () => {
    const l = logger();
    await assertRuntimeRole(client({ name: 'postgres', super: true, bypass: false }), { NODE_ENV: 'production', DATABASE_ALLOW_PRIVILEGED_ROLE: 'true' }, l);
    expect((l as unknown as { error: jest.Mock }).error).toHaveBeenCalled();
  });
  it('only warns outside production', async () => {
    const l = logger();
    await assertRuntimeRole(client({ name: 'me', super: true, bypass: false }), { NODE_ENV: 'development' }, l);
    expect((l as unknown as { warn: jest.Mock }).warn).toHaveBeenCalled();
  });
});
