-- Preventive care plans (deworming, flea & tick, heartworm) with dose history and reminders. Additive only.
ALTER TYPE "ReminderSource" ADD VALUE IF NOT EXISTS 'PREVENTIVE';

CREATE TYPE "PreventiveKind" AS ENUM ('DEWORMING', 'FLEA_TICK', 'HEARTWORM', 'OTHER');

CREATE TABLE "preventive_plans" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "kind" "PreventiveKind" NOT NULL,
    "productName" TEXT NOT NULL,
    "intervalDays" INTEGER NOT NULL,
    "nextDueAt" TIMESTAMP(3),
    "endsOn" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "preventive_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "preventive_plans_interval_range" CHECK ("intervalDays" BETWEEN 1 AND 366)
);

CREATE TABLE "preventive_doses" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL,
    "givenById" UUID NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "preventive_doses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "preventive_plans_petId_active_idx" ON "preventive_plans"("petId", "active");
CREATE INDEX "preventive_doses_planId_givenAt_idx" ON "preventive_doses"("planId", "givenAt");

ALTER TABLE "preventive_plans" ADD CONSTRAINT "preventive_plans_petId_fkey" FOREIGN KEY ("petId") REFERENCES "pets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "preventive_doses" ADD CONSTRAINT "preventive_doses_planId_fkey" FOREIGN KEY ("planId") REFERENCES "preventive_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
