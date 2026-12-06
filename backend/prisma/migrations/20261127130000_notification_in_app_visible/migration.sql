-- In-app visibility follows the user's in-app preference, with a fallback when another channel fails. Additive;
-- existing notifications stay visible (default true).
ALTER TABLE "notifications" ADD COLUMN "inAppVisible" BOOLEAN NOT NULL DEFAULT true;
