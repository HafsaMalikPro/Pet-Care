import { registerAs } from '@nestjs/config';

export const integrationsConfig = registerAs('integrations', () => ({
  email: {
    driver: (process.env.EMAIL_DRIVER ?? 'log') as 'log' | 'smtp',
    from: process.env.EMAIL_FROM ?? 'PetCare <no-reply@petcare.local>',
    smtpUrl: process.env.SMTP_URL ?? '',
  },
  sms: {
    driver: (process.env.SMS_DRIVER ?? 'none') as 'none' | 'twilio',
    twilioSid: process.env.TWILIO_ACCOUNT_SID ?? '',
    twilioToken: process.env.TWILIO_AUTH_TOKEN ?? '',
    twilioFrom: process.env.TWILIO_FROM ?? '',
  },
  push: {
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? '',
    vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:support@petcare.local',
  },
  maps: {
    provider: (process.env.GEOCODER ?? 'nominatim') as 'none' | 'nominatim' | 'google',
    googleApiKey: process.env.GOOGLE_MAPS_API_KEY ?? '',
    nominatimUrl: process.env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org',
  },
  ai: {
    anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',
    model: process.env.AI_MODEL ?? 'claude-opus-5-5',
  },
}));
