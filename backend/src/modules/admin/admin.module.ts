import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ContentStatus, ContentType, RoleCode, TicketPriority, TicketStatus, UserStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsDefined, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, Public, ReqMeta, RequestMeta, RequirePermissions, RequireStepUp } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { AdminService, CATALOG_KINDS, CatalogKind } from './admin.service';
import { ContentService } from './content.service';
import { SUPPORT_CATEGORIES, SupportService } from './support.service';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

const UUID = new ParseUUIDPipe();
const bool = ({ value }: { value: unknown }) => value === true || value === 'true';

class UsersQuery extends PaginationQueryDto { @ApiPropertyOptional({ enum: UserStatus }) @IsOptional() @IsEnum(UserStatus) status?: UserStatus; @ApiPropertyOptional({ enum: RoleCode }) @IsOptional() @IsEnum(RoleCode) role?: RoleCode; }
class UserStatusDto { @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED'] }) @IsIn(['ACTIVE', 'SUSPENDED']) status: 'ACTIVE' | 'SUSPENDED'; @ApiProperty() @IsString() @Length(3, 500) reason: string; }
class RoleDto { @ApiProperty({ enum: ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'CLINICAL_REVIEWER'] }) @IsIn(['SUPER_ADMIN', 'PLATFORM_ADMIN', 'CLINICAL_REVIEWER']) role: RoleCode; @ApiProperty() @IsBoolean() grant: boolean; }
class RangeQuery { @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string; @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string; }
class CatalogQuery extends PaginationQueryDto { @ApiPropertyOptional() @IsOptional() @IsString() speciesCode?: string; }
class CatalogDto {
  @ApiProperty() @IsString() @Length(1, 160) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[A-Z_]{2,30}$/i) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() speciesCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) source?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) speciesCodes?: string[];
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) targetDiseases?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() activeIngredient?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() form?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) strengths?: string[];
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) species?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() brand?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() type?: string;
}
class PlanDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 80) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) features?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
class AssignTierDto {
  @ApiProperty() @IsString() @Length(2, 40) planCode: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() clinicId?: string;
  @ApiPropertyOptional({ description: 'Duration in months; omit for an open-ended assignment' }) @IsOptional() @IsInt() @Min(1) @Max(120) months?: number;
}
class StatusQuery extends PaginationQueryDto { @ApiPropertyOptional() @IsOptional() @IsString() status?: string; }
class AuditQuery extends PaginationQueryDto { @ApiPropertyOptional({ description: 'Keyset cursor from meta.nextCursor (page is then ignored; meta.total is -1)' }) @IsOptional() @IsString() @MaxLength(200) cursor?: string; @ApiPropertyOptional() @IsOptional() @IsString() action?: string; @ApiPropertyOptional() @IsOptional() @IsString() entityType?: string; @ApiPropertyOptional() @IsOptional() @IsUUID() actorId?: string; @ApiPropertyOptional() @IsOptional() @IsString() entityId?: string; }
class SettingDto { @ApiProperty() @IsDefined() value: unknown; }
class FlagDto { @ApiProperty() @IsBoolean() enabled: boolean; }
class ArticleDto {
  @ApiProperty({ enum: ContentType }) @IsEnum(ContentType) type: ContentType;
  @ApiProperty() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Slug may contain lowercase letters, numbers and hyphens' }) @Length(3, 120) slug: string;
  @ApiProperty() @IsString() @Length(3, 200) title: string;
  @ApiProperty() @IsString() @Length(10, 400) excerpt: string;
  @ApiProperty() @IsString() @Length(20, 60000) body: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) category?: string;
  @ApiPropertyOptional({ description: 'Required for pet-care library articles' }) @IsOptional() @IsString() @MaxLength(400) source?: string;
}
class ContentStatusDto { @ApiProperty({ enum: ContentStatus }) @IsEnum(ContentStatus) status: ContentStatus; }
class AdminContentQuery extends PaginationQueryDto { @ApiPropertyOptional({ enum: ContentType }) @IsOptional() @IsEnum(ContentType) type?: ContentType; @ApiPropertyOptional({ enum: ContentStatus }) @IsOptional() @IsEnum(ContentStatus) status?: ContentStatus; }
class PublicContentQuery extends PaginationQueryDto { @ApiProperty({ enum: ContentType }) @IsEnum(ContentType) type: ContentType; @ApiPropertyOptional() @IsOptional() @IsString() category?: string; }
class TicketDto { @ApiProperty() @IsString() @Length(3, 160) subject: string; @ApiProperty({ enum: SUPPORT_CATEGORIES }) @IsIn([...SUPPORT_CATEGORIES]) category: string; @ApiProperty() @IsString() @Length(5, 5000) body: string; }
class ReplyDto { @ApiProperty() @IsString() @Length(1, 5000) body: string; }
class TicketQuery extends PaginationQueryDto { @ApiPropertyOptional({ enum: TicketStatus }) @IsOptional() @IsEnum(TicketStatus) status?: TicketStatus; @ApiPropertyOptional({ enum: TicketPriority }) @IsOptional() @IsEnum(TicketPriority) priority?: TicketPriority; @ApiPropertyOptional() @IsOptional() @Transform(bool) @IsBoolean() mine?: boolean; }
class TicketUpdateDto { @ApiPropertyOptional({ enum: TicketStatus }) @IsOptional() @IsEnum(TicketStatus) status?: TicketStatus; @ApiPropertyOptional({ enum: TicketPriority }) @IsOptional() @IsEnum(TicketPriority) priority?: TicketPriority; @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() assignedToId?: string | null; }

