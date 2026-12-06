import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import webpush from 'web-push';
import { isAllowedPushEndpoint } from '../../common/utils/push-endpoint';

/** Browser push via the Web Push protocol (VAPID). Disabled when VAPID keys are absent. */
@Injectable()
export class PushService {
  readonly enabled: boolean;
  constructor(config: ConfigService) {
    const pub = config.get<string>('integrations.push.vapidPublicKey');
    const priv = config.get<string>('integrations.push.vapidPrivateKey');
    this.enabled = Boolean(pub && priv);
    if (this.enabled) webpush.setVapidDetails(config.get<string>('integrations.push.vapidSubject')!, pub!, priv!);
  }

  async send(sub: { endpoint: string; p256dh: string; auth: string }, payload: Record<string, unknown>) {
    // Defence in depth for rows stored before endpoint validation existed (SSRF).
    if (!isAllowedPushEndpoint(sub.endpoint)) throw new Error('Push endpoint is not on the allowed push-service list');
    return webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600 });
  }
}
