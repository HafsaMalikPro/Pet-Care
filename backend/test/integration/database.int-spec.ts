import { INestApplication } from '@nestjs/common';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { createTestApp } from '../utils';

/** P-1 and schema integrity: every migration is applied, the hot foreign keys are indexed, and the planner uses them. */
describe('Database schema integrity and indexes', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await createTestApp()));
  afterAll(() => app.close());

  it('has applied every migration in the repository', async () => {
    const files = readdirSync(join(__dirname, '../../prisma/migrations')).filter((d) => /^\d{14}_/.test(d));
    const applied = (await prisma.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`).map((r) => r.migration_name);
    expect(files.filter((f) => !applied.includes(f))).toEqual([]);
  });

  it('contains no payment tables, columns or payment-only enum values (payments are out of scope)', async () => {
    const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND (table_name ~* '(payment|refund|webhook)' OR table_name = 'subscription_invoices')`;
    expect(tables).toEqual([]);
    const cols = await prisma.$queryRaw<{ c: string }[]>`SELECT table_name || '.' || column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND column_name ~* '(paid|refund|price(monthly|yearly)|providerprice|providersubscription|cancelatperiodend)'`;
    expect(cols).toEqual([]);
    const enums = await prisma.$queryRaw<{ e: string }[]>`SELECT t.typname || '.' || e.enumlabel AS e FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname ~* '(payment|refund)' OR e.enumlabel IN ('PAID', 'PARTIALLY_PAID', 'REFUNDED', 'PARTIALLY_REFUNDED', 'PAYMENT', 'TRIALING', 'PAST_DUE')`;
    expect(enums).toEqual([]);
  });

  it('creates every index declared in the foreign-key index migration', async () => {
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261124121000_foreign_key_indexes/migration.sql'), 'utf8');
    const names = [...sql.matchAll(/CREATE INDEX "([^"]+)"/g)].map((m) => m[1]);
    expect(names.length).toBe(60);
    const present = new Set((await prisma.$queryRaw<{ indexname: string }[]>`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`).map((r) => r.indexname));
    expect(names.filter((n) => !present.has(n))).toEqual([]);
  });

  it('leaves no foreign key on hot authorization/lookup paths without a leading index', async () => {
    const unindexed = await prisma.$queryRaw<{ tbl: string; col: string }[]>`
      SELECT c.conrelid::regclass::text AS tbl, a.attname AS col FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1
        AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])`;
    const hot = ['clinic_members.userId', 'household_members.userId', 'pet_access_permissions.userId', 'invoice_items.invoiceId', 'lab_results.orderId', 'invoices.petId', 'reminders.petId', 'messages.senderId', 'conversation_members.userId', 'prescription_items.prescriptionId'];
    const left = unindexed.map((u) => `${u.tbl}.${u.col}`);
    expect(hot.filter((h) => left.includes(h))).toEqual([]);
    // remaining unindexed FKs are deliberate (tiny reference tables, low-selectivity catalog links, no payment tables remain)
    expect(left.sort()).toEqual(['appointment_services.serviceId', 'feeding_plans.foodId', 'inventory_items.medicationId', 'pets.breedId', 'pets.speciesId', 'prescription_items.medicationId', 'reviews.serviceId', 'role_permissions.permissionId', 'user_roles.roleId', 'vaccinations.vaccineId']);
  });

  it('lets the planner use the new indexes for the auth guard and access checks', async () => {
    const plans = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
      const q = (sql: string) => tx.$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(`EXPLAIN ${sql}`).then((r) => r.map((x) => x['QUERY PLAN']).join('\n'));
      return [
        await q(`SELECT "clinicId" FROM clinic_members WHERE "userId" = '00000000-0000-0000-0000-000000000001'`),
        await q(`SELECT "petId" FROM pet_access_permissions WHERE "userId" = '00000000-0000-0000-0000-000000000001'`),
        await q(`SELECT id FROM invoice_items WHERE "invoiceId" = '00000000-0000-0000-0000-000000000001'`),
      ];
    });
    expect(plans[0]).toMatch(/clinic_members_userId_idx/);
    expect(plans[1]).toMatch(/pet_access_permissions_userId_idx/);
    expect(plans[2]).toMatch(/invoice_items_invoiceId_idx/);
  });
});
