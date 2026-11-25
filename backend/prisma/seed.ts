/* eslint-disable no-console */
import { ContentType, LifeStage, PlanAudience, PrismaClient, RoleCode } from '@prisma/client';
import * as argon2 from 'argon2';
import { PERMISSIONS, ROLE_DEFINITIONS } from '../src/common/authz/permissions';
import { BREEDS, FEATURE_FLAGS, LIFE_STAGES, MEASUREMENT_UNITS, MEDICAL_RECORD_CATEGORIES, PLANS, SEED_ARTICLES, SERVICE_CATEGORIES, SPECIES, SYSTEM_AUTHOR_ID, VACCINES } from './seed-data';

const prisma = new PrismaClient();
const ARGON = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

async function seedReferenceData() {
  // Remove permissions that are no longer in the catalog (e.g. platform:payments.view after payments were removed).
  const stale = await prisma.permission.findMany({ where: { code: { notIn: Object.keys(PERMISSIONS) } }, select: { id: true } });
  if (stale.length) {
    await prisma.rolePermission.deleteMany({ where: { permissionId: { in: stale.map((p) => p.id) } } });
    await prisma.permission.deleteMany({ where: { id: { in: stale.map((p) => p.id) } } });
  }
  for (const [code, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { code }, update: { description }, create: { code, description } });
  }
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.code, p.id]));
  for (const [code, def] of Object.entries(ROLE_DEFINITIONS) as [RoleCode, (typeof ROLE_DEFINITIONS)[RoleCode]][]) {
    const role = await prisma.role.upsert({ where: { code }, update: { name: def.name, scope: def.scope, description: def.description }, create: { code, name: def.name, scope: def.scope, description: def.description } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    if (def.permissions.length) await prisma.rolePermission.createMany({ data: def.permissions.map((p) => ({ roleId: role.id, permissionId: perms.get(p)! })) });
  }

  for (const s of SPECIES) await prisma.species.upsert({ where: { code: s.code }, update: { name: s.name, sortOrder: s.sortOrder }, create: s });
  const species = new Map((await prisma.species.findMany()).map((s) => [s.code, s.id]));
  for (const [code, { names, source }] of Object.entries(BREEDS)) {
    for (const name of names) {
      await prisma.breed.upsert({ where: { speciesId_name: { speciesId: species.get(code)!, name } }, update: { source }, create: { speciesId: species.get(code)!, name, source, sourceUpdatedAt: new Date('2026-01-01') } });
    }
  }
  for (const v of VACCINES.items) {
    await prisma.vaccineCatalog.upsert({ where: { name: v.name }, update: { ...v, source: VACCINES.source, sourceUpdatedAt: VACCINES.sourceUpdatedAt }, create: { ...v, source: VACCINES.source, sourceUpdatedAt: VACCINES.sourceUpdatedAt } });
  }
  for (const ls of LIFE_STAGES) {
    const data = { label: ls.label, minAgeMonths: ls.minAgeMonths, maxAgeMonths: ls.maxAgeMonths, description: ls.description, careFocus: ls.careFocus, source: ls.source, sourceUpdatedAt: new Date(ls.sourceUpdatedAt) };
    await prisma.lifeStageDefinition.upsert({
      where: { speciesId_stage: { speciesId: species.get(ls.species)!, stage: ls.stage as LifeStage } },
      update: data,
      create: { ...data, speciesId: species.get(ls.species)!, stage: ls.stage as LifeStage },
    });
  }
  for (const p of PLANS) {
    const data = { name: p.name, audience: p.audience as PlanAudience, description: p.description, priceMonthly: p.priceMonthly, priceYearly: p.priceYearly, entitlements: p.entitlements, features: [...p.features], sortOrder: p.sortOrder };
    await prisma.subscriptionPlan.upsert({ where: { code: p.code }, update: data, create: { code: p.code, ...data } });
  }
  for (const f of FEATURE_FLAGS) await prisma.featureFlag.upsert({ where: { key: f.key }, update: { description: f.description }, create: f });
  // Payments are out of scope for this release: remove the obsolete flag if an older seed created it.
  await prisma.featureFlag.deleteMany({ where: { key: 'online_payments' } });
  const settings: Record<string, unknown> = {
    service_categories: SERVICE_CATEGORIES,
    measurement_units: MEASUREMENT_UNITS,
    medical_record_categories: MEDICAL_RECORD_CATEGORIES,
    appointment_defaults: { reservationHoldMinutes: 10, cancellationWindowHours: 24, minLeadTimeMinutes: 60, maxAdvanceDays: 90, requireConfirmation: true, defaultReminderLeadMinutes: [1440, 120] },
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.systemSetting.upsert({ where: { key }, update: { value: value as object }, create: { key, value: value as object } });
  }
  // Initial content: created once, never overwritten (admins may edit or archive it).
  for (const a of SEED_ARTICLES) {
    await prisma.contentArticle.upsert({ where: { slug: a.slug }, update: {}, create: { ...a, type: a.type as ContentType, status: 'PUBLISHED', publishedAt: new Date(), authorId: SYSTEM_AUTHOR_ID, sourceUpdatedAt: a.source ? new Date() : null } });
  }
  console.log('✔ reference data (roles, permissions, species, breeds, vaccines, life stages, plans, settings, content)');
}

async function upsertUser(email: string, password: string, firstName: string, lastName: string, roles: RoleCode[], timezone = 'Europe/London') {
  const hash = await argon2.hash(password, ARGON);
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, passwordHash: hash, emailVerifiedAt: new Date(), isDemo: true, profile: { create: { firstName, lastName, timezone } } },
  });
  for (const code of roles) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code } });
    await prisma.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: role.id } }, update: {}, create: { userId: user.id, roleId: role.id } });
  }
  let household = await prisma.household.findFirst({ where: { createdById: user.id } });
  if (!household) household = await prisma.household.create({ data: { name: `${firstName}'s household`, createdById: user.id, isDemo: true, members: { create: { userId: user.id, role: 'PET_OWNER' } } } });
  return { user, household };
}

