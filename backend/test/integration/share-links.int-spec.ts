import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash } from 'crypto';
import { sha256 } from '../../src/common/utils/crypto';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createPet, createTestApp, lastEmailTo, registerUser, TestUser } from '../utils';

/** Read-only links that let a vet outside PetCare see a pet's medical summary. */
describe('Share links for vets outside PetCare', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const share = (u: TestUser, body: Record<string, unknown> = {}, pet = petId) => http().post(`/api/v1/pets/${pet}/share-links`).set(auth(u)).send(body);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Pepper')).id;
    await http().post(`/api/v1/pets/${petId}/allergies`).set(auth(owner)).send({ allergen: 'Chicken', severity: 'MODERATE' }).expect(201);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('shows a curated summary without login, stores only the token hash, and logs each view', async () => {
    const link = (await share(owner, { label: 'Dr Smith, Riverside Vets' }).expect(201)).body.data;
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await prisma.petShareLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(row.tokenHash).toBe(sha256(link.token));
    expect(JSON.stringify(row)).not.toContain(link.token);
    expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);

    const view = (await http().get(`/api/v1/shared/${link.token}`).set('User-Agent', 'ClinicBrowser/1.0').expect(200)).body.data;
    expect(view.pet.name).toBe('Pepper');
    expect(view.allergies.map((a: { allergen: string }) => a.allergen)).toContain('Chicken');
    expect(view.label).toBe('Dr Smith, Riverside Vets');
    // Without consent to share contact details: name only, no email, insurance or emergency contacts.
    expect(view.sharedBy).toEqual({ name: expect.any(String) });
    expect(JSON.stringify(view)).not.toContain(owner.email);
    expect(view.insurance).toBeUndefined();
    expect(view.emergencyContacts).toEqual([]);

    const list = (await http().get(`/api/v1/pets/${petId}/share-links`).set(auth(owner)).expect(200)).body.data;
    const mine = list.find((l: { id: string }) => l.id === link.id);
    expect(mine).toMatchObject({ status: 'ACTIVE', accessCount: 1 });
    expect(mine.tokenHash).toBeUndefined();
    expect(mine.accesses[0].userAgent).toBe('ClinicBrowser/1.0');
  });

  it('includes contact details only when the owner opts in', async () => {
    const link = (await share(owner, { includeOwnerContact: true }).expect(201)).body.data;
    const view = (await http().get(`/api/v1/shared/${link.token}`).expect(200)).body.data;
    expect(view.sharedBy.email).toBe(owner.email);
  });

  it('vaccination proof for a boarding facility shows identity and vaccinations only', async () => {
    await http().post(`/api/v1/pets/${petId}/vaccinations`).set(auth(owner)).send({ vaccineName: 'Rabies', administeredAt: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10) }).expect(201);
    const link = (await share(owner, { scope: 'VACCINATIONS', label: 'Happy Paws Kennels' }).expect(201)).body.data;
    expect(link.scope).toBe('VACCINATIONS');
    const view = (await http().get(`/api/v1/shared/${link.token}`).expect(200)).body.data;
    expect(view.scope).toBe('VACCINATIONS');
    expect(view.pet.name).toBe('Pepper');
    expect(view.vaccinations.map((v: { vaccine: string }) => v.vaccine)).toContain('Rabies');
    for (const k of ['allergies', 'conditions', 'prescriptions', 'consultations', 'labResults', 'records', 'documents', 'weights']) expect(view[k]).toBeUndefined();
    await share(owner, { scope: 'EVERYTHING' }).expect(422);
  });

  it('documents: closed by default; when allowed, the vet opens the pet’s files (logged) and nothing else', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    const upload = async (pet: string, title: string) => {
      const init = (await http().post(`/api/v1/pets/${pet}/documents`).set(auth(owner)).send({ title, category: 'IMAGING', fileName: 'xray.pdf', mimeType: 'application/pdf', sizeBytes: pdf.length, checksumSha256: createHash('sha256').update(pdf).digest('hex') }).expect(201)).body.data;
      await http().put(new URL(init.upload.url).pathname).set('Content-Type', 'application/pdf').send(pdf).expect(200);
      await http().post(`/api/v1/documents/${init.document.id}/versions/1/complete`).set(auth(owner)).send({}).expect(200);
      return init.document.id as string;
    };
    const docId = await upload(petId, 'Chest X-ray');
    const otherPet = (await createPet(app, owner, 'Other')).id;
    const otherDoc = await upload(otherPet, 'Not shared');

    // Default link: titles only, no ids, the document route refuses.
    const closed = (await share(owner).expect(201)).body.data;
    const v1 = (await http().get(`/api/v1/shared/${closed.token}`).expect(200)).body.data;
    expect(v1.documents[0].id).toBeUndefined();
    await http().get(`/api/v1/shared/${closed.token}/documents/${docId}`).expect(404);

    // Documents allowed: listed with ids, opened through a short-lived URL, byte-identical, logged.
    const open = (await share(owner, { includeDocuments: true, label: 'Referral vet' }).expect(201)).body.data;
    const v2 = (await http().get(`/api/v1/shared/${open.token}`).expect(200)).body.data;
    expect(v2.documents.map((d: { id: string }) => d.id)).toContain(docId);
    expect(v2.documents.map((d: { id: string }) => d.id)).not.toContain(otherDoc);
    const signed = (await http().get(`/api/v1/shared/${open.token}/documents/${docId}`).set('User-Agent', 'ReferralClinic/1.0').expect(200)).body.data;
    const file = await http().get(new URL(signed.url).pathname).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(createHash('sha256').update(file.body as Buffer).digest('hex')).toBe(createHash('sha256').update(pdf).digest('hex'));
    const access = await prisma.petShareAccess.findFirstOrThrow({ where: { linkId: open.id, documentId: docId } });
    expect(access.userAgent).toBe('ReferralClinic/1.0');

    // Another pet's document, a deleted document, a vaccination-proof link and a revoked link: all 404.
    await http().get(`/api/v1/shared/${open.token}/documents/${otherDoc}`).expect(404);
    const proof = (await share(owner, { scope: 'VACCINATIONS', includeDocuments: true }).expect(201)).body.data;
    expect(proof.includeDocuments).toBe(false);
    await http().get(`/api/v1/shared/${proof.token}/documents/${docId}`).expect(404);
    await http().delete(`/api/v1/documents/${docId}`).set(auth(owner)).expect(200);
    await http().get(`/api/v1/shared/${open.token}/documents/${docId}`).expect(404);
    const again = await upload(petId, 'Follow-up X-ray');
    await http().post(`/api/v1/share-links/${open.id}/revoke`).set(auth(owner)).expect(201);
    await http().get(`/api/v1/shared/${open.token}/documents/${again}`).expect(404);
  });

  it('answers 404 for unknown, malformed, expired and revoked links', async () => {
    await http().get(`/api/v1/shared/${'A'.repeat(43)}`).expect(404);
    await http().get('/api/v1/shared/short').expect(404);
    await http().get(`/api/v1/shared/${'%27%20OR%201%3D1--'.padEnd(43, 'x')}`).expect(404);
    const expired = (await share(owner, { expiresInDays: 1 }).expect(201)).body.data;
    await prisma.petShareLink.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await http().get(`/api/v1/shared/${expired.token}`).expect(404);
    const revoked = (await share(owner).expect(201)).body.data;
    await http().get(`/api/v1/shared/${revoked.token}`).expect(200);
    await http().post(`/api/v1/share-links/${revoked.id}/revoke`).set(auth(owner)).expect(201);
    await http().get(`/api/v1/shared/${revoked.token}`).expect(404);
    const statuses = (await http().get(`/api/v1/pets/${petId}/share-links`).set(auth(owner)).expect(200)).body.data.map((l: { id: string; status: string }) => [l.id, l.status]);
    expect(Object.fromEntries(statuses)).toMatchObject({ [expired.id]: 'EXPIRED', [revoked.id]: 'REVOKED' });
    expect(await prisma.auditLog.count({ where: { entityId: petId, action: 'pet.share_link_revoke' } })).toBeGreaterThanOrEqual(1);
  });

  it('only owners create, list and revoke links; caregivers and strangers cannot', async () => {
    const sitter = await registerUser(app);
    await prisma.petAccessPermission.create({ data: { petId, userId: sitter.id, permissions: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS'], grantedById: owner.id } });
    await share(sitter).expect(403);
    await http().get(`/api/v1/pets/${petId}/share-links`).set(auth(sitter)).expect(403);
    const link = (await share(owner).expect(201)).body.data;
    await http().post(`/api/v1/share-links/${link.id}/revoke`).set(auth(sitter)).expect(403);
    const stranger = await registerUser(app);
    expect([403, 404]).toContain((await share(stranger)).status);
    expect([403, 404]).toContain((await http().post(`/api/v1/share-links/${link.id}/revoke`).set(auth(stranger))).status);
    await http().get(`/api/v1/shared/${link.token}`).expect(200);
  });

  it('validates the expiry and caps active links per pet', async () => {
    await share(owner, { expiresInDays: 0 }).expect(422);
    await share(owner, { expiresInDays: 31 }).expect(422);
    await share(owner, { label: 'x'.repeat(121) }).expect(422);
    const pet = (await createPet(app, owner, 'Capped')).id;
    for (let i = 0; i < 20; i++) await share(owner, {}, pet).expect(201);
    expect((await share(owner, {}, pet).expect(409)).body.error.code).toBe('TOO_MANY_SHARE_LINKS');
  });

  it('links stop working when the pet is transferred to a new owner', async () => {
    const pet = (await createPet(app, owner, 'Moving')).id;
    const link = (await share(owner, {}, pet).expect(201)).body.data;
    const newOwner = await registerUser(app);
    await http().post(`/api/v1/pets/${pet}/transfers`).set(auth(owner)).send({ email: newOwner.email }).expect(201);
    const token = ((await lastEmailTo(newOwner.email))!.text.match(/token=([A-Za-z0-9_-]+)/) ?? [])[1];
    await http().post('/api/v1/pet-transfers/accept').set(auth(newOwner)).send({ token }).expect(200);
    await http().get(`/api/v1/shared/${link.token}`).expect(404);
    expect((await prisma.petShareLink.findUniqueOrThrow({ where: { id: link.id } })).revokedAt).not.toBeNull();
  });

  it('a link whose creator lost owner access stops working even without an explicit revoke', async () => {
    const coOwnerPet = (await createPet(app, owner, 'Orphan')).id;
    const link = (await share(owner, {}, coOwnerPet).expect(201)).body.data;
    const other = await registerUser(app);
    const otherHousehold = (await prisma.pet.findUniqueOrThrow({ where: { id: (await createPet(app, other, 'Theirs')).id } })).householdId;
    // Ownership changed outside the transfer flow (e.g. an admin correction): new owner and household.
    await prisma.pet.update({ where: { id: coOwnerPet }, data: { primaryOwnerId: other.id, householdId: otherHousehold } });
    await http().get(`/api/v1/shared/${link.token}`).expect(404);
  });
});
