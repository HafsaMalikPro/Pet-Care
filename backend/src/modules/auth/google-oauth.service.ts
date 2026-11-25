import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { AppError } from '../../common/errors';
import { randomToken } from '../../common/utils/crypto';

/** Google OAuth 2.0 authorization-code flow with PKCE and state (no server session needed). */
@Injectable()
export class GoogleOAuthService {
  constructor(private readonly config: ConfigService) {}

  get enabled() {
    return Boolean(this.config.get('auth.googleClientId') && this.config.get('auth.googleClientSecret'));
  }

  start() {
    if (!this.enabled) throw new AppError('OAUTH_NOT_CONFIGURED', 'Google sign-in is not configured', 503);
    const state = randomToken(24);
    const verifier = randomToken(48);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const params = new URLSearchParams({
      client_id: this.config.get<string>('auth.googleClientId')!,
      redirect_uri: this.config.get<string>('auth.googleCallbackUrl')!,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, state, verifier };
  }

  async exchange(code: string, verifier: string) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.get<string>('auth.googleClientId')!,
        client_secret: this.config.get<string>('auth.googleClientSecret')!,
        redirect_uri: this.config.get<string>('auth.googleCallbackUrl')!,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    });
    if (!res.ok) throw new AppError('OAUTH_FAILED', 'Google sign-in failed', 401);
    const { access_token } = (await res.json()) as { access_token: string };
    const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${access_token}` } });
    if (!info.ok) throw new AppError('OAUTH_FAILED', 'Google sign-in failed', 401);
    const p = (await info.json()) as { sub: string; email: string; email_verified: boolean; given_name?: string; family_name?: string };
    return { id: p.sub, email: p.email, emailVerified: p.email_verified, firstName: p.given_name ?? '', lastName: p.family_name ?? '' };
  }
}
