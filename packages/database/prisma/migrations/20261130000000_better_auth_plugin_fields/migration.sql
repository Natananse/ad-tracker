BEGIN;

ALTER TABLE "user" ADD COLUMN "displayUsername" TEXT;
UPDATE "user" SET "displayUsername" = "username" WHERE "username" IS NOT NULL;

ALTER TABLE "twoFactor"
    ADD COLUMN "verified" BOOLEAN DEFAULT true,
    ADD COLUMN "failedVerificationCount" INTEGER DEFAULT 0,
    ADD COLUMN "lockedUntil" TIMESTAMP(3);

-- Keep unfinished authenticator enrollments pending when upgrading an existing account.
UPDATE "twoFactor" AS factor
SET "verified" = false
FROM "user" AS owner
WHERE owner."id" = factor."userId" AND owner."twoFactorEnabled" IS NOT TRUE;

CREATE INDEX "twoFactor_userId_idx" ON "twoFactor"("userId");
CREATE INDEX "twoFactor_secret_idx" ON "twoFactor"("secret");

ALTER TABLE "invitation" ADD COLUMN "createdAt" TIMESTAMP(3);
-- Existing invitations used the configured two-day lifetime.
UPDATE "invitation" SET "createdAt" = "expiresAt" - INTERVAL '2 days';
ALTER TABLE "invitation"
    ALTER COLUMN "createdAt" SET NOT NULL,
    ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

COMMIT;
