import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import type { AuthUser } from '../../common/authz/auth-user';
import { AppError, Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { ExportsService } from '../exports/exports.service';
import { AccessService } from '../permissions/access.service';
import { AssistantLlm, LlmTurn } from './assistant-llm';
import { detectRedFlags, SYSTEM_PROMPT, urgentNotice } from './assistant-safety';

export const AI_DISCLAIMER = 'AI-generated explanation. Not a diagnosis and not part of your pet’s verified medical record.';
const MAX_HISTORY = 20;
const HOURLY_LIMIT = 30;

export interface ChatInput { message: string; petId?: string; conversationId?: string; store?: boolean; retentionDays?: number; history?: LlmTurn[] }

/**
 * Optional AI care assistant (Part 18). Safety pipeline:
 * deterministic red-flag escalation → model with binding rules and the pet's records as data → output labelled
 * as AI-generated. Conversations are stored only when the user opts in, and purged after the chosen retention.
 * Nothing the assistant says is ever written to medical records (FR-AI-S09).
 */
@Injectable()
export class AssistantService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly exports: ExportsService, private readonly llm: AssistantLlm, @Inject(REDIS) private readonly redis: Redis) {}

  /** Available when a provider is configured and the `ai_assistant` feature flag is on (admins can switch it off). */
  private async available() {
    if (!this.llm.enabled) return false;
    const flag = await this.prisma.featureFlag.findUnique({ where: { key: 'ai_assistant' }, select: { enabled: true } });
    // Fail closed (SEC-17): sending pet records to an external AI provider needs an explicit, admin-controlled "on".
    return flag?.enabled ?? false;
  }

  async status() {
    return { enabled: await this.available(), disclaimer: AI_DISCLAIMER, retentionOptions: [7, 30, 90] };
  }

  private async rateLimit(userId: string) {
    const key = `ai:rate:${userId}:${new Date().toISOString().slice(0, 13)}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 3700);
    if (n > HOURLY_LIMIT) throw new AppError('RATE_LIMITED', 'You’ve reached the hourly assistant limit. Please try again later.', 429);
  }

  /** The pet's records, compact and labelled by verification, as untrusted data for the model. */
  private async petContext(petId: string) {
    const p = await this.exports.passport(petId);
    const v = (s: string | null | undefined) => (s === 'VERIFIED' || s === 'CLINIC' ? 'clinic-verified' : 'owner-entered');
    const d = (x: Date | string | null | undefined) => (x ? new Date(x).toISOString().slice(0, 10) : 'unknown');
    const lines = [
      `Pet: ${p.pet.name}, ${p.pet.species}${p.pet.breed ? ` (${p.pet.breed})` : ''}, sex ${p.pet.gender.toLowerCase()}, born ${d(p.pet.dateOfBirth)}${p.pet.weightKg ? `, ${p.pet.weightKg} kg` : ''}, neutering ${p.pet.neuterStatus.toLowerCase()}.`,
      `Allergies: ${p.allergies.map((a) => `${a.allergen} (${a.severity.toLowerCase()}, ${v(a.source)})`).join('; ') || 'none recorded'}.`,
      `Conditions: ${p.conditions.map((c) => `${c.name} (${c.status.toLowerCase()}, ${v(c.source)})`).join('; ') || 'none recorded'}.`,
      `Vaccinations: ${p.vaccinations.slice(0, 15).map((x) => `${x.vaccine} given ${d(x.administeredAt)}${x.nextDueAt ? `, next due ${d(x.nextDueAt)}` : ''} (${v(x.verification)})`).join('; ') || 'none recorded'}.`,
      `Prescriptions: ${p.prescriptions.slice(0, 10).map((r) => `${r.items.map((i) => i.medication).join(', ')} — ${r.status.toLowerCase()}, issued ${d(r.issuedAt)} (${r.source === 'CLINIC' ? 'clinic-verified' : 'owner-entered'})`).join('; ') || 'none recorded'}.`,
      `Recent consultations: ${p.consultations.slice(0, 8).map((c) => `${d(c.date)} at ${c.clinic}: ${c.chiefComplaint ?? ''}${c.diagnoses.length ? `; diagnoses ${c.diagnoses.map((x) => (x.differential ? `possible ${x.name}` : x.name)).join(', ')}` : ''}${c.plan ? `; plan ${c.plan.slice(0, 300)}` : ''} (clinic-verified)`).join(' | ') || 'none recorded'}.`,
      `Lab results: ${p.labResults.slice(0, 5).map((r) => `${d(r.date)}: ${r.values.map((x) => `${x.analyte} ${x.value}${x.unit ? ` ${x.unit}` : ''}${x.flag !== 'NORMAL' ? ` [${x.flag.toLowerCase()}]` : ''}`).join(', ')}${r.vetComments ? `; vet comment: ${r.vetComments}` : ''} (${r.source === 'CLINIC' ? 'clinic-verified' : 'owner-entered'})`).join(' | ') || 'none recorded'}.`,
      `Weight history (kg): ${p.weights.slice(0, 6).map((w) => `${d(w.date)} ${w.weightKg}`).join(', ') || 'none recorded'}.`,
    ];
    return `<pet_records>\n${lines.join('\n')}\n</pet_records>`;
  }

  /**
   * Retrieval over the published pet-care library (articles there must cite a vetted veterinary source),
   * so answers can be grounded in reviewed content instead of the model's general knowledge alone.
   */
  async references(text: string) {
    const STOP = new Set(['what', 'when', 'where', 'which', 'with', 'about', 'should', 'could', 'would', 'there', 'their', 'have', 'does', 'this', 'that', 'from', 'into', 'your', 'mine', 'they', 'them', 'pet', 'pets', 'please', 'help', 'tell', 'explain', 'much', 'many', 'often', 'need', 'like']);
    const words = [...new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])].filter((w) => !STOP.has(w)).slice(0, 8);
    if (!words.length) return [];
    // Ranked in the database over the whole published library, so the best articles win however many share a
    // common word. Each word counts 3 in the title, 2 in the excerpt, 1 in the body, weighted by its rarity in the
    // library (idf): a breed or condition name outweighs words like "groom" that most articles contain. The
    // minimum-relevance rule is unchanged (an unweighted score of at least 2). Words are [a-z]{4,} only, so they
    // carry no LIKE wildcards.
    const like = (w: string) => `%${w}%`;
    const published = Prisma.sql`type = 'LIBRARY' AND status = 'PUBLISHED' AND source IS NOT NULL`;
    const [stats] = await this.prisma.$queryRaw<{ n: number; df: number[] }[]>`
      SELECT count(*)::int AS n,
             ARRAY[${Prisma.join(words.map((w) => Prisma.sql`(count(*) FILTER (WHERE title ILIKE ${like(w)} OR excerpt ILIKE ${like(w)} OR body ILIKE ${like(w)}))::int`))}] AS df
      FROM content_articles WHERE ${published}`;
    if (!stats?.n) return [];
    const terms = words.map((w) => Prisma.sql`(3 * (title ILIKE ${like(w)})::int + 2 * (excerpt ILIKE ${like(w)})::int + (body ILIKE ${like(w)})::int)`);
    const idf = words.map((_, k) => (stats.df[k] ? Math.log(1 + stats.n / stats.df[k]) : 0));
    const rows = await this.prisma.$queryRaw<{ slug: string; title: string; excerpt: string; body: string; source: string | null; raw: number }[]>`
      SELECT slug, title, excerpt, body, source, (${Prisma.join(terms, ' + ')})::int AS raw,
             (${Prisma.join(terms.map((t, k) => Prisma.sql`${idf[k]}::float8 * ${t}`), ' + ')}) AS relevance
      FROM content_articles
      WHERE ${published}
      ORDER BY relevance DESC, "publishedAt" DESC NULLS LAST, slug
      LIMIT 3`;
    return rows.filter((r) => r.raw >= 2).map(({ slug, title, excerpt, body, source }) => ({ slug, title, excerpt, body, source }));
  }

  async chat(user: AuthUser, dto: ChatInput) {
    const message = dto.message.trim();
    if (!message) throw Errors.invalid('EMPTY_MESSAGE', 'Message cannot be empty');
    let conv = dto.conversationId ? await this.prisma.aiConversation.findFirst({ where: { id: dto.conversationId, userId: user.id }, include: { messages: { orderBy: { createdAt: 'asc' } } } }) : null;
    if (dto.conversationId && !conv) throw Errors.notFound('Conversation');
    const petId = conv?.petId ?? dto.petId;
    if (petId) await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');

    const flags = detectRedFlags(message);
    const urgent = flags.length ? urgentNotice(flags) : null;
    const history: LlmTurn[] = (conv ? conv.messages.map((m) => ({ role: m.role as LlmTurn['role'], content: m.content })) : (dto.history ?? [])).slice(-MAX_HISTORY);
    if (history.length && history[0].role !== 'user') history.shift();

    let reply: string;
    let refs: Awaited<ReturnType<AssistantService['references']>> = [];
    let escalation = Boolean(urgent);
    const enabled = await this.available();
    if (!enabled) {
      if (!urgent) throw new AppError('ASSISTANT_UNAVAILABLE', 'The care assistant is not configured on this PetCare deployment', 503);
      reply = urgent!;
    } else {
      await this.rateLimit(user.id);
      refs = await this.references(message);
      const refBlock = refs.length ? `\n\n<reference_articles>\nThese are reviewed PetCare library articles. Prefer them over general knowledge when relevant, and mention the article title when you use one.\n${refs.map((r) => `<article title="${r.title.replace(/"/g, "'")}" source="${(r.source ?? '').replace(/"/g, "'")}">\n${r.excerpt}\n${r.body.slice(0, 2500)}\n</article>`).join('\n')}\n</reference_articles>` : '';
      const system = `${SYSTEM_PROMPT}${petId ? `\n\n${await this.petContext(petId)}` : ''}${refBlock}`;
      const res = await this.llm.complete(system, [...history, { role: 'user', content: message }]);
      if (res.refused || !res.text) {
        reply = 'I can’t help with that request. For questions about your pet’s health, please contact your veterinarian.';
      } else {
        reply = res.text;
        if (/^\s*\[URGENT\]/i.test(reply)) { escalation = true; reply = reply.replace(/^\s*\[URGENT\]\s*/i, ''); }
        reply = reply.replace(/\[URGENT\]/gi, '').trim();
      }
    }
    if (escalation && !urgent) reply = `${urgentNotice(['symptoms that may be urgent'])}\n\n${reply}`;
    else if (urgent && enabled) reply = `${urgent}\n\n${reply}`;

    if (dto.store || conv) {
      const retainUntil = new Date(Date.now() + (dto.retentionDays ?? 30) * 86_400_000);
      if (!conv) {
        const created = await this.prisma.aiConversation.create({ data: { userId: user.id, petId, title: message.slice(0, 80), retainUntil } });
        conv = { ...created, messages: [] };
      }
      await this.prisma.$transaction([
        this.prisma.aiMessage.create({ data: { conversationId: conv.id, role: 'user', content: message } }),
        this.prisma.aiMessage.create({ data: { conversationId: conv.id, role: 'assistant', content: reply, escalation } }),
        this.prisma.aiConversation.update({ where: { id: conv.id }, data: dto.retentionDays ? { retainUntil } : { updatedAt: new Date() } }),
      ]);
    }
    return { reply, escalation, disclaimer: AI_DISCLAIMER, conversationId: conv?.id ?? null, stored: Boolean(conv), sources: refs.map((r) => ({ title: r.title, path: `/library/${r.slug}`, source: r.source })) };
  }

  list(user: AuthUser) {
    return this.prisma.aiConversation.findMany({ where: { userId: user.id, OR: [{ retainUntil: null }, { retainUntil: { gt: new Date() } }] }, orderBy: { updatedAt: 'desc' }, take: 50, select: { id: true, title: true, petId: true, retainUntil: true, updatedAt: true } });
  }

  async get(user: AuthUser, id: string) {
    const c = await this.prisma.aiConversation.findFirst({ where: { id, userId: user.id }, include: { messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, escalation: true, createdAt: true } } } });
    if (!c) throw Errors.notFound('Conversation');
    return { ...c, disclaimer: AI_DISCLAIMER };
  }

  async remove(user: AuthUser, id: string) {
    const r = await this.prisma.aiConversation.deleteMany({ where: { id, userId: user.id } });
    if (!r.count) throw Errors.notFound('Conversation');
    return { deleted: true };
  }

  async removeAll(user: AuthUser) {
    const r = await this.prisma.aiConversation.deleteMany({ where: { userId: user.id } });
    return { deleted: r.count };
  }

  /** Retention enforcement (scheduler). Messages cascade. */
  async purgeExpired() {
    const r = await this.prisma.aiConversation.deleteMany({ where: { retainUntil: { lt: new Date() } } });
    return { purged: r.count };
  }
}
