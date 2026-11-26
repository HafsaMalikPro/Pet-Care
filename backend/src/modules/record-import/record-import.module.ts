import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsObject, IsUUID } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { LaboratoryModule } from '../laboratory/laboratory.module';
import { LifestyleModule } from '../lifestyle/lifestyle.module';
import { MedicalRecordsModule } from '../medical-records/medical-records.module';
import { PetsModule } from '../pets/pets.module';
import { VaccinationsModule } from '../vaccinations/vaccinations.module';
import { AnthropicRecordExtractor, RecordExtractor } from './record-extractor';
import { RecordImportService } from './record-import.service';

const UUID = new ParseUUIDPipe({ version: '4' });
class StartImportDto { @ApiProperty() @IsUUID() documentId: string }
class EditSuggestionDto { @ApiProperty({ description: 'Same fields as manual entry for this kind' }) @IsObject() data: Record<string, unknown> }

/**
 * AI-assisted import of historical documents. Extraction produces pending suggestions only; each becomes an
 * owner-entered, unverified record when, and only when, the owner confirms it.
 */
@ApiTags('Record import')
@Controller()
export class RecordImportController {
  constructor(private readonly svc: RecordImportService) {}
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } }) @Post('pets/:petId/imports') start(@CurrentUser() u: AuthUser, @Param('petId', UUID) petId: string, @Body() d: StartImportDto, @ReqMeta() m: RequestMeta) { return this.svc.start(u, petId, d.documentId, m); }
  @Get('pets/:petId/imports') list(@CurrentUser() u: AuthUser, @Param('petId', UUID) petId: string) { return this.svc.list(u, petId); }
  @Get('imports/:importId') get(@CurrentUser() u: AuthUser, @Param('importId', UUID) id: string) { return this.svc.get(u, id); }
  @Patch('import-suggestions/:suggestionId') edit(@CurrentUser() u: AuthUser, @Param('suggestionId', UUID) id: string, @Body() d: EditSuggestionDto) { return this.svc.edit(u, id, d.data); }
  @Post('import-suggestions/:suggestionId/confirm') @HttpCode(200) confirm(@CurrentUser() u: AuthUser, @Param('suggestionId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.confirm(u, id, m); }
  @Post('import-suggestions/:suggestionId/reject') @HttpCode(200) reject(@CurrentUser() u: AuthUser, @Param('suggestionId', UUID) id: string) { return this.svc.reject(u, id); }
}

@Module({
  imports: [VaccinationsModule, MedicalRecordsModule, PetsModule, LifestyleModule, LaboratoryModule],
  controllers: [RecordImportController],
  providers: [RecordImportService, { provide: RecordExtractor, useClass: AnthropicRecordExtractor }],
  exports: [RecordImportService],
})
export class RecordImportModule {}
