-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "establishmentId" TEXT;

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "rejectedAt" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_establishmentId_fkey" FOREIGN KEY ("establishmentId") REFERENCES "establishments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Existing messages written by a hotel stay in that hotel's conversation
UPDATE "messages" AS m
SET "establishmentId" = eu."establishmentId"
FROM "establishment_users" AS eu
WHERE eu."userId" = m."senderId";
