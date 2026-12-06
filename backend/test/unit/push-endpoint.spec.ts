import { isAllowedPushEndpoint } from '../../src/common/utils/push-endpoint';

describe('push endpoint allowlist (SSRF)', () => {
  const saved = process.env.PUSH_ENDPOINT_HOSTS;
  afterEach(() => {
    if (saved === undefined) delete process.env.PUSH_ENDPOINT_HOSTS;
    else process.env.PUSH_ENDPOINT_HOSTS = saved;
  });

  it('accepts the real browser push services', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc:def',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
      'https://wns2-db5p.notify.windows.com/w/?token=x',
      'https://web.push.apple.com/QGuQ',
    ]) expect(isAllowedPushEndpoint(ok)).toBe(true);
  });

  it('refuses internal, plain-http, credentialed, odd-port and look-alike URLs', () => {
    for (const bad of [
      'http://fcm.googleapis.com/fcm/send/x',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'https://redis:6379/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evilnotify.windows.com/x',
      'https://notify.windows.com/x',
      'not a url',
      'javascript:alert(1)',
    ]) expect(isAllowedPushEndpoint(bad)).toBe(false);
  });

  it('honours an explicit host list', () => {
    process.env.PUSH_ENDPOINT_HOSTS = 'push.example.com, *.push.example.org';
    expect(isAllowedPushEndpoint('https://push.example.com/a')).toBe(true);
    expect(isAllowedPushEndpoint('https://eu.push.example.org/a')).toBe(true);
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/a')).toBe(false);
  });
});