const kindOf = (k: string): CatalogKind => { if (!(CATALOG_KINDS as readonly string[]).includes(k)) throw Errors.notFound('Catalog'); return k as CatalogKind; };
const rangeOf = (q: RangeQuery) => ({ from: q.from ? new Date(q.from) : new Date(Date.now() - 30 * 86_400_000), to: q.to ? new Date(q.to) : new Date() });

@ApiTags('Platform administration')
@Controller('admin')
class AdminController {
  constructor(private readonly svc: AdminService, private readonly content: ContentService, private readonly support: SupportService, private readonly tiers: SubscriptionsService) {}
  @Get('analytics') @RequirePermissions('platform:analytics.view') analytics(@Query() q: RangeQuery) { return this.svc.analytics(rangeOf(q)); }
  @Get('queues') @RequirePermissions('platform:analytics.view') queues() { return this.svc.queueStats(); }

  @Get('users') @RequirePermissions('platform:users.manage') users(@Query() q: UsersQuery) { return this.svc.users(q); }
  @Get('users/:id') @RequirePermissions('platform:users.manage') user(@Param('id', UUID) id: string) { return this.svc.user(id); }
  @Post('users/:id/status') @HttpCode(200) @RequirePermissions('platform:users.manage') @RequireStepUp() userStatus(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: UserStatusDto, @ReqMeta() m: RequestMeta) { return this.svc.setUserStatus(u, id, d.status, d.reason, m); }
  @Post('users/:id/roles') @HttpCode(200) @RequirePermissions('platform:admins.manage') @RequireStepUp() role(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: RoleDto, @ReqMeta() m: RequestMeta) { return this.svc.setPlatformRole(u, id, d.role, d.grant, m); }

  @Get('catalogs/:kind') @RequirePermissions('platform:catalog.manage') catalog(@Param('kind') k: string, @Query() q: CatalogQuery) { return this.svc.catalog(kindOf(k), q); }
  @Post('catalogs/:kind') @RequirePermissions('platform:catalog.manage') createCatalog(@CurrentUser() u: AuthUser, @Param('kind') k: string, @Body() d: CatalogDto, @ReqMeta() m: RequestMeta) { return this.svc.upsertCatalog(u, kindOf(k), null, { ...d }, m); }
  @Patch('catalogs/:kind/:id') @RequirePermissions('platform:catalog.manage') updateCatalog(@CurrentUser() u: AuthUser, @Param('kind') k: string, @Param('id', UUID) id: string, @Body() d: CatalogDto, @ReqMeta() m: RequestMeta) { return this.svc.upsertCatalog(u, kindOf(k), id, { ...d }, m); }

