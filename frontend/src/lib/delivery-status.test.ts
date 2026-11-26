import { describe, expect, it } from 'vitest';
import { deliveryLabel } from './delivery-status';

describe('deliveryLabel', () => {
  it('never calls provider acceptance "delivered"', () => {
    expect(deliveryLabel({ channel: 'PUSH', status: 'ACCEPTED' })).toMatch(/accepted by the push service, not yet confirmed/);
    expect(deliveryLabel({ channel: 'EMAIL', status: 'SENT' })).toMatch(/accepted by the provider/);
    expect(deliveryLabel({ channel: 'PUSH', status: 'ACCEPTED' })).not.toMatch(/delivered/);
  });
  it('reports device-confirmed push and failures plainly', () => {
    expect(deliveryLabel({ channel: 'PUSH', status: 'DELIVERED' })).toBe('Push: delivered to your device');
    expect(deliveryLabel({ channel: 'SMS', status: 'FAILED' })).toBe('SMS: could not be delivered');
    expect(deliveryLabel({ channel: 'PUSH', status: 'SKIPPED' })).toMatch(/not sent/);
  });
});
