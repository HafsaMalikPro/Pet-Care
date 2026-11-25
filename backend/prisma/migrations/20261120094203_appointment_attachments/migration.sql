-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "attachedDocumentIds" UUID[],
ADD COLUMN     "lateCancellation" BOOLEAN NOT NULL DEFAULT false;
