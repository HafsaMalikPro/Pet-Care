import { PrismaClient } from '@prisma/client';
import { execSync } from 'child_process';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * Prepares the test database. Prisma CLI calls are only made when something is pending: on this
 * machine the project lives in an iCloud-synced folder and the schema engine can stall while files
 * are being re-downloaded, so we avoid unnecessary CLI runs and surface errors when they do run.
 */
function run(cmd: string, cwd: string, env: Record<string, string>) {
  try {
    execSync(cmd, { cwd, env, stdio: 'inherit', timeout: 180_000 });
  } catch (e) {
    process.stderr.write(`[global-setup] "${cmd}" failed: ${(e as Error).message}\n`);
    throw e;
  }
}

export default async function globalSetup() {
  const env: Record<string, string> = { ...process.env } as Record<string, string>;
  for (const line of readFileSync(join(__dirname, '../../.env.test'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  const cwd = join(__dirname, '../..');
  const migrations = readdirSync(join(cwd, 'prisma/migrations')).filter((d) => /^\d{14}_/.test(d));
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  try {
    let applied: string[] = [];
    try {
      applied = (await prisma.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL`).map((r) => r.migration_name);
    } catch {
      applied = [];
    }
    if (migrations.some((m) => !applied.includes(m))) run('npx prisma migrate deploy', cwd, env);
    const [roles, plans, permissions] = await Promise.all([prisma.role.count(), prisma.subscriptionPlan.count(), prisma.permission.count()]);
    const { PERMISSIONS } = await import('../../src/common/authz/permissions');
    if (!roles || !plans || permissions !== Object.keys(PERMISSIONS).length) run('npx tsx prisma/seed.ts', cwd, { ...env, SEED_DEMO: 'false' });
  } finally {
    await prisma.$disconnect();
  }
}
