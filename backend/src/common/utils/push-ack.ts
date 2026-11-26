import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Device acknowledgement tokens for Web Push. The token binds one delivery id and can only be minted with the
 * server secret, so an acknowledgement proves the push payload (encrypted for that subscription) reached a device.
 */
function key() {
  const secret = process.env.PUSH_ACK_SECRET || process.env.JWT_ACCESS_SECRET || '';
  return createHmac('sha256', secret).update('petcare:push-ack:v1').digest();
}
export function pushAckToken(deliveryId: string): string {
  return createHmac('sha256', key()).update(deliveryId).digest('base64url');
}
export function verifyPushAck(deliveryId: string, token: string): boolean {
  const expected = Buffer.from(pushAckToken(deliveryId));
  const given = Buffer.from(token ?? '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
