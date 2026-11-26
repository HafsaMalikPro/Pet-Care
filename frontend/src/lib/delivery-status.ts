/** One delivery channel of a notification, as stored by the API. */
export interface ChannelDelivery { channel: 'EMAIL' | 'PUSH' | 'SMS'; status: 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED' | 'ACCEPTED' | 'DELIVERED' }

/**
 * Honest wording for a delivery: push is "delivered" only when the device confirmed it; acceptance by the push
 * service, or by an email/SMS provider, is reported as exactly that.
 */
export function deliveryLabel(d: ChannelDelivery): string {
  const ch = d.channel === 'PUSH' ? 'Push' : d.channel === 'EMAIL' ? 'Email' : 'SMS';
  switch (d.status) {
    case 'DELIVERED': return `${ch}: delivered to your device`;
    case 'ACCEPTED': return `${ch}: accepted by the push service, not yet confirmed by your device`;
    case 'SENT': return `${ch}: sent (accepted by the provider)`;
    case 'QUEUED': return `${ch}: waiting to send`;
    case 'SKIPPED': return `${ch}: not sent (no reachable device or channel unavailable)`;
    case 'FAILED': return `${ch}: could not be delivered`;
  }
}
