import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ReviewStatus } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta, RequirePermissions, SensitiveThrottle } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { ReviewsService } from './reviews.service';

class ReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5 }) @IsInt() @Min(1) @Max(5) rating: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) title?: string;
  @ApiProperty() @IsString() @Length(10, 3000) body: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() rateDoctor?: boolean;
}
class TextDto { @ApiProperty() @IsString() @Length(3, 2000) text: string; }
class ModerateDto {
  @ApiProperty({ enum: ['PUBLISH', 'HIDE', 'REMOVE'] }) @IsIn(['PUBLISH', 'HIDE', 'REMOVE']) action: 'PUBLISH' | 'HIDE' | 'REMOVE';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class AdminQuery extends PaginationQueryDto { @ApiPropertyOptional({ enum: ReviewStatus }) @IsOptional() @IsEnum(ReviewStatus) status?: ReviewStatus; }
const UUID = new ParseUUIDPipe();

@ApiTags('Reviews')
@Controller()
class ReviewsController {
  constructor(private readonly svc: ReviewsService) {}
  @SensitiveThrottle() @Post('appointments/:appointmentId/review') create(@CurrentUser() u: AuthUser, @Param('appointmentId', UUID) id: string, @Body() d: ReviewDto, @ReqMeta() m: RequestMeta) { return this.svc.create(u, id, d, m); }
  @SensitiveThrottle() @Post('reviews/:id/report') report(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: TextDto) { return this.svc.report(u, id, d.text); }
  @Get('clinic/reviews') @ClinicPermissions('clinic:reviews.respond') clinicList(@Clinic() c: ClinicContext, @Query() q: PaginationQueryDto) { return this.svc.clinicList(c, q); }
  @Post('clinic/reviews/:id/respond') @HttpCode(200) @ClinicPermissions('clinic:reviews.respond') respond(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: TextDto, @ReqMeta() m: RequestMeta) { return this.svc.respond(u, c, id, d.text, m); }
  @Post('clinic/reviews/:id/flag') @HttpCode(200) @ClinicPermissions('clinic:reviews.respond') flag(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: TextDto) { return this.svc.clinicFlag(u, c, id, d.text); }
  @Get('admin/reviews') @RequirePermissions('platform:reviews.moderate') adminList(@Query() q: AdminQuery) { return this.svc.adminList(q); }
  @Post('admin/reviews/:id/moderate') @HttpCode(200) @RequirePermissions('platform:reviews.moderate') moderate(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: ModerateDto, @ReqMeta() m: RequestMeta) { return this.svc.moderate(u, id, d, m); }
}

@Module({ controllers: [ReviewsController], providers: [ReviewsService] })
export class ReviewsModule {}
