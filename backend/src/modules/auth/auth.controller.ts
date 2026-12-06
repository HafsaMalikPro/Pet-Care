import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, Public, ReqMeta, RequestMeta, RequireStepUp } from '../../common/decorators';
import { AppError } from '../../common/errors';
import { safeEqual } from '../../common/utils/crypto';
import { clearAuthCookies, COOKIE, setAuthCookies } from './auth.cookies';
import { AuthService } from './auth.service';
import { ChangePasswordDto, DeleteAccountDto, NativeLoginDto, RefreshTokenDto, StepUpDto, EmailDto, LoginDto, MfaCodeDto, RegisterDto, ResetPasswordDto, TokenDto, UpdateProfileDto } from './dto/auth.dto';
import { GoogleOAuthService } from './google-oauth.service';
import { IssuedTokens, TokenService } from './token.service';

const STRICT = { default: { limit: process.env.NODE_ENV === 'test' ? 10_000 : 10, ttl: 60_000 } };

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    private readonly google: GoogleOAuthService,
    private readonly config: ConfigService,
  ) {}

  private get secure() {
    return Boolean(this.config.get('auth.cookieSecure'));
  }

  private setCookies(res: Response, t: IssuedTokens) {
    setAuthCookies(res, { access: t.accessToken, accessTtlSeconds: t.accessTtlSeconds, refresh: t.refreshToken, refreshExpires: t.refreshExpires, secure: this.secure, domain: this.config.get('auth.cookieDomain') });
  }

  @Public() @Throttle(STRICT) @Post('register') @HttpCode(202)
  @ApiOperation({ summary: 'Register a pet-owner account: always 202 { sent: true } (no account enumeration, no session); verify the email, then sign in' })
  register(@Body() dto: RegisterDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.register(dto, meta);
  }

  @Public() @Throttle(STRICT) @Post('login') @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password (TOTP code when MFA is enabled)' })
  async login(@Body() dto: LoginDto, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const { tokens, me } = await this.auth.login(dto, meta);
    this.setCookies(res, tokens);
    return { user: me, accessToken: tokens.accessToken, expiresIn: tokens.accessTtlSeconds };
  }

  @Public() @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post('refresh') @HttpCode(200)
  @ApiOperation({ summary: 'Browser: rotate the httpOnly refresh cookie and issue a new access token' })
  async refresh(@Req() req: Request, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    // Web sessions refresh only through the httpOnly cookie (never readable by page scripts).
    const presented = (req as Request & { cookies: Record<string, string> }).cookies?.[COOKIE.refresh];
    if (!presented) throw new AppError('REFRESH_INVALID', 'No active session', 401);
    try {
      const tokens = await this.tokens.rotate(presented, meta, 'WEB');
      this.setCookies(res, tokens);
      return { accessToken: tokens.accessToken, expiresIn: tokens.accessTtlSeconds };
    } catch (e) {
      clearAuthCookies(res, this.secure, this.config.get('auth.cookieDomain'));
      throw e;
    }
  }

  // ── Native clients (e.g. a future React Native app): tokens in the body, no cookies, no CSRF. ──
  @Public() @Throttle(STRICT) @Post('token') @HttpCode(200)
  @ApiOperation({ summary: 'Native clients: sign in and receive an access token plus a rotating refresh token in the body. Store the refresh token in the platform keystore.' })
  async nativeLogin(@Body() dto: NativeLoginDto, @ReqMeta() meta: RequestMeta) {
    const { deviceName, ...creds } = dto;
    const { tokens, me } = await this.auth.login(creds, meta, { type: 'NATIVE', deviceName });
    return { user: me, accessToken: tokens.accessToken, expiresIn: tokens.accessTtlSeconds, refreshToken: tokens.refreshToken, refreshExpiresAt: tokens.refreshExpires.toISOString(), tokenType: 'Bearer' };
  }

  @Public() @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post('token/refresh') @HttpCode(200)
  @ApiOperation({ summary: 'Native clients: rotate the refresh token. Each refresh token is single-use; reusing one revokes the session.' })
  async nativeRefresh(@Body() dto: RefreshTokenDto, @ReqMeta() meta: RequestMeta) {
    const t = await this.tokens.rotate(dto.refreshToken, meta, 'NATIVE');
    return { accessToken: t.accessToken, expiresIn: t.accessTtlSeconds, refreshToken: t.refreshToken, refreshExpiresAt: t.refreshExpires.toISOString(), tokenType: 'Bearer' };
  }

  @Public() @Throttle(STRICT) @Post('token/revoke') @HttpCode(200)
  @ApiOperation({ summary: 'Native clients: sign out by revoking the session of this refresh token (always succeeds)' })
  async nativeRevoke(@Body() dto: RefreshTokenDto) {
    await this.tokens.revokeByRefreshToken(dto.refreshToken);
    return { revoked: true };
  }

  @Post('logout') @HttpCode(200)
  @ApiOperation({ summary: 'Sign out of this device' })
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.tokens.revokeSession(user.sessionId, 'LOGOUT');
    clearAuthCookies(res, this.secure, this.config.get('auth.cookieDomain'));
    return { loggedOut: true };
  }

  @Post('logout-all') @HttpCode(200)
  @ApiOperation({ summary: 'Sign out of all devices' })
  async logoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    const count = await this.tokens.revokeAllSessions(user.id, 'LOGOUT_ALL');
    clearAuthCookies(res, this.secure, this.config.get('auth.cookieDomain'));
    return { sessionsRevoked: count };
  }

  @Public() @Throttle(STRICT) @Post('forgot-password') @HttpCode(200)
  forgot(@Body() dto: EmailDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.forgotPassword(dto.email, meta);
  }

  @Public() @Throttle(STRICT) @Post('reset-password') @HttpCode(200)
  reset(@Body() dto: ResetPasswordDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.resetPassword(dto.token, dto.password, meta);
  }

  @Public() @Throttle(STRICT) @Post('verify-email') @HttpCode(200)
  verify(@Body() dto: TokenDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.verifyEmail(dto.token, meta);
  }

  @Post('resend-verification') @HttpCode(200)
  resend(@CurrentUser() user: AuthUser) {
    return this.auth.resendVerification(user.id);
  }

  @Get('me')
  @ApiOperation({ summary: 'Current user with roles, clinic memberships and households' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Patch('me')
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(user.id, dto);
  }

  @Throttle(STRICT) @Post('change-password') @HttpCode(200)
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.changePassword(user.id, user.sessionId, dto, meta);
  }

  @Throttle(STRICT) @Post('step-up') @HttpCode(200) @ApiOperation({ summary: 'Re-confirm identity before sensitive actions (valid 10 minutes for this session)' })
  stepUp(@CurrentUser() user: AuthUser, @Body() dto: StepUpDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.stepUp(user.id, user.sessionId, dto, meta);
  }

  @Post('socket-ticket') @HttpCode(200) // per-IP: global limit; per-session limit enforced in AuthService.socketTicket
  @ApiOperation({ summary: 'Short-lived (60 s), single-use ticket for the Socket.IO handshake: io(url, { auth: { ticket } })' })
  socketTicket(@CurrentUser() user: AuthUser) {
    return this.auth.socketTicket(user.id, user.sessionId);
  }

  @Get('step-up')
  stepUpStatus(@CurrentUser() user: AuthUser) {
    return this.auth.stepUpStatus(user.sessionId);
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.auth.sessions(user.id, user.sessionId);
  }

  @Delete('sessions/:sessionId')
  revoke(@CurrentUser() user: AuthUser, @Param('sessionId', ParseUUIDPipe) sessionId: string) {
    return this.auth.revokeSession(user.id, sessionId);
  }

  @Get('login-history')
  history(@CurrentUser() user: AuthUser) {
    return this.auth.loginHistory(user.id);
  }

  // Setting up or removing MFA changes how the account signs in: both need recent re-authentication (SEC-05).
  @Throttle(STRICT) @RequireStepUp() @Post('mfa/setup') @HttpCode(200)
  mfaSetup(@CurrentUser() user: AuthUser) {
    return this.auth.mfaSetup(user.id);
  }

  @Throttle(STRICT) @Post('mfa/enable') @HttpCode(200)
  mfaEnable(@CurrentUser() user: AuthUser, @Body() dto: MfaCodeDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.mfaEnable(user.id, dto.code, meta);
  }

  @Throttle(STRICT) @RequireStepUp() @Post('mfa/disable') @HttpCode(200)
  mfaDisable(@CurrentUser() user: AuthUser, @Body() dto: MfaCodeDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.mfaDisable(user.id, dto.code, meta);
  }

  @Throttle(STRICT) @Post('delete-account') @HttpCode(200)
  @ApiOperation({ summary: 'Delete (anonymize) the account. Pets are archived; clinic clinical records are retained.' })
  async deleteAccount(@CurrentUser() user: AuthUser, @Body() dto: DeleteAccountDto, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.deleteAccount(user.id, user.sessionId, dto.password, meta);
    clearAuthCookies(res, this.secure, this.config.get('auth.cookieDomain'));
    return result;
  }

  @Public() @Get('providers')
  providers() {
    return { google: this.google.enabled, password: true };
  }

  @Public() @Get('google')
  @ApiOperation({ summary: 'Start Google OAuth (redirect)' })
  googleStart(@Res() res: Response, @Query('next') next?: string) {
    const { url, state, verifier } = this.google.start();
    const safeNext = next && /^\/(?![\/\\])[^\s\\]*$/.test(next) ? next : '/dashboard';
    res.cookie('pc_oauth', JSON.stringify({ state, verifier, next: safeNext }), { httpOnly: true, secure: this.secure, sameSite: 'lax', path: '/api/v1/auth/google', maxAge: 10 * 60_000 });
    res.redirect(url);
  }

  @Public() @Get('google/callback')
  async googleCallback(@Req() req: Request, @Res() res: Response, @ReqMeta() meta: RequestMeta, @Query('code') code?: string, @Query('state') state?: string) {
    const appUrl = this.config.get<string>('app.appUrl');
    try {
      const raw = (req as Request & { cookies: Record<string, string> }).cookies?.pc_oauth;
      const saved = raw ? (JSON.parse(raw) as { state: string; verifier: string; next: string }) : null;
      if (!code || !state || !saved || !safeEqual(state, saved.state)) throw new AppError('OAUTH_STATE_INVALID', 'Sign-in session expired', 400);
      const profile = await this.google.exchange(code, saved.verifier);
      const tokens = await this.auth.loginWithGoogle(profile, meta);
      this.setCookies(res, tokens);
      res.clearCookie('pc_oauth', { path: '/api/v1/auth/google' });
      res.redirect(`${appUrl}${saved.next}`);
    } catch (e) {
      const codeStr = e instanceof AppError ? e.code : 'OAUTH_FAILED';
      res.redirect(`${appUrl}/login?error=${encodeURIComponent(codeStr)}`);
    }
  }
}
