-- Drug-interaction framework (ships empty; data only from a licensed source, approved by a veterinarian). Additive.
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'CLINICAL_REVIEWER';
CREATE TYPE "InteractionSeverity" AS ENUM ('CONTRAINDICATED', 'MAJOR', 'MODERATE', 'MINOR');
CREATE TYPE "InteractionReview" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED');

ALTER TABLE "prescriptions" ADD COLUMN "interactionCheck" JSONB;

CREATE TABLE "drug_interaction_sources" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "licenceReference" TEXT NOT NULL,
    "licensee" TEXT NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "importedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "drug_interaction_sources_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "drug_interactions" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "substanceA" TEXT NOT NULL,
    "substanceB" TEXT NOT NULL,
    "severity" "InteractionSeverity" NOT NULL,
    "species" TEXT[],
    "summary" TEXT NOT NULL,
    "management" TEXT,
    "citation" TEXT NOT NULL,
    "reviewStatus" "InteractionReview" NOT NULL DEFAULT 'PENDING_REVIEW',
    "importedById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewerName" TEXT,
    "reviewerCredentials" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "drug_interactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "drug_interactions_pair_order" CHECK ("substanceA" < "substanceB"),
    -- An approval always names a reviewer who is not the importer.
    CONSTRAINT "drug_interactions_review_by_other" CHECK ("reviewStatus" = 'PENDING_REVIEW' OR ("reviewedById" IS NOT NULL AND "reviewedById" <> "importedById"))
);
CREATE UNIQUE INDEX "drug_interaction_sources_name_version_key" ON "drug_interaction_sources"("name", "version");
CREATE UNIQUE INDEX "drug_interactions_sourceId_substanceA_substanceB_key" ON "drug_interactions"("sourceId", "substanceA", "substanceB");
CREATE INDEX "drug_interactions_substanceA_substanceB_reviewStatus_idx" ON "drug_interactions"("substanceA", "substanceB", "reviewStatus");
ALTER TABLE "drug_interactions" ADD CONSTRAINT "drug_interactions_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "drug_interaction_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
