import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Optional SMS provider (Twilio REST). With SMS_DRIVER=none the SMS channel is unavailable. */
@Injectable()
export class SmsService {
  constructor(private readonly config: ConfigService) {}

  get enabled() {
    return this.config.get('integrations.sms.driver') === 'twilio';
  }

  async send(to: string, body: string): Promise<{ providerRef: string }> {
    if (!this.enabled) throw new Error('SMS provider not configured');
    const sid = this.config.get<string>('integrations.sms.twilioSid')!;
    const token = this.config.get<string>('integrations.sms.twilioToken')!;
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: this.config.get<string>('integrations.sms.twilioFrom')!, Body: body }),
    });
    if (!res.ok) throw new Error(`Twilio error ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { sid: string };
    return { providerRef: json.sid };
  }
}
