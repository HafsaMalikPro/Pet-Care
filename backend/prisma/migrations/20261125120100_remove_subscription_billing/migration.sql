-- Access tiers are admin-assigned; PetCare has no billing lifecycle. Remove price, provider and
-- billing-period columns, subscription invoices, payment-provider webhook storage and the
-- billing-only statuses. TRIALING / PAST_DUE assignments were still in force -> ACTIVE.

DROP TABLE IF EXISTS "subscription_invoices";
DROP TABLE IF EXISTS "webhook_events";

ALTER TABLE "subscription_plans"
  DROP COLUMN IF EXISTS "currency",
  DROP COLUMN IF EXISTS "priceMonthly",
  DROP COLUMN IF EXISTS "priceYearly",
  DROP COLUMN IF EXISTS "providerPriceMonthlyId",
  DROP COLUMN IF EXISTS "providerPriceYearlyId";

DROP INDEX IF EXISTS "subscriptions_providerSubscriptionId_key";
ALTER TABLE "subscriptions"
  DROP COLUMN IF EXISTS "cancelAtPeriodEnd",
  DROP COLUMN IF EXISTS "interval",
  DROP COLUMN IF EXISTS "provider",
  DROP COLUMN IF EXISTS "providerSubscriptionId";

UPDATE "subscriptions" SET "status" = 'ACTIVE' WHERE "status"::text IN ('TRIALING', 'PAST_DUE');
CREATE TYPE "SubscriptionStatus_new" AS ENUM ('ACTIVE', 'CANCELLED', 'EXPIRED');
ALTER TABLE "subscriptions" ALTER COLUMN "status" TYPE "SubscriptionStatus_new" USING ("status"::text::"SubscriptionStatus_new");
ALTER TYPE "SubscriptionStatus" RENAME TO "SubscriptionStatus_old";
ALTER TYPE "SubscriptionStatus_new" RENAME TO "SubscriptionStatus";
DROP TYPE "SubscriptionStatus_old";
