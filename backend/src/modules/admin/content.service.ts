import { Injectable } from '@nestjs/common';
import { ContentStatus, ContentType, Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { paginate, skipTake } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { PublicCacheService } from '../../infrastructure/redis/public-cache.service';

export const CONTENT_NS = 'content';

export interface ArticleInput { type: ContentType; slug: string; title: string; excerpt: string; body: string; category?: string | null; source?: string | null }

/** Blog, help centre and pet-care library. Library (clinical) articles must cite a source before publishing (Part 31). */
@Injectable()
export class ContentService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly publicCache: PublicCacheService) {}

  async publicList(q: { type: ContentType; category?: string; q?: string; page: number; pageSize: number }) {
    const where: Prisma.ContentArticleWhereInput = { type: q.type, status: 'PUBLISHED', category: q.category, ...(q.q ? { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { excerpt: { contains: q.q, mode: 'insensitive' } }] } : {}) };
    const [rows, total, categories] = await Promise.all([
      this.prisma.contentArticle.findMany({ where, orderBy: { publishedAt: 'desc' }, ...skipTake(q), select: { id: true, type: true, slug: true, title: true, excerpt: true, category: true, publishedAt: true, source: true } }),
      this.prisma.contentArticle.count({ where }),
      this.prisma.contentArticle.findMany({ where: { type: q.type, status: 'PUBLISHED', category: { not: null } }, distinct: ['category'], select: { category: true } }),
    ]);
    return paginate(rows, total, q, { categories: categories.map((c) => c.category!).sort() });
  }

  /** Published articles are cached (PERF-08, `content` namespace, invalidated on every save or status change). Misses are not cached. */
  async publicGet(slug: string) {
    if (!/^[a-z0-9][a-z0-9-]{0,150}$/.test(slug)) throw Errors.notFound('Article');
    const exists = await this.prisma.contentArticle.findFirst({ where: { slug, status: 'PUBLISHED' }, select: { id: true } });
    if (!exists) throw Errors.notFound('Article');
    return this.publicCache.wrapNs(CONTENT_NS, `article:${slug}`, 300, async () => {
      const a = await this.prisma.contentArticle.findUniqueOrThrow({ where: { slug } });
      const { authorId: _a, ...rest } = a;
      return rest;
    });
  }

  async adminList(q: { type?: ContentType; status?: ContentStatus; q?: string; page: number; pageSize: number }) {
    const where: Prisma.ContentArticleWhereInput = { type: q.type, status: q.status, ...(q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {}) };
    const [rows, total] = await Promise.all([this.prisma.contentArticle.findMany({ where, orderBy: { updatedAt: 'desc' }, ...skipTake(q) }), this.prisma.contentArticle.count({ where })]);
    return paginate(rows, total, q);
  }

  async adminGet(id: string) {
    const a = await this.prisma.contentArticle.findUnique({ where: { id } });
    if (!a) throw Errors.notFound('Article');
    return a;
  }

  async save(actor: AuthUser, id: string | null, d: ArticleInput, meta: RequestMeta) {
    const data = { ...d, slug: d.slug.toLowerCase(), source: d.source || null, sourceUpdatedAt: d.source ? new Date() : null, category: d.category || null };
    try {
      const row = id ? await this.prisma.contentArticle.update({ where: { id }, data }) : await this.prisma.contentArticle.create({ data: { ...data, authorId: actor.id } });
      if (row.status === 'PUBLISHED') this.assertPublishable(row);
      await this.audit.log({ actorId: actor.id, action: id ? 'content.update' : 'content.create', entityType: 'content_article', entityId: row.id, metadata: { slug: row.slug, type: row.type }, meta });
      await this.publicCache.invalidate(CONTENT_NS);
      return row;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw Errors.conflict('SLUG_TAKEN', 'Another article already uses this URL slug');
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw Errors.notFound('Article');
      throw e;
    }
  }

  private assertPublishable(a: { type: ContentType; source: string | null }) {
    if (a.type === 'LIBRARY' && !a.source) throw Errors.invalid('SOURCE_REQUIRED', 'Pet-care library articles must cite a vetted veterinary source before publishing');
  }

  async setStatus(actor: AuthUser, id: string, status: ContentStatus, meta: RequestMeta) {
    const a = await this.adminGet(id);
    if (status === 'PUBLISHED') this.assertPublishable(a);
    const row = await this.prisma.contentArticle.update({ where: { id }, data: { status, publishedAt: status === 'PUBLISHED' ? a.publishedAt ?? new Date() : a.publishedAt } });
    await this.audit.log({ actorId: actor.id, action: `content.${status.toLowerCase()}`, entityType: 'content_article', entityId: id, before: { status: a.status }, after: { status }, meta });
    await this.publicCache.invalidate(CONTENT_NS);
    return row;
  }
}
