import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, grantPlan, registerUser, TestClinic, TestUser } from '../utils';

describe('Lab, pharmacy, inventory, billing & reviews', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  let owner: TestUser;
  let petId: string;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app);
    await grantPlan(prisma, { clinicId: clinic.clinicId }, 'CLINIC_PROFESSIONAL');
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Ops')).id;
    await prisma.medicalRecordAccess.create({ data: { petId, clinicId: clinic.clinicId, scope: 'BASIC', grantedById: owner.id } });
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const H = () => clinicHeaders(clinic);

  it('runs the lab workflow; owners only see results after veterinary review', async () => {
    const order = (await http().post('/api/v1/lab-orders').set(H()).send({ petId, priority: 'URGENT', laboratory: 'In-house', items: [{ testType: 'BLOOD', testName: 'Biochemistry panel' }] }).expect(201)).body.data;
    expect(order.status).toBe('REQUESTED');
    await http().post(`/api/v1/lab-orders/${order.id}/results`).set(H()).send({ resultDate: new Date().toISOString(), values: [] }).expect(409);
    await http().post(`/api/v1/clinic/lab-orders/${order.id}/status`).set(H()).send({ status: 'PROCESSING' }).expect(409);
    await http().post(`/api/v1/clinic/lab-orders/${order.id}/status`).set(H()).send({ status: 'SAMPLE_COLLECTED' }).expect(200);
    await http().post(`/api/v1/clinic/lab-orders/${order.id}/status`).set(H()).send({ status: 'PROCESSING' }).expect(200);
    const withResults = (await http().post(`/api/v1/lab-orders/${order.id}/results`).set(H()).send({ resultDate: new Date().toISOString(), laboratory: 'In-house', values: [{ analyte: 'ALT', value: '142', unit: 'U/L', referenceLow: 10, referenceHigh: 100 }, { analyte: 'Glucose', value: '5.2', unit: 'mmol/L', referenceLow: 3.9, referenceHigh: 6.1 }] }).expect(201)).body.data;
    expect(withResults.status).toBe('RESULT_READY');
    expect(withResults.results[0].values.find((v: { analyte: string }) => v.analyte === 'ALT').flag).toBe('HIGH');
    let ownerView = (await http().get(`/api/v1/pets/${petId}/lab-results`).set(auth(owner)).expect(200)).body.data;
    expect(ownerView.results).toHaveLength(0);
    expect(ownerView.pending).toHaveLength(1);
    // correction creates version 2; version 1 is preserved
    const corrected = (await http().post(`/api/v1/lab-orders/${order.id}/results`).set(H()).send({ resultDate: new Date().toISOString(), values: [{ analyte: 'ALT', value: '98', unit: 'U/L', referenceLow: 10, referenceHigh: 100 }] }).expect(201)).body.data;
    expect(corrected.results.map((r: { version: number }) => r.version)).toEqual([2, 1]);
    await http().post(`/api/v1/clinic/lab-results/${corrected.results[1].id}/review`).set(H()).send({}).expect(409);
    await http().post(`/api/v1/clinic/lab-results/${corrected.results[0].id}/review`).set(H()).send({ vetComments: 'Within range on re-run' }).expect(200);
    ownerView = (await http().get(`/api/v1/pets/${petId}/lab-results`).set(auth(owner)).expect(200)).body.data;
    expect(ownerView.results).toHaveLength(1);
    expect(ownerView.results[0]).toMatchObject({ version: 2, vetComments: 'Within range on re-run' });
    expect(await prisma.outboxEvent.count({ where: { type: 'lab.result_released', aggregateId: corrected.results[0].id } })).toBe(1);
  });

  it('restricts lab technicians to assigned or unassigned work', async () => {
    const tech = await registerUser(app);
    await http().post('/api/v1/clinic/staff').set(H()).send({ email: tech.email, roles: ['LAB_TECHNICIAN'] }).expect(201);
    const other = await registerUser(app);
    await http().post('/api/v1/clinic/staff').set(H()).send({ email: other.email, roles: ['LAB_TECHNICIAN'] }).expect(201);
    const o = (await http().post('/api/v1/lab-orders').set(H()).send({ petId, assignedToId: other.id, items: [{ testType: 'URINE', testName: 'Urinalysis' }] }).expect(201)).body.data;
    await http().get(`/api/v1/clinic/lab-orders/${o.id}`).set(clinicHeaders(clinic, tech)).expect(404);
    await http().get(`/api/v1/clinic/lab-orders/${o.id}`).set(clinicHeaders(clinic, other)).expect(200);
    await http().post('/api/v1/lab-orders').set(clinicHeaders(clinic, tech)).send({ petId, items: [{ testType: 'URINE', testName: 'x' }] }).expect(403);
  });

  it('dispenses medication with FEFO stock movements and refill limits', async () => {
    const item = (await http().post('/api/v1/clinic/inventory').set(H()).send({ sku: `MED-${Date.now()}`, name: 'Meloxicam 1.5mg/ml 10ml', category: 'MEDICATION', unit: 'bottle', reorderLevel: 2, unitPrice: 12.5 }).expect(201)).body.data;
    await http().post(`/api/v1/clinic/inventory/${item.id}/receive`).set(H()).send({ lotNumber: 'LATE', quantity: 2, expiryDate: '2030-01-01' }).expect(201);
    await http().post(`/api/v1/clinic/inventory/${item.id}/receive`).set(H()).send({ lotNumber: 'EARLY', quantity: 1, expiryDate: '2029-01-01' }).expect(201);
    const rx = (await http().post('/api/v1/prescriptions').set(H()).send({ petId, items: [{ medicationName: 'Meloxicam', dosage: '1 ml', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: new Date().toISOString().slice(0, 10), durationDays: 10, refillsAllowed: 1 }] }).expect(201)).body.data;
    const pharmacist = await registerUser(app);
    await http().post('/api/v1/clinic/staff').set(H()).send({ email: pharmacist.email, roles: ['PHARMACIST'] }).expect(201);
    const P = clinicHeaders(clinic, pharmacist);
    const dispenseOnce = async (qty: number) => {
      const po = (await http().post('/api/v1/clinic/pharmacy/orders').set(P).send({ prescriptionId: rx.id, prescriptionItemId: rx.items[0].id, inventoryItemId: item.id, quantity: qty }).expect(201)).body.data;
      return http().post(`/api/v1/clinic/pharmacy/orders/${po.id}/dispense`).set(P);
    };
    expect((await dispenseOnce(2)).status).toBe(200);
    const batches = await prisma.inventoryBatch.findMany({ where: { itemId: item.id } });
    expect(batches.find((b) => b.lotNumber === 'EARLY')!.quantity).toBe(0);
    expect(batches.find((b) => b.lotNumber === 'LATE')!.quantity).toBe(1);
    const insufficient = await dispenseOnce(5);
    expect(insufficient.status).toBe(409);
    expect(insufficient.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await dispenseOnce(1)).status).toBe(200); // refill 1 of 1
    await http().post(`/api/v1/clinic/inventory/${item.id}/receive`).set(H()).send({ lotNumber: 'NEW', quantity: 5, expiryDate: '2031-01-01' }).expect(201);
    const noRefills = await dispenseOnce(1);
    expect(noRefills.body.error.code).toBe('NO_REFILLS_LEFT');
    expect((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).quantityOnHand).toBe(5);
    expect(await prisma.inventoryMovement.count({ where: { itemId: item.id, type: 'DISPENSE' } })).toBe(3);
  });

  it('gates inventory and billing behind access-tier features', async () => {
    const starter = await createClinic(app);
    await grantPlan(prisma, { clinicId: starter.clinicId }, 'CLINIC_STARTER');
    const r = await http().get('/api/v1/clinic/inventory').set(clinicHeaders(starter)).expect(402);
    expect(r.body.error.code).toBe('PLAN_FEATURE_UNAVAILABLE');
  });

  it('issues and voids invoices and shows issued ones to the owner (no payment processing)', async () => {
    const inv = (await http().post('/api/v1/clinic/invoices').set(H()).send({ petId, items: [{ type: 'CONSULTATION', description: 'Consultation', quantity: 1, unitPrice: 55, taxRatePercent: 20 }, { type: 'MEDICATION', description: 'Meloxicam', quantity: 2, unitPrice: 12.5, discountAmount: 5 }] }).expect(201)).body.data;
    expect(inv).toMatchObject({ status: 'DRAFT', subtotal: 80, discountTotal: 5, taxTotal: 11, total: 86 });
    expect(inv.number).toMatch(/^INV-\d{4}-\d{5}$/);
    expect(inv).not.toHaveProperty('amountPaid');
    expect(inv).not.toHaveProperty('payments');
    await http().get(`/api/v1/invoices/${inv.id}`).set(auth(owner)).expect(404); // drafts are not visible
    await http().post(`/api/v1/clinic/invoices/${inv.id}/issue`).set(H()).expect(200);
    await http().patch(`/api/v1/clinic/invoices/${inv.id}`).set(H()).send({ notes: 'x' }).expect(409);
    const mine = (await http().get('/api/v1/invoices').set(auth(owner)).expect(200)).body.data;
    expect(mine.find((i: { id: string }) => i.id === inv.id)).toMatchObject({ status: 'ISSUED', total: 86 });
    const ownerView = (await http().get(`/api/v1/invoices/${inv.id}`).set(auth(owner)).expect(200)).body.data;
    expect(ownerView).not.toHaveProperty('onlinePayment');
    const pdf = await http().get(`/api/v1/invoices/${inv.id}/pdf`).set(auth(owner)).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (d: Buffer) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await http().get(`/api/v1/clinic/invoices/${inv.id}`).set(clinicHeaders(await createClinic(app))).expect(404);
    await http().post(`/api/v1/clinic/invoices/${inv.id}/void`).set(H()).send({ reason: 'Issued to the wrong pet' }).expect(200);
    await http().post(`/api/v1/clinic/invoices/${inv.id}/void`).set(H()).send({ reason: 'again' }).expect(409);
  });

  it('exposes no payment, refund, checkout or webhook endpoints', async () => {
    const inv = (await http().post('/api/v1/clinic/invoices').set(H()).send({ petId, items: [{ type: 'OTHER', description: 'Item', quantity: 1, unitPrice: 20 }] }).expect(201)).body.data;
    await http().post(`/api/v1/clinic/invoices/${inv.id}/payments`).set(H()).set('Idempotency-Key', randomUUID()).send({ amount: 10, method: 'CASH' }).expect(404);
    await http().post(`/api/v1/clinic/payments/${randomUUID()}/refund`).set(H()).set('Idempotency-Key', randomUUID()).send({ amount: 1, reason: 'test' }).expect(404);
    await http().post('/api/v1/payments/checkout').set(auth(owner)).set('Idempotency-Key', randomUUID()).send({ invoiceId: inv.id }).expect(404);
    await http().post('/api/v1/payments/webhooks/stripe').set('Content-Type', 'application/json').send('{}').expect(404);
    await http().get('/api/v1/subscription-plans').expect(404);
    await http().post('/api/v1/subscriptions/checkout').set(auth(owner)).send({ planCode: 'PREMIUM', interval: 'month' }).expect(404);
    const me = (await http().get('/api/v1/subscriptions/me').set(auth(owner)).expect(200)).body.data;
    expect(me).not.toHaveProperty('onlinePayments');
    expect(me.entitlements.maxPets).toBeGreaterThan(0);
  });

  it('allows one verified review per completed appointment and moderates reported reviews', async () => {
    const appt = await prisma.appointment.create({ data: { reference: `PC-T${Date.now()}`, petId, bookedById: owner.id, clinicId: clinic.clinicId, branchId: clinic.branchId, doctorId: clinic.doctorId, serviceId: clinic.serviceId, startAt: new Date(Date.now() - 7 * 86_400_000), endAt: new Date(Date.now() - 7 * 86_400_000 + 1_800_000), status: 'COMPLETED', completedAt: new Date() } });
    const r = await http().post(`/api/v1/appointments/${appt.id}/review`).set(auth(owner)).send({ rating: 5, body: 'Kind and thorough team, thank you!' }).expect(201);
    expect(r.body.data.isVerifiedAppointment).toBe(true);
    await http().post(`/api/v1/appointments/${appt.id}/review`).set(auth(owner)).send({ rating: 1, body: 'Trying to review twice here' }).expect(409);
    expect((await prisma.clinic.findUniqueOrThrow({ where: { id: clinic.clinicId } })).ratingCount).toBe(1);
    await http().post(`/api/v1/clinic/reviews/${r.body.data.id}/respond`).set(H()).send({ text: 'Thank you for visiting!' }).expect(200);
    for (let i = 0; i < 3; i++) await http().post(`/api/v1/reviews/${r.body.data.id}/report`).set(auth(await registerUser(app))).send({ text: 'Looks fake' }).expect(201);
    expect((await prisma.review.findUniqueOrThrow({ where: { id: r.body.data.id } })).status).toBe('PENDING_MODERATION');
    expect((await prisma.clinic.findUniqueOrThrow({ where: { id: clinic.clinicId } })).ratingCount).toBe(0);
    const pending = await prisma.appointment.create({ data: { reference: `PC-U${Date.now()}`, petId, bookedById: owner.id, clinicId: clinic.clinicId, branchId: clinic.branchId, doctorId: clinic.doctorId, startAt: new Date(Date.now() + 9 * 86_400_000), endAt: new Date(Date.now() + 9 * 86_400_000 + 1_800_000), status: 'PENDING' } });
    await http().post(`/api/v1/appointments/${pending.id}/review`).set(auth(owner)).send({ rating: 4, body: 'Not yet visited the clinic' }).expect(409);
  });

  it('produces clinic reports', async () => {
    const inv = (await http().post('/api/v1/clinic/invoices').set(H()).send({ petId, items: [{ type: 'OTHER', description: 'Report item', quantity: 1, unitPrice: 30 }] }).expect(201)).body.data;
    await http().post(`/api/v1/clinic/invoices/${inv.id}/issue`).set(H()).expect(200);
    const res = await http().get('/api/v1/clinic/reports').set(H()).query({ from: new Date(Date.now() - 30 * 86_400_000).toISOString(), to: new Date(Date.now() + 86_400_000).toISOString() }).expect(200);
    expect(res.body.data.appointments.total).toBeGreaterThan(0);
    expect(res.body.data.invoiced.total).toBeGreaterThan(0);
    expect(res.body.data).not.toHaveProperty('revenue');
    expect(res.body.data.advanced).toBe(true);
  });
});
