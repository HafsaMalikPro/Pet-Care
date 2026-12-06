// 300 synthetic owners WITH passwords in petcare_load ONLY, for the sign-in load test (auth.k6.js).
//   DATABASE_URL=postgresql://localhost:5432/petcare_load node loadtest/setup-auth.js
// The hash uses the API's own argon2 parameters, so a sign-in costs exactly what it costs in production.
const { createRequire } = require('module');
const { randomUUID } = require('crypto');
const fs = require('fs');
const backend = require('path').join(__dirname, '../backend/');
const req = createRequire(backend + 'package.json');
const { PrismaClient } = req('@prisma/client');
const argon2 = req('argon2');
const url = process.env.DATABASE_URL;
if (!/petcare_load/.test(url ?? '')) throw new Error('Refusing to run outside petcare_load');
const PASSWORD = 'Load-Test-Pass-91';
(async () => {
  const src = fs.readFileSync(backend + 'src/modules/auth/auth.service.ts', 'utf8');
  const m = src.match(/const ARGON[^=]*=\s*(\{[^}]*\})/);
  // eslint-disable-next-line no-new-func
  const opts = m ? Function(`"use strict"; const argon2 = arguments[0]; return (${m[1]});`)(argon2) : { type: argon2.argon2id };
  const hash = await argon2.hash(PASSWORD, opts);
  const p = new PrismaClient({ datasources: { db: { url } } });
  const role = await p.role.findUniqueOrThrow({ where: { code: 'PET_OWNER' } });
  const stamp = Date.now();
  const users = Array.from({ length: 300 }, (_, i) => ({ id: randomUUID(), email: `authload.${i}.${stamp}@test.petcare.local`, passwordHash: hash, emailVerifiedAt: new Date() }));
  await p.user.createMany({ data: users });
  await p.userProfile.createMany({ data: users.map((u, i) => ({ userId: u.id, firstName: 'Auth', lastName: `Load ${i}`, timezone: 'Europe/London' })) });
  await p.userRole.createMany({ data: users.map((u) => ({ userId: u.id, roleId: role.id })) });
  fs.writeFileSync(__dirname + '/auth-users.json', JSON.stringify({ password: PASSWORD, emails: users.map((u) => u.email) }));
  console.log('created 300 sign-in users', JSON.stringify(opts));
  await p.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
