// Large datasets and staff tokens for the dashboard/reporting/pagination load test, in petcare_load ONLY.
//   DATABASE_URL=postgresql://localhost:5432/petcare_load node loadtest/setup-heavy.js
// Adds: 200k notifications for one synthetic owner, 200k audit-log rows, 5,000 inventory items with batches and
// 20,000 issued invoices for the demo clinic; writes tokens-heavy.json (platform admin, clinic vet, owners).
const { createRequire } = require('module');
const { randomUUID } = require('crypto');
const fs = require('fs');
const backend = require('path').join(__dirname, '../backend/');
const req = createRequire(backend + 'package.json');
const { PrismaClient } = req('@prisma/client');
const jwt = createRequire(req.resolve('@nestjs/jwt'))('jsonwebtoken');
const url = process.env.DATABASE_URL;
if (!/petcare_load/.test(url ?? '')) throw new Error('Refusing to run outside petcare_load');
const secret = fs.readFileSync(backend + '.env', 'utf8').match(/^JWT_ACCESS_SECRET=(.*)$/m)[1];
const sign = (sub, sid) => jwt.sign({ sub, sid }, secret, { algorithm: 'HS256', expiresIn: 4 * 3600, issuer: 'petcare-api', audience: 'petcare-web' });

(async () => {
  const p = new PrismaClient({ datasources: { db: { url } } });
  const exp = new Date(Date.now() + 7 * 86400000);
  const session = async (email) => {
    const u = await p.user.findUniqueOrThrow({ where: { email } });
    const s = await p.userSession.create({ data: { id: randomUUID(), userId: u.id, expiresAt: exp } });
    return { id: u.id, token: sign(u.id, s.id) };
  };
  const admin = await session('admin@demo.petcare.local');
  const vet = await session('vet@demo.petcare.local');
  const clinic = await p.clinic.findFirstOrThrow({ where: { isDemo: true }, include: { branches: true } });
  const owners = JSON.parse(fs.readFileSync(__dirname + '/tokens.json', 'utf8')).users;
  const heavyOwner = await p.pet.findUniqueOrThrow({ where: { id: owners[0].petId }, select: { primaryOwnerId: true } });
  const pet = owners[0].petId;
  const ins = (sql) => p.$executeRawUnsafe(sql);

  if (!(await p.notification.count({ where: { userId: heavyOwner.primaryOwnerId } }))) {
    await ins(`INSERT INTO notifications (id, "userId", category, title, body, "dedupeKey", "createdAt", "updatedAt", "readAt")
      SELECT gen_random_uuid(), '${heavyOwner.primaryOwnerId}', 'SYSTEM', 'Load notification ' || g, 'Body ' || g, 'load:' || g || ':' || gen_random_uuid(), now() - (g || ' seconds')::interval, now(), CASE WHEN g % 3 = 0 THEN NULL ELSE now() END
      FROM generate_series(1, 200000) g`);
  }
  if ((await p.auditLog.count()) < 150000) {
    await ins(`INSERT INTO audit_logs (id, "actorId", action, "entityType", "entityId", "clinicId", "createdAt")
      SELECT gen_random_uuid(), '${admin.id}', (ARRAY['pet.update','appointment.confirm','auth.login','invoice.issue'])[1 + g % 4], 'load', g::text, CASE WHEN g % 2 = 0 THEN '${clinic.id}'::uuid END, now() - (g || ' seconds')::interval
      FROM generate_series(1, 200000) g`);
  }
  if ((await p.inventoryItem.count({ where: { clinicId: clinic.id } })) < 5000) {
    await ins(`INSERT INTO inventory_items (id, "clinicId", sku, name, category, unit, "reorderLevel", "unitPrice", "quantityOnHand", "isActive", "updatedAt")
      SELECT gen_random_uuid(), '${clinic.id}', 'LOAD-' || g, 'Load item ' || g, (ARRAY['MEDICATION','SUPPLY','FOOD','VACCINE','OTHER'])[1 + g % 5]::"InventoryCategory", 'unit', 10, 2.5, CASE WHEN g % 10 = 0 THEN 3 ELSE 50 END, true, now()
      FROM generate_series(1, 5000) g`);
    await ins(`INSERT INTO inventory_batches (id, "itemId", "lotNumber", "expiryDate", quantity, "updatedAt")
      SELECT gen_random_uuid(), i.id, 'LOT-' || i.sku, current_date + ((random() * 400)::int), i."quantityOnHand", now() FROM inventory_items i WHERE i.sku LIKE 'LOAD-%'`);
  }
  if ((await p.invoice.count({ where: { clinicId: clinic.id } })) < 20000) {
    await ins(`INSERT INTO invoices (id, "clinicId", "branchId", number, "petId", status, currency, subtotal, "taxTotal", total, "issuedAt", "createdById", "createdAt", "updatedAt")
      SELECT gen_random_uuid(), '${clinic.id}', '${clinic.branches[0].id}', 'LOAD-' || g, '${pet}', 'ISSUED', 'GBP', 50, 10, 60, now() - ((g % 365) || ' days')::interval, '${vet.id}', now() - ((g % 365) || ' days')::interval, now()
      FROM generate_series(1, 20000) g`);
    await ins(`INSERT INTO invoice_items (id, "invoiceId", type, description, quantity, "unitPrice", "lineTotal", "updatedAt")
      SELECT gen_random_uuid(), i.id, 'CONSULTATION', 'Consultation', 1, 50, 50, now() FROM invoices i WHERE i.number LIKE 'LOAD-%'`);
  }
  await ins('ANALYZE');
  fs.writeFileSync(__dirname + '/tokens-heavy.json', JSON.stringify({ admin: admin.token, vet: vet.token, clinicId: clinic.id, heavyOwner: owners[0].token, owners: owners.slice(1, 200).map((o) => o.token) }));
  console.log('heavy datasets ready');
  await p.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