  @Get('plans') @RequirePermissions('platform:subscriptions.manage') plans() { return this.svc.plans(); }
  @Patch('plans/:id') @RequirePermissions('platform:subscriptions.manage') @RequireStepUp() plan(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: PlanDto, @ReqMeta() m: RequestMeta) { return this.svc.updatePlan(u, id, d, m); }
  @Get('subscriptions') @RequirePermissions('platform:subscriptions.manage') subscriptions(@Query() q: StatusQuery) { return this.svc.subscriptions(q); }
  @Post('subscriptions') @RequirePermissions('platform:subscriptions.manage') @RequireStepUp() assignTier(@CurrentUser() u: AuthUser, @Body() d: AssignTierDto, @ReqMeta() m: RequestMeta) { return this.tiers.assign(u, d, m); }
  @Post('subscriptions/:id/revoke') @HttpCode(200) @RequirePermissions('platform:subscriptions.manage') @RequireStepUp() revokeTier(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.tiers.revoke(u, id, m); }

  @Get('audit-logs') @RequirePermissions('platform:audit.view') audit(@Query() q: AuditQuery) { return this.svc.auditLogs(q); }
  @Get('settings') @RequirePermissions('platform:settings.manage') settings() { return this.svc.settings(); }
  @Put('settings/:key') @RequirePermissions('platform:settings.manage') @RequireStepUp() setting(@CurrentUser() u: AuthUser, @Param('key') key: string, @Body() d: SettingDto, @ReqMeta() m: RequestMeta) { return this.svc.setSetting(u, key, d.value, m); }
  @Get('feature-flags') @RequirePermissions('platform:settings.manage') flags() { return this.svc.flags(); }
  @Put('feature-flags/:key') @RequirePermissions('platform:settings.manage') @RequireStepUp() flag(@CurrentUser() u: AuthUser, @Param('key') key: string, @Body() d: FlagDto, @ReqMeta() m: RequestMeta) { return this.svc.setFlag(u, key, d.enabled, m); }

  @Get('content') @RequirePermissions('platform:content.manage') contentList(@Query() q: AdminContentQuery) { return this.content.adminList(q); }
  @Get('content/:id') @RequirePermissions('platform:content.manage') contentGet(@Param('id', UUID) id: string) { return this.content.adminGet(id); }
  @Post('content') @RequirePermissions('platform:content.manage') contentCreate(@CurrentUser() u: AuthUser, @Body() d: ArticleDto, @ReqMeta() m: RequestMeta) { return this.content.save(u, null, d, m); }
  @Put('content/:id') @RequirePermissions('platform:content.manage') contentUpdate(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: ArticleDto, @ReqMeta() m: RequestMeta) { return this.content.save(u, id, d, m); }
  @Post('content/:id/status') @HttpCode(200) @RequirePermissions('platform:content.manage') contentStatus(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: ContentStatusDto, @ReqMeta() m: RequestMeta) { return this.content.setStatus(u, id, d.status, m); }

  @Get('support') @RequirePermissions('platform:support.manage') tickets(@CurrentUser() u: AuthUser, @Query() q: TicketQuery) { return this.support.adminList(q, u); }
  @Get('support/:id') @RequirePermissions('platform:support.manage') ticket(@Param('id', UUID) id: string) { return this.support.adminGet(id); }
  @Post('support/:id/messages') @RequirePermissions('platform:support.manage') ticketReply(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: ReplyDto) { return this.support.adminReply(u, id, d.body); }
  @Patch('support/:id') @RequirePermissions('platform:support.manage') ticketUpdate(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: TicketUpdateDto, @ReqMeta() m: RequestMeta) { return this.support.adminUpdate(u, id, d, m); }
}

@ApiTags('Content & support')
@Controller()
class PublicContentController {
  constructor(private readonly content: ContentService, private readonly support: SupportService) {}
  @Public() @Get('content') list(@Query() q: PublicContentQuery) { return this.content.publicList(q); }
  @Public() @Get('content/:slug') get(@Param('slug') slug: string) { return this.content.publicGet(slug); }
  @Get('support/tickets') mine(@CurrentUser() u: AuthUser) { return this.support.mine(u); }
  @Post('support/tickets') create(@CurrentUser() u: AuthUser, @Body() d: TicketDto) { return this.support.create(u, d); }
  @Get('support/tickets/:id') ticket(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.support.get(u, id); }
  @Post('support/tickets/:id/messages') reply(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: ReplyDto) { return this.support.reply(u, id, d.body); }
}


@Module({ imports: [SubscriptionsModule], controllers: [AdminController, PublicContentController], providers: [AdminService, ContentService, SupportService] })
export class AdminModule {}
