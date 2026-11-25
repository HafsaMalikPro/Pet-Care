import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser } from '../../common/decorators';
import { ExportsModule } from '../exports/exports.module';
import { AnthropicAssistantLlm, AssistantLlm } from './assistant-llm';
import { AssistantService } from './assistant.service';

class TurnDto { @ApiProperty({ enum: ['user', 'assistant'] }) @IsIn(['user', 'assistant']) role: 'user' | 'assistant'; @ApiProperty() @IsString() @Length(1, 8000) content: string; }
class ChatDto {
  @ApiProperty() @IsString() @Length(1, 4000) message: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() conversationId?: string;
  @ApiPropertyOptional({ description: 'Save this conversation (consent). Off by default.' }) @IsOptional() @IsBoolean() store?: boolean;
  @ApiPropertyOptional({ enum: [7, 30, 90] }) @IsOptional() @IsIn([7, 30, 90]) retentionDays?: number;
  @ApiPropertyOptional({ type: [TurnDto], description: 'Prior turns for unsaved conversations (kept only in the browser)' }) @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => TurnDto) history?: TurnDto[];
}
const UUID = new ParseUUIDPipe();

@ApiTags('AI care assistant')
@Controller('assistant')
class AssistantController {
  constructor(private readonly svc: AssistantService) {}
  @Get('status') status() { return this.svc.status(); }
  @Post('chat') @HttpCode(200) @ApiOperation({ summary: 'Ask the assistant. Never diagnoses or doses; output is never written to medical records.' }) chat(@CurrentUser() u: AuthUser, @Body() d: ChatDto) { return this.svc.chat(u, d); }
  @Get('conversations') list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }
  @Get('conversations/:id') get(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.get(u, id); }
  @Delete('conversations/:id') remove(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.remove(u, id); }
  @Delete('conversations') removeAll(@CurrentUser() u: AuthUser) { return this.svc.removeAll(u); }
}

@Module({ imports: [ExportsModule], controllers: [AssistantController], providers: [AssistantService, { provide: AssistantLlm, useClass: AnthropicAssistantLlm }], exports: [AssistantService] })
export class AssistantModule {}
