-- Payments are out of scope. Remove the dormant payment tables, invoice payment columns and
-- payment-only enum values. Existing rows are converted, never silently orphaned:
--   * PAID / PARTIALLY_PAID / REFUNDED invoices were issued documents -> ISSUED
--   * PAYMENT notifications -> SYSTEM; PAYMENT notification preferences are deleted.

DROP TABLE IF EXISTS "payment_transactions";
DROP TABLE IF EXISTS "refunds";
DROP TABLE IF EXISTS "payments";

ALTER TABLE "invoices" DROP COLUMN IF EXISTS "amountPaid", DROP COLUMN IF EXISTS "amountRefunded";

-- InvoiceStatus: DRAFT, ISSUED, VOID
UPDATE "invoices" SET "status" = 'ISSUED' WHERE "status"::text IN ('PAID', 'PARTIALLY_PAID', 'REFUNDED');
ALTER TYPE "InvoiceStatus" RENAME TO "InvoiceStatus_old";
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'VOID');
ALTER TABLE "invoices" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "invoices" ALTER COLUMN "status" TYPE "InvoiceStatus" USING ("status"::text::"InvoiceStatus");
ALTER TABLE "invoices" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
DROP TYPE "InvoiceStatus_old";

-- NotificationCategory without PAYMENT
UPDATE "notifications" SET "category" = 'SYSTEM' WHERE "category"::text = 'PAYMENT';
DELETE FROM "notification_preferences" WHERE "category"::text = 'PAYMENT';
ALTER TYPE "NotificationCategory" RENAME TO "NotificationCategory_old";
CREATE TYPE "NotificationCategory" AS ENUM ('APPOINTMENT', 'VACCINATION', 'MEDICATION', 'LABORATORY', 'PRESCRIPTION', 'CAREGIVER', 'FOLLOW_UP', 'CARE', 'ACCOUNT', 'SYSTEM');
ALTER TABLE "notifications" ALTER COLUMN "category" TYPE "NotificationCategory" USING ("category"::text::"NotificationCategory");
ALTER TABLE "notification_preferences" ALTER COLUMN "category" TYPE "NotificationCategory" USING ("category"::text::"NotificationCategory");
DROP TYPE "NotificationCategory_old";

DROP TYPE IF EXISTS "PaymentMethod";
DROP TYPE IF EXISTS "PaymentStatus";
DROP TYPE IF EXISTS "RefundStatus";
