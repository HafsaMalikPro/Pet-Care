-- AI-assisted record import: extracted suggestions pending owner review. Additive.
CREATE TYPE "ImportStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY_FOR_REVIEW', 'FAILED');
CREATE TYPE "SuggestionKind" AS ENUM ('VACCINATION', 'MEDICATION', 'ALLERGY', 'CONDITION', 'WEIGHT', 'LAB_RESULT', 'VISIT_NOTE');
CREATE TYPE "SuggestionStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

CREATE TABLE "record_imports" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'QUEUED',
    "error" TEXT,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "record_imports_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "import_suggestions" (
    "id" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "kind" "SuggestionKind" NOT NULL,
    "data" JSONB NOT NULL,
    "sourceExcerpt" TEXT,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdRecordType" TEXT,
    "createdRecordId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "import_suggestions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "record_imports_petId_createdAt_idx" ON "record_imports"("petId", "createdAt");
CREATE INDEX "import_suggestions_importId_idx" ON "import_suggestions"("importId");
ALTER TABLE "record_imports" ADD CONSTRAINT "record_imports_petId_fkey" FOREIGN KEY ("petId") REFERENCES "pets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "import_suggestions" ADD CONSTRAINT "import_suggestions_importId_fkey" FOREIGN KEY ("importId") REFERENCES "record_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
