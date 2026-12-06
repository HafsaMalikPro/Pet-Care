import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PublicCacheService } from '../../infrastructure/redis/public-cache.service';

/**
 * Public catalogs are cached (PERF-08) in the `catalog` namespace, invalidated by every admin catalog or setting
 * change. Only unparameterized lists (or a validated species code) are cached: free-text searches go to the database,
 * so callers cannot fill Redis with arbitrary keys.
 */
export const CATALOG_NS = 'catalog';
const CATALOG_TTL = 600;
const CODE = /^[A-Z][A-Z_]{0,30}$/;

@ApiTags('Catalogs')
@Controller()
export class SpeciesController {
  constructor(private readonly prisma: PrismaService, private readonly cache: PublicCacheService) {}

  @Public() @Get('species')
  species() {
    return this.cache.wrapNs(CATALOG_NS, 'species', CATALOG_TTL, () => this.prisma.species.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, name: true } }));
  }

  @Public() @Get('species/:code/breeds')
  async breeds(@Param('code') code: string, @Query('q') q?: string) {
    if (!CODE.test(code)) throw Errors.notFound('Species');
    const s = await this.prisma.species.findUnique({ where: { code } });
    if (!s) throw Errors.notFound('Species');
    const load = () => this.prisma.breed.findMany({ where: { speciesId: s.id, isActive: true, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
    return q ? load() : this.cache.wrapNs(CATALOG_NS, `breeds:${code}`, CATALOG_TTL, load);
  }

  @Public() @Get('vaccines')
  vaccines(@Query('species') species?: string) {
    const load = () => this.prisma.vaccineCatalog.findMany({ where: { isActive: true, ...(species ? { speciesCodes: { has: species } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, name: true, speciesCodes: true, targetDiseases: true, source: true, sourceUpdatedAt: true } });
    if (species && !CODE.test(species)) return [];
    return this.cache.wrapNs(CATALOG_NS, `vaccines:${species ?? '*'}`, CATALOG_TTL, load);
  }

  @Public() @Get('medications/catalog')
  medications(@Query('q') q?: string) {
    return this.prisma.medicationCatalog.findMany({ where: { isActive: true, ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { activeIngredient: { contains: q, mode: 'insensitive' } }] } : {}) }, orderBy: { name: 'asc' }, take: 25, select: { id: true, name: true, activeIngredient: true, form: true, strengths: true, source: true } });
  }

  @Public() @Get('foods')
  foods(@Query('q') q?: string) {
    return this.prisma.foodCatalog.findMany({ where: { isActive: true, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) }, orderBy: { name: 'asc' }, take: 25 });
  }

  @Public() @Get('reference/settings')
  settings() {
    return this.cache.wrapNs(CATALOG_NS, 'reference-settings', CATALOG_TTL, async () => {
      const rows = await this.prisma.systemSetting.findMany({ where: { key: { in: ['service_categories', 'measurement_units', 'medical_record_categories'] } } });
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    });
  }
}
