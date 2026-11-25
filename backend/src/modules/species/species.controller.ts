import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';

@ApiTags('Catalogs')
@Controller()
export class SpeciesController {
  constructor(private readonly prisma: PrismaService) {}

  @Public() @Get('species')
  species() {
    return this.prisma.species.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, name: true } });
  }

  @Public() @Get('species/:code/breeds')
  async breeds(@Param('code') code: string, @Query('q') q?: string) {
    const s = await this.prisma.species.findUnique({ where: { code } });
    if (!s) throw Errors.notFound('Species');
    return this.prisma.breed.findMany({ where: { speciesId: s.id, isActive: true, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
  }

  @Public() @Get('vaccines')
  vaccines(@Query('species') species?: string) {
    return this.prisma.vaccineCatalog.findMany({ where: { isActive: true, ...(species ? { speciesCodes: { has: species } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, name: true, speciesCodes: true, targetDiseases: true, source: true, sourceUpdatedAt: true } });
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
  async settings() {
    const rows = await this.prisma.systemSetting.findMany({ where: { key: { in: ['service_categories', 'measurement_units', 'medical_record_categories'] } } });
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
}
