import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { addDaysIso } from '../../src/common/utils/time';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, lastEmailTo, registerUser, TestClinic, uniqueEmail } from '../utils';

describe('Clinical journey: consultation → record → prescription → follow-up', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  async function bookedAppointment(offsetDays = 0) {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner, 'Patient');
    const day = addDaysIso(new Date().toISOString().slice(0, 10), offsetDays);
    const av = await http().get(`/api/v1/clinics/${clinic.clinicId}/availability`).query({ branchId: clinic.branchId, serviceId: clinic.serviceId, from: day, days: 3 }).expect(200);
    const startAt = av.body.data.days.flatMap((d: { slots: { startAt: string }[] }) => d.slots)[0].startAt;
    const a = await http().post('/api/v1/appointments').set(auth(owner)).set('Idempotency-Key', randomUUID()).send({ petId: pet.id, clinicId: clinic.clinicId, branchId: clinic.branchId, serviceId: clinic.serviceId, startAt, reason: 'Limping' }).expect(201);
    return { owner, pet, appt: a.body.data };
  }

  it('runs the full consultation and signs a verified, owner-visible record', async () => {
    const { owner, pet, appt } = await bookedAppointment();
    const H = clinicHeaders(clinic);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/confirm`).set(H).expect(200);
    await prisma.appointment.update({ where: { id: appt.id }, data: { startAt: new Date(Date.now() + 3_600_000), endAt: new Date(Date.now() + 5_400_000) } });
    await http().post(`/api/v1/appointments/${appt.id}/check-in`).set(H).expect(200);
    const c = (await http().post('/api/v1/clinic/consultations').set(H).send({ appointmentId: appt.id }).expect(201)).body.data;
    expect(c.chiefComplaint).toBe('Limping');
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe('IN_PROGRESS');
    // idempotent start
    expect((await http().post('/api/v1/clinic/consultations').set(H).send({ appointmentId: appt.id }).expect(201)).body.data.id).toBe(c.id);

    await http().post(`/api/v1/clinic/consultations/${c.id}/observations`).set(H).send({ temperatureC: 38.6, heartRateBpm: 96, weightKg: 24.3 }).expect(201);
    expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } })).weightKg?.toNumber()).toBe(24.3);
    await http().post(`/api/v1/clinic/consultations/${c.id}/diagnoses`).set(H).send({ name: 'Soft tissue strain' }).expect(201);
    await http().post(`/api/v1/clinic/consultations/${c.id}/diagnoses`).set(H).send({ name: 'Cruciate ligament injury', isDifferential: true }).expect(201);
    const followUp = addDaysIso(new Date().toISOString().slice(0, 10), 14);
    const saved = await http().patch(`/api/v1/clinic/consultations/${c.id}`).set(H).send({ version: c.version, subjective: 'Lame on left hind for 2 days', assessment: 'Likely strain', plan: 'Rest 7 days', followUpDate: followUp, followUpInstructions: 'Recheck mobility' }).expect(200);
    await http().patch(`/api/v1/clinic/consultations/${c.id}`).set(H).send({ version: c.version, plan: 'stale write' }).expect(409);
    const rx = await http().post('/api/v1/prescriptions').set(H).send({ petId: pet.id, consultationId: c.id, items: [{ medicationName: 'Meloxicam', strength: '1.5 mg/ml', dosage: '1.6 ml', route: 'Oral', frequency: 'Once daily', timesOfDay: ['08:00'], startDate: addDaysIso(new Date().toISOString().slice(0, 10), 1), durationDays: 5 }] }).expect(201);
    expect(rx.body.data.source).toBe('CLINIC');

    const signed = await http().post(`/api/v1/clinic/consultations/${c.id}/sign`).set(H).expect(200);
    expect(signed.body.data.status).toBe('SIGNED');
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe('COMPLETED');
    await http().patch(`/api/v1/clinic/consultations/${c.id}`).set(H).send({ version: saved.body.data.version + 1, plan: 'x' }).expect(409);
    expect(await prisma.reminder.count({ where: { sourceType: 'FOLLOW_UP', sourceId: c.id, status: 'SCHEDULED' } })).toBe(2);

    const tl = await http().get(`/api/v1/pets/${pet.id}/timeline`).set(auth(owner)).expect(200);
    const consult = tl.body.data.find((e: { type: string }) => e.type === 'CONSULTATION');
    expect(consult).toMatchObject({ source: 'CLINIC', verificationStatus: 'VERIFIED' });
    expect(tl.body.data.some((e: { type: string }) => e.type === 'PRESCRIPTION')).toBe(true);
    const recs = await http().get(`/api/v1/pets/${pet.id}/medical-records`).set(auth(owner)).expect(200);
    const record = recs.body.data.find((r: { recordType: string }) => r.recordType === 'CONSULTATION_NOTE');
    expect(record.verificationStatus).toBe('VERIFIED');
    await http().patch(`/api/v1/medical-records/${record.id}`).set(auth(owner)).send({ summary: 'tampered' }).expect(409);

    // Amendment keeps the original
    await http().post(`/api/v1/clinic/consultations/${c.id}/amendments`).set(H).send({ field: 'assessment', value: 'Confirmed strain on re-read of exam', reason: 'Clarification' }).expect(201);
    const am = await prisma.clinicalAmendment.findFirstOrThrow({ where: { consultationId: c.id } });
    expect(am.previousValue).toEqual({ field: 'assessment', value: 'Likely strain' });
    const rec = await prisma.medicalRecord.findUniqueOrThrow({ where: { id: record.id }, include: { versions: true } });
    expect(rec.verificationStatus).toBe('AMENDED');
    expect(rec.versions).toHaveLength(2);
    // Moving the follow-up re-derives its reminders
    await http().post(`/api/v1/clinic/consultations/${c.id}/amendments`).set(H).send({ field: 'followUpDate', value: addDaysIso(followUp, 7), reason: 'Owner travelling' }).expect(201);
    const fr = await prisma.reminder.findMany({ where: { sourceType: 'FOLLOW_UP', sourceId: c.id, status: 'SCHEDULED' } });
    expect(fr).toHaveLength(2);
    expect(fr.some((r) => r.scheduledFor.toISOString().startsWith(addDaysIso(followUp, 7)))).toBe(true);
  });

  it('hides clinical data from receptionists and other clinics; full history only with consent', async () => {
    const { owner, pet, appt } = await bookedAppointment(2);
    const H = clinicHeaders(clinic);
    const recep = await registerUser(app);
    await http().post('/api/v1/clinic/staff').set(H).send({ email: recep.email, roles: ['RECEPTIONIST'] }).expect(201);
    const R = clinicHeaders(clinic, recep);
    const asRecep = await http().get(`/api/v1/clinic/patients/${pet.id}`).set(R).expect(200);
    expect(asRecep.body.data.access.clinical).toBe(false);
    expect(asRecep.body.data.consultations).toBeUndefined();
    await http().get('/api/v1/clinic/consultations').set(R).expect(403);
    await http().post('/api/v1/clinic/consultations').set(R).send({ appointmentId: appt.id }).expect(403);

    const other = await createClinic(app);
    await http().get(`/api/v1/clinic/patients/${pet.id}`).set(clinicHeaders(other)).expect(404);
    await prisma.consultation.create({ data: { petId: pet.id, clinicId: other.clinicId, doctorId: other.doctorId, status: 'SIGNED', chiefComplaint: 'Other clinic visit' } });
    await prisma.medicalRecordAccess.create({ data: { petId: pet.id, clinicId: other.clinicId, scope: 'BASIC', grantedById: owner.id } });
    const basic = await http().get(`/api/v1/clinic/patients/${pet.id}`).set(H).expect(200);
    expect(basic.body.data.consultations.some((c: { chiefComplaint: string }) => c.chiefComplaint === 'Other clinic visit')).toBe(false);
    await http().post(`/api/v1/pets/${pet.id}/clinic-access`).set(auth(owner)).send({ clinicId: clinic.clinicId, scope: 'FULL' }).expect(201);
    const full = await http().get(`/api/v1/clinic/patients/${pet.id}`).set(H).expect(200);
    expect(full.body.data.consultations.some((c: { chiefComplaint: string }) => c.chiefComplaint === 'Other clinic visit')).toBe(true);
    await http().delete(`/api/v1/pets/${pet.id}/clinic-access/${clinic.clinicId}`).set(auth(owner)).expect(200);
    const revoked = await http().get(`/api/v1/clinic/patients/${pet.id}`).set(H).expect(200);
    expect(revoked.body.data.access.fullHistory).toBe(false);
  });

  it('registers a walk-in patient and invites a new owner to claim the account', async () => {
    const email = uniqueEmail('walkin');
    const res = await http().post('/api/v1/clinic/patients').set(clinicHeaders(clinic)).send({ owner: { email, firstName: 'Walk', lastName: 'In' }, pet: { name: 'Pip', speciesCode: 'CAT' } }).expect(201);
    expect(res.body.data.ownerInvited).toBe(true);
    const mail = await lastEmailTo(email);
    expect(mail!.text).toMatch(/reset-password\?token=/);
    const list = await http().get('/api/v1/clinic/patients').query({ q: 'Pip' }).set(clinicHeaders(clinic)).expect(200);
    expect(list.body.data.some((p: { id: string }) => p.id === res.body.data.petId)).toBe(true);
    const token = decodeURIComponent(mail!.text.match(/token=([^\s&]+)/)![1]);
    await http().post('/api/v1/auth/reset-password').send({ token, password: 'ClaimedPass123' }).expect(200);
    await http().post('/api/v1/auth/login').send({ email, password: 'ClaimedPass123' }).expect(200);
  });
});
