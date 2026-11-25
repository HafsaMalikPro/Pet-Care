import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,128}$/;
export const PASSWORD_MESSAGE = 'Password must be 10–128 characters and include upper-case, lower-case and a number';

export class RegisterDto {
  @ApiProperty({ example: 'alex@example.com' }) @Transform(lower) @IsEmail() @MaxLength(254) email: string;
  @ApiProperty({ example: 'CorrectHorse9Battery' }) @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) password: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 80) firstName: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 80) lastName: string;
  @ApiPropertyOptional({ example: 'Europe/London' }) @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @ApiPropertyOptional({ enum: ['METRIC', 'IMPERIAL'] }) @IsOptional() @IsIn(['METRIC', 'IMPERIAL']) unitSystem?: 'METRIC' | 'IMPERIAL';
  @ApiProperty({ description: 'Acceptance of Terms of Service and Privacy Policy' }) @IsBoolean() acceptTerms: boolean;
}

export class LoginDto {
  @ApiProperty() @Transform(lower) @IsEmail() email: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(128) password: string;
  @ApiPropertyOptional({ description: 'TOTP code when MFA is enabled' }) @IsOptional() @IsString() @Length(6, 6) mfaCode?: string;
  @ApiPropertyOptional({ description: 'Keep me signed in (long-lived refresh session)' }) @IsOptional() @IsBoolean() remember?: boolean;
}

export class NativeLoginDto extends LoginDto {
  @ApiPropertyOptional({ description: 'Shown in the user’s session list, e.g. "Alex’s iPhone"' }) @IsOptional() @IsString() @MaxLength(80) deviceName?: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: 'Refresh token issued by POST /auth/token (native clients only)' }) @IsString() @Length(40, 200) refreshToken: string;
}

export class EmailDto {
  @ApiProperty() @Transform(lower) @IsEmail() email: string;
}

export class TokenDto {
  @ApiProperty() @IsString() @Length(10, 200) token: string;
}

export class ResetPasswordDto extends TokenDto {
  @ApiProperty() @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) password: string;
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() currentPassword: string;
  @ApiProperty() @IsString() @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) newPassword: string;
}

export class MfaCodeDto {
  @ApiProperty() @IsString() @Length(6, 6) code: string;
}

export class StepUpDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(128) password?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(6, 6) mfaCode?: string;
}

export class DeleteAccountDto {
  @ApiPropertyOptional({ description: 'Required for password accounts' }) @IsOptional() @IsString() password?: string;
  @ApiProperty({ example: 'DELETE' }) @IsIn(['DELETE']) confirm: 'DELETE';
}

export class UpdateProfileDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 80) firstName?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 80) lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['en']) locale?: string;
  @ApiPropertyOptional({ enum: ['METRIC', 'IMPERIAL'] }) @IsOptional() @IsIn(['METRIC', 'IMPERIAL']) unitSystem?: 'METRIC' | 'IMPERIAL';
}
