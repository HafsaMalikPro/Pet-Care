import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsEmail, IsIn, IsNumber, IsOptional, IsPositive, IsString, Length, Max, MaxLength, ValidateNested } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { ClinicPatientsService } from './clinic-patients.service';

class OwnerDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() email: string;
  @ApiProperty() @IsString() @Length(1, 80) firstName: string;
  @ApiProperty() @IsString() @Length(1, 80) lastName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string;
}
class PatientPetDto {
  @ApiProperty() @IsString() @Length(1, 60) name: string;
  @ApiProperty() @IsString() speciesCode: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) breedText?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['MALE', 'FEMALE', 'UNKNOWN']) gender?: 'MALE' | 'FEMALE' | 'UNKNOWN';
  @ApiPropertyOptional() @IsOptional() @IsDateString() dateOfBirth?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @IsPositive() @Max(2000) weightKg?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) microchipNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) color?: string;
}
class RegisterPatientDto {
  @ApiProperty({ type: OwnerDto }) @ValidateNested() @Type(() => OwnerDto) owner: OwnerDto;
  @ApiProperty({ type: PatientPetDto }) @ValidateNested() @Type(() => PatientPetDto) pet: PatientPetDto;
}
class ClinicAllergyDto {
  @ApiProperty() @IsString() @Length(1, 120) allergen: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reaction?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']) severity?: 'MILD' | 'MODERATE' | 'SEVERE' | 'UNKNOWN';
}
class ClinicConditionDto {
  @ApiProperty() @IsString() @Length(1, 160) name: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() diagnosedAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['ACTIVE', 'MANAGED', 'RESOLVED']) status?: 'ACTIVE' | 'MANAGED' | 'RESOLVED';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Clinic patients')
@Controller('clinic/patients')
export class ClinicPatientsController {
  constructor(private readonly svc: ClinicPatientsService) {}

  @Get() @ClinicPermissions('clinic:patients.view')
  list(@Clinic() ctx: ClinicContext, @Query() q: PaginationQueryDto) { return this.svc.list(ctx, q); }
  @Post() @ClinicPermissions('clinic:appointments.manage', 'clinic:clinical.write')
  register(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() d: RegisterPatientDto, @ReqMeta() m: RequestMeta) { return this.svc.register(u, ctx, d, m); }
  @Get(':petId') @ClinicPermissions('clinic:patients.view')
  detail(@Clinic() ctx: ClinicContext, @Param('petId', UUID) id: string) { return this.svc.detail(ctx, id); }
  @Post(':petId/allergies') @ClinicPermissions('clinic:clinical.write')
  allergy(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('petId', UUID) id: string, @Body() d: ClinicAllergyDto) { return this.svc.addAllergy(u, ctx, id, d); }
  @Post(':petId/conditions') @ClinicPermissions('clinic:clinical.write')
  condition(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('petId', UUID) id: string, @Body() d: ClinicConditionDto) { return this.svc.addCondition(u, ctx, id, d); }
}
