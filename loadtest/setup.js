// Creates N synthetic load-test owners in petcare_load ONLY (fictional emails @test.petcare.local), each with a household,
// a pet and a live session, and writes signed access tokens to tokens.json. Tokens are signed with the local dev secret.
const { createRequire } = require('module');
const { randomUUID } = require('crypto');
const fs = require('fs');
const backend = require('path').join(__dirname, '../backend/');
const req = createRequire(backend + 'package.json');
const { PrismaClient } = req('@prisma/client');
const jwt = createRequire(req.resolve('@nestjs/jwt'))('jsonwebtoken');
const N = Number(process.argv[2] ?? 1000);
const url = process.env.DATABASE_URL;
if (!/petcare_load/.test(url ?? '')) throw new Error('Refusing to run outside petcare_load');
const secret = fs.readFileSync(backend + '.env', 'utf8').match(/^JWT_ACCESS_SECRET=(.*)$/m)[1];
(async () => {
  const p = new PrismaClient({ datasources: { db: { url } } });
  const role = await p.role.findUniqueOrThrow({ where: { code: 'PET_OWNER' } });
  const dog = await p.species.findUniqueOrThrow({ where: { code: 'DOG' } });
  const users = [], profiles = [], roles = [], households = [], members = [], pets = [], sessions = [], out = [];
  const exp = new Date(Date.now() + 7 * 86400000);
  for (let i = 0; i < N; i++) {
    const u = randomUUID(), h = randomUUID(), pet = randomUUID(), s = randomUUID();
    users.push({ id: u, email: `loadtest.${i}.${Date.now()}@test.petcare.local`, emailVerifiedAt: new Date() });
    profiles.push({ userId: u, firstName: 'Load', lastName: `Tester ${i}` });
    roles.push({ userId: u, roleId: role.id });
    households.push({ id: h, name: `Load household ${i}`, createdById: u });
    members.push({ householdId: h, userId: u, role: 'PET_OWNER' });
    pets.push({ id: pet, householdId: h, primaryOwnerId: u, name: `Loadpet ${i}`, speciesId: dog.id });
    sessions.push({ id: s, userId: u, expiresAt: exp });
    out.push({ token: jwt.sign({ sub: u, sid: s }, secret, { algorithm: 'HS256', expiresIn: 4 * 3600, issuer: 'petcare-api', audience: 'petcare-web' }), petId: pet });
  }
  for (const [model, rows] of [['user', users], ['userProfile', profiles], ['userRole', roles], ['household', households], ['householdMember', members], ['pet', pets], ['userSession', sessions]]) {
    for (let i = 0; i < rows.length; i += 500) await p[model].createMany({ data: rows.slice(i, i + 500) });
  }
  const clinic = await p.clinic.findFirstOrThrow({ where: { isDemo: true }, include: { branches: true, services: true } });
  fs.writeFileSync(__dirname + '/tokens.json', JSON.stringify({ users: out, clinicId: clinic.id, slug: clinic.slug, branchId: clinic.branches[0].id, serviceId: clinic.services[0].id }));
  console.log(`created ${N} users; clinic ${clinic.slug}`);
  await p.$disconnect();
})();
