-- Message delivery status and idempotent sends. Additive only; existing messages keep clientMessageId NULL
-- (NULLs never collide in the unique index).
ALTER TABLE "messages" ADD COLUMN "clientMessageId" UUID;
ALTER TABLE "conversation_members" ADD COLUMN "lastDeliveredAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "messages_conversationId_senderId_clientMessageId_key" ON "messages"("conversationId", "senderId", "clientMessageId");
