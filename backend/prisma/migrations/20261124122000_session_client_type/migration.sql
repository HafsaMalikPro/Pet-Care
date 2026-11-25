-- M-1: distinguish browser (cookie) sessions from native (body token) sessions.
ALTER TABLE "user_sessions" ADD COLUMN "clientType" TEXT NOT NULL DEFAULT 'WEB';
ALTER TABLE "user_sessions" ADD COLUMN "deviceName" TEXT;
