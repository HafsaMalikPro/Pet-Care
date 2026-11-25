import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, ReqMeta, RequestMeta, SensitiveThrottle } from '../../common/decorators';
import { AccessService } from '../permissions/access.service';
import { AllergyDto, ClinicShareDto, ConditionDto, CreatePetDto, EmergencyContactDto, IdentifierDto, InsuranceDto, PhotoCompleteDto, PhotoUploadDto, UpdatePetDto } from './dto/pet.dto';
import { PetSummaryService } from './pet-summary.service';
import { PetsService } from './pets.service';
import { TimelineService, TimelineType } from './timeline.service';

const UUID = new ParseUUIDPipe();

@ApiTags('Pets')
@Controller()
export class PetsController {
  constructor(private readonly pets: PetsService, private readonly timeline: TimelineService, private readonly summary: PetSummaryService, private readonly access: AccessService) {}

  @Get('pets')
  @ApiQuery({ name: 'status', required: false, enum: ['ACTIVE', 'ARCHIVED', 'ALL'] })
  list(@CurrentUser() user: AuthUser, @Query('status') status?: 'ACTIVE' | 'ARCHIVED' | 'ALL') {
    return this.pets.list(user, status ?? 'ACTIVE');
  }

  @Post('pets')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePetDto, @ReqMeta() meta: RequestMeta) {
    return this.pets.create(user, dto, meta);
  }

  @Get('dashboard/owner')
  @ApiOperation({ summary: 'Owner dashboard aggregates (live data)' })
  dashboard(@CurrentUser() user: AuthUser) {
    return this.summary.dashboard(user);
  }

  @Get('pets/:petId')
  get(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string) {
    return this.pets.get(user, petId);
  }

  @Patch('pets/:petId')
  update(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string, @Body() dto: UpdatePetDto, @ReqMeta() meta: RequestMeta) {
    return this.pets.update(user, petId, dto, meta);
  }

  @Delete('pets/:petId')
  @ApiOperation({ summary: 'Archive a pet (medical history is retained, never cascade-deleted)' })
  archive(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string, @ReqMeta() meta: RequestMeta) {
    return this.pets.archive(user, petId, meta);
  }

  @Post('pets/:petId/restore') @HttpCode(200)
  restore(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string) {
    return this.pets.restore(user, petId);
  }

  @Get('pets/:petId/timeline')
  @ApiQuery({ name: 'types', required: false, description: 'Comma-separated timeline types' })
  async getTimeline(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string, @Query('types') types?: string, @Query('before') before?: string, @Query('limit') limit?: string) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    return this.timeline.build(petId, { viewer: 'OWNER' }, { types: types ? (types.split(',') as TimelineType[]) : undefined, before: before ? new Date(before) : undefined, limit: limit ? Math.min(300, Number(limit)) : 100 });
  }

  @SensitiveThrottle() @Post('pets/:petId/photo/upload-url')
  photoUrl(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string, @Body() dto: PhotoUploadDto) {
    return this.pets.photoUpload(user, petId, dto.mimeType, dto.sizeBytes);
  }

  @Post('pets/:petId/photo/complete') @HttpCode(200)
  photoComplete(@CurrentUser() user: AuthUser, @Param('petId', UUID) petId: string, @Body() dto: PhotoCompleteDto) {
    return this.pets.photoComplete(user, petId, dto.key);
  }

  @Post('pets/:petId/allergies') addAllergy(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: AllergyDto) { return this.pets.addAllergy(u, p, d); }
  @Patch('pets/:petId/allergies/:id') updAllergy(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string, @Body() d: AllergyDto) { return this.pets.updateAllergy(u, p, id, d); }
  @Delete('pets/:petId/allergies/:id') delAllergy(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string) { return this.pets.removeAllergy(u, p, id); }
  @Post('pets/:petId/conditions') addCondition(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: ConditionDto) { return this.pets.addCondition(u, p, d); }
  @Patch('pets/:petId/conditions/:id') updCondition(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string, @Body() d: ConditionDto) { return this.pets.updateCondition(u, p, id, d); }
  @Delete('pets/:petId/conditions/:id') delCondition(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string) { return this.pets.removeCondition(u, p, id); }
  @Post('pets/:petId/identifiers') addIdentifier(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: IdentifierDto) { return this.pets.addIdentifier(u, p, d); }
  @Delete('pets/:petId/identifiers/:id') delIdentifier(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string) { return this.pets.removeIdentifier(u, p, id); }
  @Post('pets/:petId/insurance') addInsurance(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: InsuranceDto) { return this.pets.addInsurance(u, p, d); }
  @Patch('pets/:petId/insurance/:id') updInsurance(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string, @Body() d: InsuranceDto) { return this.pets.updateInsurance(u, p, id, d); }
  @Delete('pets/:petId/insurance/:id') delInsurance(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string) { return this.pets.removeInsurance(u, p, id); }
  @Post('pets/:petId/emergency-contacts') addContact(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: EmergencyContactDto) { return this.pets.addContact(u, p, d); }
  @Delete('pets/:petId/emergency-contacts/:id') delContact(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('id', UUID) id: string) { return this.pets.removeContact(u, p, id); }

  @Get('pets/:petId/clinic-access')
  @ApiOperation({ summary: 'Clinics this pet’s records are shared with' })
  shares(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.pets.shares(u, p); }
  @Post('pets/:petId/clinic-access')
  share(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: ClinicShareDto, @ReqMeta() m: RequestMeta) { return this.pets.share(u, p, d, m); }
  @Delete('pets/:petId/clinic-access/:clinicId')
  revoke(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('clinicId', UUID) c: string, @ReqMeta() m: RequestMeta) { return this.pets.revokeShare(u, p, c, m); }
}
