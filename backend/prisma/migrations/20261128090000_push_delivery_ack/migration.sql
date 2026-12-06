-- Push deliveries distinguish "accepted by the push service" from "confirmed by the device". Additive.
ALTER TYPE "DeliveryStatus" ADD VALUE IF NOT EXISTS 'ACCEPTED';
ALTER TYPE "DeliveryStatus" ADD VALUE IF NOT EXISTS 'DELIVERED';
ALTER TABLE "notification_deliveries" ADD COLUMN "deliveredAt" TIMESTAMP(3);
