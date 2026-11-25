-- CreateEnum
CREATE TYPE "PetTransferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "pet_transfers" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "fromUserId" UUID NOT NULL,
    "toEmail" CITEXT NOT NULL,
    "toUserId" UUID,
    "tokenHash" TEXT NOT NULL,
    "status" "PetTransferStatus" NOT NULL DEFAULT 'PENDING',
    "message" TEXT,
    "keepClinicAccess" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pet_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pet_transfers_tokenHash_key" ON "pet_transfers"("tokenHash");
CREATE INDEX "pet_transfers_petId_status_idx" ON "pet_transfers"("petId", "status");
CREATE INDEX "pet_transfers_toEmail_status_idx" ON "pet_transfers"("toEmail", "status");

-- AddForeignKey
ALTER TABLE "pet_transfers" ADD CONSTRAINT "pet_transfers_petId_fkey" FOREIGN KEY ("petId") REFERENCES "pets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