/** Demo records are flagged isDemo and shown with DEMO labels. Never created in production unless SEED_DEMO=true. */
async function seedDemo() {
  const pw = process.env.DEMO_PASSWORD ?? 'DemoPassword123';
  const { user: admin } = await upsertUser('admin@demo.petcare.local', pw, 'Morgan', 'Admin', ['SUPER_ADMIN', 'PET_OWNER']);
  const { user: vet } = await upsertUser('vet@demo.petcare.local', pw, 'Priya', 'Raman', ['PET_OWNER']);
  const { user: reception } = await upsertUser('reception@demo.petcare.local', pw, 'Sam', 'Okafor', ['PET_OWNER']);
  const { user: owner, household } = await upsertUser('owner@demo.petcare.local', pw, 'Alex', 'Rivera', ['PET_OWNER']);

  let clinic = await prisma.clinic.findUnique({ where: { slug: 'harbor-view-vet-demo' } });
  if (!clinic) {
    clinic = await prisma.clinic.create({
      data: {
        slug: 'harbor-view-vet-demo', name: 'Harbor View Veterinary Clinic', legalName: 'Harbor View Veterinary Ltd (DEMO)', registrationNumber: 'DEMO-000123', country: 'GB',
        description: 'DEMO clinic: a fictional small-animal practice used to demonstrate PetCare. Not a real clinic.',
        email: 'hello@harborview.demo', phone: '+44 20 0000 0000', website: 'https://example.com', currency: 'GBP', emergencyServices: true,
        facilities: ['In-house laboratory', 'Digital X-ray', 'Surgery suite', 'Parking'], responsibleVetName: 'Dr Priya Raman (DEMO)', licenseInfo: 'DEMO registration',
        verificationStatus: 'VERIFIED', verifiedAt: new Date(), isDemo: true, createdById: vet.id,
        settings: { reservationHoldMinutes: 10, cancellationWindowHours: 24, minLeadTimeMinutes: 60, maxAdvanceDays: 90, requireConfirmation: true },
        policies: 'Please cancel at least 24 hours in advance. Late cancellations may be charged per clinic policy.',
        branches: { create: { name: 'Harbor View, Central', addressLine1: '1 Demo Quay', city: 'London', postalCode: 'E1 0AA', country: 'GB', latitude: 51.5079, longitude: -0.0877, timezone: 'Europe/London', isMain: true, emergencyAvailable: true, phone: '+44 20 0000 0000' } },
      },
    });
    const branch = await prisma.clinicBranch.findFirstOrThrow({ where: { clinicId: clinic.id } });
    for (let d = 0; d < 7; d++) {
      await prisma.clinicOpeningHours.create({ data: { branchId: branch.id, dayOfWeek: d, opensAt: d === 0 ? null : '08:30', closesAt: d === 0 ? null : d === 6 ? '13:00' : '18:00', isClosed: d === 0 } });
    }
    const vetMember = await prisma.clinicMember.create({ data: { clinicId: clinic.id, userId: vet.id, roles: ['CLINIC_ADMIN', 'VETERINARIAN'], title: 'Clinical director' } });
    await prisma.clinicMember.create({ data: { clinicId: clinic.id, userId: reception.id, roles: ['RECEPTIONIST'], title: 'Front desk' } });
    const doctor = await prisma.doctor.create({
      data: {
        clinicId: clinic.id, memberId: vetMember.id, displayName: 'Dr Priya Raman', bio: 'DEMO profile. Small-animal general practice.', qualifications: ['BVSc (DEMO)'], experienceYears: 9,
        languages: ['English', 'Tamil'], consultationTypes: ['IN_PERSON', 'VIRTUAL'], speciesTreated: ['DOG', 'CAT', 'RABBIT'],
        specializations: { create: [{ name: 'General practice' }, { name: 'Dentistry' }] },
        credentials: { create: { type: 'LICENSE', title: 'Veterinary surgeon registration (DEMO)', licenseNumber: 'DEMO-7788', country: 'GB', status: 'VERIFIED', reviewedAt: new Date() } },
      },
    });
    const doctor2 = await prisma.doctor.create({
      data: { clinicId: clinic.id, displayName: 'Dr Tom Becker', bio: 'DEMO profile. Feline medicine.', qualifications: ['DVM (DEMO)'], experienceYears: 5, languages: ['English', 'German'], consultationTypes: ['IN_PERSON'], speciesTreated: ['CAT', 'DOG'], specializations: { create: [{ name: 'Feline medicine' }] } },
    });
    for (const doc of [doctor, doctor2]) {
      for (let d = 1; d <= 5; d++) {
        await prisma.doctorSchedule.create({ data: { doctorId: doc.id, branchId: branch.id, dayOfWeek: d, startTime: '09:00', endTime: '17:00', breakStart: '13:00', breakEnd: '14:00', slotMinutes: 15 } });
      }
      await prisma.doctorSchedule.create({ data: { doctorId: doc.id, branchId: branch.id, dayOfWeek: 6, startTime: '09:00', endTime: '12:30', slotMinutes: 15 } });
    }
    await prisma.clinicService.createMany({
      data: [
        { clinicId: clinic.id, name: 'General consultation', category: 'Consultation', durationMinutes: 20, price: 55, supportedSpecies: ['DOG', 'CAT', 'RABBIT'], description: 'Examination and advice for a health concern.' },
        { clinicId: clinic.id, name: 'Vaccination appointment', category: 'Vaccination', durationMinutes: 15, price: 45, supportedSpecies: ['DOG', 'CAT', 'RABBIT'], description: 'Health check and vaccination as advised by your vet.' },
        { clinicId: clinic.id, name: 'Dental check', category: 'Dental', durationMinutes: 30, price: 70, supportedSpecies: ['DOG', 'CAT'] },
        { clinicId: clinic.id, name: 'Video consultation', category: 'Telehealth', durationMinutes: 15, price: 35, supportedSpecies: ['DOG', 'CAT', 'RABBIT'], consultationType: 'VIRTUAL', description: 'Remote consultation for non-urgent questions.' },
      ],
    });
    await prisma.inventoryItem.createMany({
      data: [
        { clinicId: clinic.id, sku: 'DEMO-SUP-001', name: 'Sterile gauze swabs (DEMO)', category: 'SUPPLY', unit: 'pack', reorderLevel: 10, quantityOnHand: 40, unitCost: 2.1, unitPrice: 4 },
        { clinicId: clinic.id, sku: 'DEMO-SUP-002', name: 'Elizabethan collar, medium (DEMO)', category: 'SUPPLY', unit: 'piece', reorderLevel: 5, quantityOnHand: 3, unitCost: 3.5, unitPrice: 9 },
      ],
    });
  }

  // DEMO clinic runs on Clinic Professional so billing, inventory and pharmacy can be explored.
  const pro = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: 'CLINIC_PROFESSIONAL' } });
  if (!(await prisma.subscription.count({ where: { clinicId: clinic.id } }))) {
    await prisma.subscription.create({ data: { planId: pro.id, clinicId: clinic.id, status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 365 * 86_400_000), provider: 'demo' } });
  }
  const dogId = (await prisma.species.findUniqueOrThrow({ where: { code: 'DOG' } })).id;
  const catId = (await prisma.species.findUniqueOrThrow({ where: { code: 'CAT' } })).id;
  const existingPets = await prisma.pet.count({ where: { primaryOwnerId: owner.id } });
  if (!existingPets) {
    const lab = await prisma.breed.findFirst({ where: { speciesId: dogId, name: 'Labrador Retriever' } });
    const dsh = await prisma.breed.findFirst({ where: { speciesId: catId, name: 'Domestic shorthair' } });
    const biscuit = await prisma.pet.create({ data: { householdId: household.id, primaryOwnerId: owner.id, name: 'Biscuit', speciesId: dogId, breedId: lab?.id, gender: 'MALE', dateOfBirth: new Date('2021-04-12'), weightKg: 31.4, color: 'Yellow', neuterStatus: 'NEUTERED', isDemo: true, specialCareInstructions: 'DEMO pet. Pulls on the lead near other dogs.' } });
    await prisma.pet.create({ data: { householdId: household.id, primaryOwnerId: owner.id, name: 'Miso', speciesId: catId, breedId: dsh?.id, gender: 'FEMALE', dateOfBirth: new Date('2014-09-01'), weightKg: 4.2, color: 'Tortoiseshell', neuterStatus: 'NEUTERED', isDemo: true } });
    await prisma.petAllergy.create({ data: { petId: biscuit.id, allergen: 'Chicken (food)', reaction: 'Itchy skin', severity: 'MILD', recordedById: owner.id } });
    const now = Date.now();
    for (let i = 0; i < 6; i++) {
      await prisma.weightLog.create({ data: { petId: biscuit.id, weightKg: 32.6 - i * 0.25, measuredAt: new Date(now - (5 - i) * 30 * 86_400_000), recordedById: owner.id, notes: 'DEMO entry' } });
    }
  }
  console.log(`✔ demo data. Sign in with any of: admin@ / vet@ / reception@ / owner@demo.petcare.local (password: ${pw})`);
  void admin;
}

async function main() {
  await seedReferenceData();
  if (process.env.SEED_DEMO === 'true' || (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO !== 'false')) await seedDemo();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
