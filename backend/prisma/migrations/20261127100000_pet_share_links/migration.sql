-- Expiring, revocable read-only links for veterinarians outside PetCare. Additive only.
CREATE TABLE "pet_share_links" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT,
    "includeOwnerContact" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "accessCount" INTEGER NOT NULL DEFAULT 0,
    "lastAccessedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pet_share_links_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "pet_share_accesses" (
    "id" UUID NOT NULL,
    "linkId" UUID NOT NULL,
    "accessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT,
    CONSTRAINT "pet_share_accesses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pet_share_links_tokenHash_key" ON "pet_share_links"("tokenHash");
CREATE INDEX "pet_share_links_petId_createdAt_idx" ON "pet_share_links"("petId", "createdAt");
CREATE INDEX "pet_share_accesses_linkId_accessedAt_idx" ON "pet_share_accesses"("linkId", "accessedAt");
ALTER TABLE "pet_share_links" ADD CONSTRAINT "pet_share_links_petId_fkey" FOREIGN KEY ("petId") REFERENCES "pets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pet_share_accesses" ADD CONSTRAINT "pet_share_accesses_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "pet_share_links"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
