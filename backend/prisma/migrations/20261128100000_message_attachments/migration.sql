-- Message attachments (photos and documents). Additive. Tenant RLS like conversations: under a clinic tenant only
-- that clinic's rows are visible or writable; owner and worker paths are authorized in the application.
CREATE TABLE "message_attachments" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "messageId" UUID,
    "uploadedById" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksumSha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "status" "UploadStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "message_attachments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "message_attachments_size_check" CHECK ("sizeBytes" > 0)
);
CREATE INDEX "message_attachments_conversationId_createdAt_idx" ON "message_attachments"("conversationId", "createdAt");
CREATE INDEX "message_attachments_messageId_idx" ON "message_attachments"("messageId");
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "message_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "message_attachments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "message_attachments" USING (petcare_tenant_allows("clinicId")) WITH CHECK (petcare_tenant_allows("clinicId"));
