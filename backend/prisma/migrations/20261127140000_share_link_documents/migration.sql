-- Share links may let a vet open the pet's documents (opt-in per link); each opening is logged. Additive.
ALTER TABLE "pet_share_links" ADD COLUMN "includeDocuments" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "pet_share_accesses" ADD COLUMN "documentId" UUID;
