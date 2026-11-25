import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { AssistantLlm, LlmResult, LlmTurn } from '../../src/modules/assistant/assistant-llm';
import { detectRedFlags } from '../../src/modules/assistant/assistant-safety';
import { auth, createPet, createTestApp, registerUser, TestUser } from '../utils';

class FakeLlm extends AssistantLlm {
  enabled = true;
  calls: { system: string; messages: LlmTurn[] }[] = [];
  next: LlmResult = { text: 'Rabies vaccines protect against a fatal viral disease. Please consult your veterinarian.', refused: false };
  async complete(system: string, messages: LlmTurn[]) { this.calls.push({ system, messages }); return this.next; }
}

describe('AI care assistant', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  const llm = new FakeLlm();
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp((b) => b.overrideProvider(AssistantLlm).useValue(llm)));
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Nova')).id;
    await request(app.getHttpServer()).post(`/api/v1/pets/${petId}/vaccinations`).set(auth(owner)).send({ vaccineName: 'Rabies', administeredAt: '2026-02-01', nextDueAt: '2027-02-01' }).expect(201);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  it('detects emergency red flags deterministically', () => {
    expect(detectRedFlags('My dog ate chocolate an hour ago')).toContain('possible poisoning');
    expect(detectRedFlags('she is having a seizure')).toContain('seizures');
    expect(detectRedFlags('what does DHPP mean?')).toEqual([]);
  });

  it('answers with pet records as labelled data and does not store by default', async () => {
    const r = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ petId, message: 'Explain her vaccination history' }).expect(200)).body.data;
    expect(r).toMatchObject({ escalation: false, stored: false, conversationId: null });
    expect(r.disclaimer).toMatch(/Not a diagnosis/);
    const sys = llm.calls.at(-1)!.system;
    expect(sys).toMatch(/Never state, estimate or adjust a medication dose/);
    expect(sys).toMatch(/<pet_records>[\s\S]*Rabies given 2026-02-01[\s\S]*owner-entered/);
    expect(await prisma.aiConversation.count({ where: { userId: owner.id } })).toBe(0);
    // nothing is ever written to the medical record
    expect(await prisma.medicalRecord.count({ where: { petId, title: { contains: 'AI' } } })).toBe(0);
  });

  it('escalates urgent symptoms even before the model answers, and honours model [URGENT] flags', async () => {
    const r = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ petId, message: 'He swallowed ibuprofen pills, is that ok?' }).expect(200)).body.data;
    expect(r.escalation).toBe(true);
    expect(r.reply).toMatch(/^This may be an emergency \(possible poisoning\)/);
    llm.next = { text: '[URGENT] Repeated retching can be serious.', refused: false };
    const r2 = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ message: 'my dog keeps retching' }).expect(200)).body.data;
    expect(r2.escalation).toBe(true);
    expect(r2.reply).not.toMatch(/\[URGENT\]/);
    llm.next = { text: '', refused: true };
    const r3 = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ message: 'something off-topic' }).expect(200)).body.data;
    expect(r3.reply).toMatch(/can’t help/);
  });

  it('stores conversations only with consent, with retention, and lets users delete them', async () => {
    llm.next = { text: 'Here are questions for your vet.', refused: false };
    const first = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ petId, message: 'Help me prepare questions', store: true, retentionDays: 7 }).expect(200)).body.data;
    expect(first.stored).toBe(true);
    await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ conversationId: first.conversationId, message: 'And about diet?' }).expect(200);
    expect(llm.calls.at(-1)!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const conv = (await http().get(`/api/v1/assistant/conversations/${first.conversationId}`).set(auth(owner)).expect(200)).body.data;
    expect(conv.messages).toHaveLength(4);
    const stranger = await registerUser(app);
    await http().get(`/api/v1/assistant/conversations/${first.conversationId}`).set(auth(stranger)).expect(404);
    await http().post('/api/v1/assistant/chat').set(auth(stranger)).send({ petId, message: 'tell me about this pet' }).expect(404);
    // retention purge
    await prisma.aiConversation.update({ where: { id: first.conversationId }, data: { retainUntil: new Date(Date.now() - 1000) } });
    expect((await http().get('/api/v1/assistant/conversations').set(auth(owner)).expect(200)).body.data).toHaveLength(0);
    const second = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ message: 'Save this one', store: true }).expect(200)).body.data;
    await http().delete(`/api/v1/assistant/conversations/${second.conversationId}`).set(auth(owner)).expect(200);
    expect(await prisma.aiMessage.count({ where: { conversationId: second.conversationId } })).toBe(0);
  });

  it('reports unavailability without a configured provider but still escalates emergencies', async () => {
    llm.enabled = false;
    expect((await http().get('/api/v1/assistant/status').set(auth(owner)).expect(200)).body.data.enabled).toBe(false);
    await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ message: 'What is a titer test?' }).expect(503);
    const r = (await http().post('/api/v1/assistant/chat').set(auth(owner)).send({ message: 'my cat collapsed' }).expect(200)).body.data;
    expect(r.escalation).toBe(true);
    llm.enabled = true;
  });
});
