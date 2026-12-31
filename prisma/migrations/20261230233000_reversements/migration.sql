-- Refunds of money held by the platform: decided by the hotel, sent by the platform. Older rows were sent by the hotel
ALTER TABLE "refunds" ADD COLUMN "byPlatform" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sentAt" TIMESTAMP(3),
ADD COLUMN "sentNote" TEXT;

-- CreateTable
CREATE TABLE "payouts" (
    "id" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "amountCfa" DECIMAL(12,2) NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout_lines" (
    "id" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "amountCfa" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "payout_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payouts_establishmentId_idx" ON "payouts"("establishmentId");

-- CreateIndex
CREATE INDEX "payout_lines_reservationId_idx" ON "payout_lines"("reservationId");

-- CreateIndex
CREATE UNIQUE INDEX "payout_lines_payoutId_reservationId_key" ON "payout_lines"("payoutId", "reservationId");

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_establishmentId_fkey" FOREIGN KEY ("establishmentId") REFERENCES "establishments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_lines" ADD CONSTRAINT "payout_lines_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_lines" ADD CONSTRAINT "payout_lines_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
