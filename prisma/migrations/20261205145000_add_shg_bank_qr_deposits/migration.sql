-- AlterTable
ALTER TABLE "Shg" ADD COLUMN     "bankAccountHolder" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "bankName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "upiId" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "ShgDeposit" (
    "id" TEXT NOT NULL,
    "shgId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'UPI_QR',
    "reference" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShgDeposit_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "ShgDeposit" ADD CONSTRAINT "ShgDeposit_shgId_fkey" FOREIGN KEY ("shgId") REFERENCES "Shg"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShgDeposit" ADD CONSTRAINT "ShgDeposit_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
