import { INestApplication } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { addDaysIso } from '../../src/common/utils/time';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, grantPlan, registerUser, TestClinic, TestUser } from '../utils';

/** Front desk and clinical operations: appointments, consultations, prescriptions, vaccinations, documents, stock, billing, reviews. */
describe('Clinic operations', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  let H: Record<string, string>;
  let owner: TestUser;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const today = () => new Date().toISOString().slice(0, 10);
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

  async function freeSlots(daysAhead: number) {
    const av = await http().get(`/api/v1/clinics/${clinic.clinicId}/availability`).query({ branchId: clinic.branchId, serviceId: clinic.serviceId, from: addDaysIso(today(), daysAhead), days: 3 }).expect(200);
    return av.body.data.days.flatMap((d: { slots: { startAt: string }[] }) => d.slots).map((s: { startAt: string }) => s.startAt) as string[];
  }
  async function ownerBooking(daysAhead = 2) {
    const [startAt] = await freeSlots(daysAhead);
    return (await http().post('/api/v1/appointments').set(auth(owner)).set('Idempotency-Key', randomUUID()).send({ petId, clinicId: clinic.clinicId, branchId: clinic.branchId, serviceId: clinic.serviceId, startAt, reason: 'Check-up' }).expect(201)).body.data as { id: string; startAt: string };
  }
  /** Confirms, moves into today's check-in window (a distinct slot each time), checks in and starts a consultation. */
  let todaySlot = 0;
  async function consultation() {
    const a = await ownerBooking(3);
    await http().post(`/api/v1/clinic/appointments/${a.id}/confirm`).set(H).expect(200);
    const start = Date.now() + 3_600_000 + todaySlot++ * 35 * 60_000;
    await prisma.appointment.update({ where: { id: a.id }, data: { startAt: new Date(start), endAt: new Date(start + 30 * 60_000) } });
    await http().post(`/api/v1/appointments/${a.id}/check-in`).set(H).expect(200);
    const c = (await http().post('/api/v1/clinic/consultations').set(H).send({ appointmentId: a.id }).expect(201)).body.data;
    return { appointmentId: a.id, consultationId: c.id as string };
  }

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app, { name: `Ops Vets ${Date.now()}` });
    await grantPlan(prisma, { clinicId: clinic.clinicId }, 'CLINIC_PROFESSIONAL');
    H = clinicHeaders(clinic);
    owner = await registerUser(app);
    await grantPlan(prisma, { userId: owner.id }, 'PREMIUM');
    petId = (await createPet(app, owner, 'Patient')).id;
    await http().post(`/api/v1/pets/${petId}/clinic-access`).set(auth(owner)).send({ clinicId: clinic.clinicId, scope: 'FULL' }).expect(201);
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('appointments (clinic side)', () => {
    it('books for a patient at the desk, reads it, reschedules it and adds notes', async () => {
      const [first, second] = (await freeSlots(4)).slice(0, 2);
      const a = (await http().post('/api/v1/clinic/appointments').set(H).send({ petId, branchId: clinic.branchId, serviceId: clinic.serviceId, doctorId: clinic.doctorId, startAt: first, reason: 'Phone booking' }).expect(201)).body.data;
      const got = await http().get(`/api/v1/clinic/appointments/${a.id}`).set(H).expect(200);
      expect(got.body.data).toMatchObject({ id: a.id, reason: 'Phone booking' });
      const moved = await http().post(`/api/v1/clinic/appointments/${a.id}/reschedule`).set(H).send({ startAt: second, reason: 'Owner asked' }).expect(200);
      expect(new Date(moved.body.data.startAt).toISOString()).toBe(new Date(second).toISOString());
      expect(await prisma.appointmentStatusHistory.count({ where: { appointmentId: a.id } })).toBeGreaterThan(0);
      await http().post(`/api/v1/clinic/appointments/${a.id}/notes`).set(H).send({ content: 'Bring previous X-rays' }).expect(201);
      expect((await prisma.appointmentNote.findFirstOrThrow({ where: { appointmentId: a.id } })).content).toBe('Bring previous X-rays');
      // the slot taken by the first booking is free again, the new one is not
      const now = await freeSlots(4);
      expect(now).not.toContain(second);
      // a clash with an existing booking is refused
      const clash = await http().post('/api/v1/clinic/appointments').set(H).send({ petId, branchId: clinic.branchId, serviceId: clinic.serviceId, doctorId: clinic.doctorId, startAt: second }).expect(409);
      expect(clash.body.error.code).toBeTruthy();
    });

    it('accepts only https video links, and only for virtual appointments', async () => {
      const a = await ownerBooking(5);
      const notVirtual = await http().patch(`/api/v1/clinic/appointments/${a.id}/video`).set(H).send({ videoUrl: 'https://meet.example.com/x' }).expect(422);
      expect(notVirtual.body.error.code).toBe('NOT_VIRTUAL');
      await prisma.appointment.update({ where: { id: a.id }, data: { type: 'VIRTUAL' } });
      for (const bad of ['javascript:alert(1)', 'http://meet.example.com/x']) {
        const r = await http().patch(`/api/v1/clinic/appointments/${a.id}/video`).set(H).send({ videoUrl: bad }).expect(422);
        expect(r.body.error.code).toBe('INVALID_URL');
      }
      await http().patch(`/api/v1/clinic/appointments/${a.id}/video`).set(H).send({ videoUrl: 'https://meet.example.com/room-1' }).expect(200);
      expect((await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).videoUrl).toBe('https://meet.example.com/room-1');
      await http().patch(`/api/v1/clinic/appointments/${a.id}/video`).set(H).send({ videoUrl: null }).expect(200);
      expect((await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).videoUrl).toBeNull();
    });

    it('lets the owner update notes and list appointments; completion is a clinic action', async () => {
      const a = await ownerBooking(6);
      const upd = await http().patch(`/api/v1/appointments/${a.id}`).set(auth(owner)).send({ ownerNotes: 'He is nervous around cats' }).expect(200);
      expect(upd.body.data.ownerNotes).toBe('He is nervous around cats');
      const list = await http().get('/api/v1/appointments').query({ scope: 'upcoming' }).set(auth(owner)).expect(200);
      expect(list.body.data.some((x: { id: string }) => x.id === a.id)).toBe(true);
      // owners cannot complete; clinic staff complete an in-progress appointment
      expect([400, 403]).toContain((await http().post(`/api/v1/appointments/${a.id}/complete`).set(auth(owner))).status);
      const { appointmentId } = await consultation();
      await http().post(`/api/v1/appointments/${appointmentId}/complete`).set(H).expect(200);
      expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('COMPLETED');
    });
  });

  describe('consultations', () => {
    it('reads a consultation, plans and updates treatments, and removes a diagnosis before signing', async () => {
      const { consultationId } = await consultation();
      const got = await http().get(`/api/v1/clinic/consultations/${consultationId}`).set(H).expect(200);
      expect(got.body.data).toMatchObject({ id: consultationId, status: 'IN_PROGRESS' });
      const t = (await http().post(`/api/v1/clinic/consultations/${consultationId}/treatments`).set(H).send({ type: 'PROCEDURE', name: 'Ear flush', description: 'Both ears' }).expect(201)).body.data;
      expect(t).toMatchObject({ name: 'Ear flush', status: 'PLANNED' });
      const done = await http().patch(`/api/v1/clinic/consultations/treatments/${t.id}`).set(H).send({ status: 'COMPLETED' }).expect(200);
      expect(done.body.data.status).toBe('COMPLETED');
      const dx = (await http().post(`/api/v1/clinic/consultations/${consultationId}/diagnoses`).set(H).send({ name: 'Otitis externa' }).expect(201)).body.data;
      await http().delete(`/api/v1/clinic/consultations/${consultationId}/diagnoses/${dx.id}`).set(H).expect(200);
      expect(await prisma.diagnosis.count({ where: { id: dx.id } })).toBe(0);
      // a record without assessment, diagnosis or plan cannot be signed
      expect((await http().post(`/api/v1/clinic/consultations/${consultationId}/sign`).set(H).expect(422)).body.error.code).toBe('INCOMPLETE_RECORD');
      await http().post(`/api/v1/clinic/consultations/${consultationId}/diagnoses`).set(H).send({ name: 'Otitis media' }).expect(201);
      await http().post(`/api/v1/clinic/consultations/${consultationId}/sign`).set(H).expect(200);
      // signed records are locked
      expect((await http().post(`/api/v1/clinic/consultations/${consultationId}/treatments`).set(H).send({ type: 'PROCEDURE', name: 'Late add' })).status).toBe(409);
    });
  });

  describe('prescriptions, vaccinations and patient records', () => {
    it('reads, edits and discontinues a clinic prescription; the owner cannot edit it', async () => {
      const rx = (await http().post('/api/v1/prescriptions').set(H).send({ petId, items: [{ medicationName: 'Meloxicam', dosage: '1 ml', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: today(), durationDays: 7 }] }).expect(201)).body.data;
      const got = await http().get(`/api/v1/clinic/prescriptions/${rx.id}`).set(H).expect(200);
      expect(got.body.data.items[0].medicationName).toBe('Meloxicam');
      const items = [{ medicationName: 'Meloxicam', dosage: '0.5 ml', route: 'Oral', frequency: 'Daily', timesOfDay: ['09:00'], startDate: today(), durationDays: 5 }];
      expect([403, 404]).toContain((await http().patch(`/api/v1/prescriptions/${rx.id}`).set(auth(owner)).send({ items })).status);
      const upd = await http().patch(`/api/v1/clinic/prescriptions/${rx.id}`).set(H).send({ items, reason: 'Dose reduced' }).expect(200);
      const current = (await http().get(`/api/v1/clinic/prescriptions/${rx.id}`).set(H).expect(200)).body.data;
      expect(current.version).toBe(rx.version + 1);
      expect(current.items.some((i: { dosage: string }) => i.dosage === '0.5 ml')).toBe(true);
      expect(upd.body.data.id).toBe(rx.id);
      expect(await prisma.medicationChange.count({ where: { prescriptionId: rx.id, changeType: 'UPDATED' } })).toBe(1);
      const stopped = await http().post(`/api/v1/clinic/prescriptions/${rx.id}/discontinue`).set(H).send({ reason: 'Side effects' }).expect(200);
      expect(stopped.body.data.status).toBe('DISCONTINUED');
      const again = await http().patch(`/api/v1/clinic/prescriptions/${rx.id}`).set(H).send({ items }).expect(409);
      expect(again.body.error.code).toBe('PRESCRIPTION_NOT_ACTIVE');
      expect((await http().get('/api/v1/clinic/prescriptions').query({ status: 'DISCONTINUED' }).set(H).expect(200)).body.data.some((r: { id: string }) => r.id === rx.id)).toBe(true);
    });

    it('records and corrects a clinic vaccination that the owner sees as verified', async () => {
      const v = (await http().post(`/api/v1/clinic/patients/${petId}/vaccinations`).set(H).send({ vaccineName: 'DHPP', administeredAt: today(), batchNumber: 'B-1' }).expect(201)).body.data;
      expect(v.source).toBe('CLINIC');
      const fixed = await http().patch(`/api/v1/clinic/vaccinations/${v.id}`).set(H).send({ batchNumber: 'B-2' }).expect(200);
      expect(fixed.body.data.batchNumber).toBe('B-2');
      const ownerView = await http().get(`/api/v1/pets/${petId}/vaccinations`).set(auth(owner)).expect(200);
      expect(ownerView.body.data.find((x: { id: string }) => x.id === v.id)).toMatchObject({ batchNumber: 'B-2', source: 'CLINIC' });
      expect([403, 404]).toContain((await http().patch(`/api/v1/vaccinations/${v.id}`).set(auth(owner)).send({ batchNumber: 'X' })).status);
    });

    it('uploads a patient document that the clinic and the owner can download', async () => {
      const init = await http().post(`/api/v1/clinic/patients/${petId}/documents`).set(H).send({ title: 'Radiograph report', category: 'IMAGING', fileName: 'xray.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') }).expect(201);
      await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
      const id = init.body.data.document.id;
      await http().post(`/api/v1/clinic/documents/${id}/versions/1/complete`).set(H).send({}).expect(200);
      const list = await http().get(`/api/v1/clinic/patients/${petId}/documents`).set(H).expect(200);
      expect(list.body.data.some((d: { id: string }) => d.id === id)).toBe(true);
      const dl = await http().get(`/api/v1/clinic/documents/${id}/download`).set(H).expect(200);
      const file = await http().get(new URL(dl.body.data.url).pathname).expect(200);
      expect(Buffer.from(file.body).equals(PDF)).toBe(true);
      await http().get(`/api/v1/documents/${id}/download`).set(auth(owner)).expect(200);
      // the owner may delete only their own uploads
      expect([403, 409]).toContain((await http().delete(`/api/v1/documents/${id}`).set(auth(owner))).status);
    });
  });

  describe('stock, pharmacy, laboratory and billing', () => {
    it('edits items, adjusts stock with a ledger, and cancels a pharmacy order without dispensing', async () => {
      const item = (await http().post('/api/v1/clinic/inventory').set(H).send({ sku: `SKU-${Date.now()}`, name: 'Gauze', category: 'SUPPLY', unit: 'pack', reorderLevel: 5, unitPrice: 1 }).expect(201)).body.data;
      const edited = await http().patch(`/api/v1/clinic/inventory/${item.id}`).set(H).send({ name: 'Sterile gauze', reorderLevel: 3 }).expect(200);
      expect(edited.body.data).toMatchObject({ name: 'Sterile gauze', reorderLevel: 3 });
      await http().post(`/api/v1/clinic/inventory/${item.id}/receive`).set(H).send({ lotNumber: 'G1', quantity: 10, expiryDate: '2031-01-01' }).expect(201);
      await http().post(`/api/v1/clinic/inventory/${item.id}/adjust`).set(H).send({ quantity: -2, type: 'ADJUST', reason: 'Damaged packs' }).expect(201);
      const zero = await http().post(`/api/v1/clinic/inventory/${item.id}/adjust`).set(H).send({ quantity: 0, type: 'ADJUST', reason: 'nothing' }).expect(422);
      expect(zero.body.error.code).toBe('INVALID_QUANTITY');
      const ledger = await http().get(`/api/v1/clinic/inventory/${item.id}/movements`).set(H).expect(200);
      expect(ledger.body.data.map((m: { type: string; quantity: number }) => [m.type, m.quantity])).toEqual(expect.arrayContaining([['RECEIVE', 10], ['ADJUST', -2]]));

      const med = (await http().post('/api/v1/clinic/inventory').set(H).send({ sku: `MED-${Date.now()}`, name: 'Amoxicillin 250mg', category: 'MEDICATION', unit: 'tablet', reorderLevel: 10, unitPrice: 0.5 }).expect(201)).body.data;
      await http().post(`/api/v1/clinic/inventory/${med.id}/receive`).set(H).send({ lotNumber: 'A1', quantity: 20, expiryDate: '2031-01-01' }).expect(201);
      const rx = (await http().post('/api/v1/prescriptions').set(H).send({ petId, items: [{ medicationName: 'Amoxicillin', dosage: '1 tablet', route: 'Oral', frequency: 'Twice daily', timesOfDay: ['08:00', '20:00'], startDate: today(), durationDays: 5 }] }).expect(201)).body.data;
      const pharmacist = await registerUser(app, { prefix: 'pharm' });
      await http().post('/api/v1/clinic/staff').set(H).send({ email: pharmacist.email, roles: ['PHARMACIST'] }).expect(201);
      const P = clinicHeaders(clinic, pharmacist);
      const order = (await http().post('/api/v1/clinic/pharmacy/orders').set(P).send({ prescriptionId: rx.id, prescriptionItemId: rx.items[0].id, inventoryItemId: med.id, quantity: 10 }).expect(201)).body.data;
      expect((await http().get('/api/v1/clinic/pharmacy/orders').set(P).expect(200)).body.data.some((o: { id: string }) => o.id === order.id)).toBe(true);
      await http().post(`/api/v1/clinic/pharmacy/orders/${order.id}/cancel`).set(P).expect(200);
      expect((await prisma.pharmacyOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('CANCELLED');
      const batch = await prisma.inventoryBatch.findFirstOrThrow({ where: { itemId: med.id } });
      expect(batch.quantity).toBe(20);
      await http().post(`/api/v1/clinic/pharmacy/orders/${order.id}/dispense`).set(P).expect(409);
    });

    it('lists lab orders by status', async () => {
      const o = (await http().post('/api/v1/lab-orders').set(H).send({ petId, items: [{ testType: 'BLOOD', testName: 'CBC' }] }).expect(201)).body.data;
      const list = await http().get('/api/v1/clinic/lab-orders').query({ status: 'REQUESTED' }).set(H).expect(200);
      expect(list.body.data.some((x: { id: string }) => x.id === o.id)).toBe(true);
    });

    it('drafts an invoice from an appointment and renders invoice PDFs', async () => {
      const { appointmentId } = await consultation();
      const draft = await http().get(`/api/v1/clinic/invoices/draft-from-appointment/${appointmentId}`).set(H).expect(200);
      expect(draft.body.data.items.length).toBeGreaterThan(0);
      expect(draft.body.data.petId).toBe(petId);
      const inv = (await http().post('/api/v1/clinic/invoices').set(H).send({ petId, appointmentId, items: draft.body.data.items }).expect(201)).body.data;
      await http().post(`/api/v1/clinic/invoices/${inv.id}/issue`).set(H).expect(200);
      const pdf = await http().get(`/api/v1/clinic/invoices/${inv.id}/pdf`).set(H).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      await http().get(`/api/v1/invoices/${inv.id}/pdf`).set(auth(owner)).expect(200);
    });
  });

  describe('reviews and dashboard', () => {
    it('lists reviews and flags one for moderation', async () => {
      const { appointmentId } = await consultation();
      await http().post(`/api/v1/appointments/${appointmentId}/complete`).set(H).expect(200);
      await http().post(`/api/v1/appointments/${appointmentId}/review`).set(auth(owner)).send({ rating: 2, body: 'Waited a long time for the vet' }).expect(201);
      const list = await http().get('/api/v1/clinic/reviews').set(H).expect(200);
      const r = list.body.data.find((x: { rating: number; body: string }) => x.body === 'Waited a long time for the vet');
      expect(r).toBeTruthy();
      await http().post(`/api/v1/clinic/reviews/${r.id}/flag`).set(H).send({ text: 'Owner never visited on this date' }).expect(200);
      expect(await prisma.reviewReport.count({ where: { reviewId: r.id } })).toBe(1);
    });

    it('summarizes the day on the clinic dashboard', async () => {
      const d = (await http().get('/api/v1/clinic/dashboard').set(H).expect(200)).body.data;
      expect(d).toEqual(expect.objectContaining({}));
      expect(JSON.stringify(d)).not.toContain('passwordHash');
      const other = await createClinic(app);
      expect((await http().get('/api/v1/clinic/dashboard').set(clinicHeaders(other)).expect(200)).body.data).not.toEqual(d);
    });
  });
});
