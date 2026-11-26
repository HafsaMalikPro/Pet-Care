import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { randomToken, sha256 } from '../../common/utils/crypto';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AccessService } from '../permissions/access.service';
import { ExportsService } from './exports.service';

export const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const DAY = 86_400_000;
/** One answer for unknown, expired, revoked and orphaned links, so a token reveals nothing about its state. */
const notFound = () => Errors.notFound('Shared record');

export type ShareLinkStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED';
const status = (l: { revokedAt: Date | null; expiresAt: Date }): ShareLinkStatus => (l.revokedAt ? 'REVOKED' : l.expiresAt <= new Date() ? 'EXPIRED' : 'ACTIVE');

/**
 * Medical summaries for veterinarians outside PetCare (owner-controlled, read-only, expiring, revocable, logged).
 * The shared view is a curated subset of the medical passport: no owner email, insurance or emergency contacts
 * unless the owner chose to include contact details, and no document downloads.
 */
@Injectable()
export class ShareLinksService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly exports: ExportsService, private readonly audit: AuditService) {}

  async create(u: AuthUser, petId: string, d: { label?: string; expiresInDays?: number; includeOwnerContact?: boolean; scope?: 'SUMMARY' | 'VACCINATIONS' }, meta: RequestMeta) {
    await this.access.assertPet(u, petId, 'OWNER');
    const active = await this.prisma.petShareLink.count({ where: { petId, revokedAt: null, expiresAt: { gt: new Date() } } });
    if (active >= 20) throw Errors.conflict('TOO_MANY_SHARE_LINKS', 'This pet already has 20 active share links. Revoke some before creating more.');
    const token = randomToken(32);
    const link = await this.prisma.petShareLink.create({
      data: { petId, createdById: u.id, tokenHash: sha256(token), label: d.label?.trim() || null, includeOwnerContact: Boolean(d.includeOwnerContact), scope: d.scope ?? 'SUMMARY', expiresAt: new Date(Date.now() + (d.expiresInDays ?? 7) * DAY) },
    });
    await this.audit.log({ actorId: u.id, action: 'pet.share_link_create', entityType: 'pet', entityId: petId, metadata: { linkId: link.id, label: link.label, scope: link.scope, expiresAt: link.expiresAt, includeOwnerContact: link.includeOwnerContact }, meta });
    // The token is returned once and never stored; only its hash is kept.
    return { id: link.id, token, path: `/shared/${token}`, label: link.label, scope: link.scope, expiresAt: link.expiresAt, includeOwnerContact: link.includeOwnerContact };
  }

  async list(u: AuthUser, petId: string) {
    await this.access.assertPet(u, petId, 'OWNER');
    const links = await this.prisma.petShareLink.findMany({ where: { petId }, orderBy: { createdAt: 'desc' }, take: 50, include: { accesses: { orderBy: { accessedAt: 'desc' }, take: 10, select: { accessedAt: true, userAgent: true } } } });
    return links.map(({ tokenHash: _t, ...l }) => ({ ...l, status: status(l) }));
  }

  async revoke(u: AuthUser, id: string, meta: RequestMeta) {
    const link = await this.prisma.petShareLink.findUnique({ where: { id } });
    if (!link) throw Errors.notFound('Share link');
    await this.access.assertPet(u, link.petId, 'OWNER');
    if (!link.revokedAt) await this.prisma.petShareLink.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.audit.log({ actorId: u.id, action: 'pet.share_link_revoke', entityType: 'pet', entityId: link.petId, metadata: { linkId: id }, meta });
    return { revoked: true };
  }

  /** Public: the summary behind a token. The link must be live and its creator must still own the pet. */
  async view(token: string, userAgent?: string) {
    if (!SHARE_TOKEN.test(token)) throw notFound();
    const link = await this.prisma.petShareLink.findUnique({ where: { tokenHash: sha256(token) } });
    if (!link || status(link) !== 'ACTIVE') throw notFound();
    const owner = await this.access.petAccess({ id: link.createdById }, link.petId);
    if (!owner?.isOwner) throw notFound();
    const p = await this.exports.passport(link.petId);
    await this.prisma.$transaction([
      this.prisma.petShareLink.update({ where: { id: link.id }, data: { accessCount: { increment: 1 }, lastAccessedAt: new Date() } }),
      this.prisma.petShareAccess.create({ data: { linkId: link.id, userAgent: userAgent?.slice(0, 200) } }),
    ]);
    const head = { generatedAt: p.generatedAt, isDemo: p.isDemo, sharedBy: link.includeOwnerContact ? p.owner : { name: p.owner.name }, label: link.label, expiresAt: link.expiresAt, scope: link.scope, pet: p.pet, identifiers: p.identifiers };
    // Vaccination proof (boarding, groomers, daycare): nothing beyond identity and vaccinations.
    if (link.scope === 'VACCINATIONS') return { schema: 'petcare.vaccination-proof/v1', ...head, vaccinations: p.vaccinations, emergencyContacts: link.includeOwnerContact ? p.emergencyContacts : [] };
    return {
      schema: 'petcare.vet-summary/v1',
      scope: link.scope,
      generatedAt: p.generatedAt,
      isDemo: p.isDemo,
      sharedBy: link.includeOwnerContact ? p.owner : { name: p.owner.name },
      label: link.label,
      expiresAt: link.expiresAt,
      pet: p.pet,
      identifiers: p.identifiers,
      allergies: p.allergies,
      conditions: p.conditions,
      vaccinations: p.vaccinations,
      prescriptions: p.prescriptions,
      consultations: p.consultations,
      diagnoses: p.diagnoses,
      treatments: p.treatments,
      labResults: p.labResults,
      weights: p.weights.slice(0, 20),
      records: p.records,
      documents: p.documents.map((d) => ({ title: d.title, category: d.category, uploadedAt: d.uploadedAt, source: d.source })),
      emergencyContacts: link.includeOwnerContact ? p.emergencyContacts : [],
    };
  }
}
