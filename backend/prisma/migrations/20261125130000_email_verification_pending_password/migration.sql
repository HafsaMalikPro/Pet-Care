-- Re-registration of an unverified address: the verification link carries the credentials it will apply.
ALTER TABLE "email_verifications" ADD COLUMN "pendingPasswordHash" TEXT;
