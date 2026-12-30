-- Payments made on the DEXPAY page. Older rows and offline methods keep both columns empty
ALTER TABLE "payments" ADD COLUMN "provider" TEXT,
ADD COLUMN "paymentUrl" TEXT;
